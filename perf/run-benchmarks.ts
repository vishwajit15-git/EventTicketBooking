import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../backend/src/generated/prisma/client.js';
import { Argon2PasswordHasher } from '../backend/src/shared/security/password-hasher.js';
import {
  DEFAULT_SETTLING_DEADLINE_MS,
  getManifestPath,
  loadPerfRuntimeConfig,
  readManifest,
  recoverAndCleanupRun,
  verifyHotEventPostContention,
  verifyRunUsersIdentity,
  writeManifestAtomically,
  type BenchManifest,
  type BenchOperationRecord,
  type PerfRuntimeConfig,
  type RecoveryDbAdapter,
} from './bench-run-state.js';

const REQUEST_TIMEOUT_MS = 15_000;
const WARMUP_MS = 5_000;
const MEASURE_MS = 20_000;
const RUN_USER_COUNT = 100;
const HOT_EVENT_CAPACITY = 50;

interface RequestSample {
  durationMs: number;
  status: number;
  outcome:
    | 'ok'
    | 'conflict'
    | 'rate_limited'
    | 'db_unavailable'
    | 'http_error'
    | 'timeout'
    | 'network_error';
  code?: string;
  body?: unknown;
}

interface ScenarioMetrics {
  name: string;
  concurrency: number;
  elapsedSeconds: number;
  totalRequests: number;
  succeeded: number;
  failed: number;
  rps: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  timeouts: number;
  rateLimited429: number;
  dbUnavailable503: number;
  conflicts409: number;
  statusCounts: Record<string, number>;
}

function parseDurationSeconds(expiresIn: string): number {
  const match = /^(\d+)([smhdw])$/.exec(expiresIn);
  if (!match) {
    return 3600;
  }
  const value = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
    w: 604800,
  };
  return value * (multipliers[unit ?? 'h'] ?? 3600);
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function signHs256Jwt(
  claims: { sub: string; role: 'USER' | 'ADMIN' },
  config: PerfRuntimeConfig,
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + parseDurationSeconds(config.jwtExpiresIn);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      role: claims.role,
      iat: nowSec,
      exp: expSec,
      aud: config.jwtAudience,
      iss: config.jwtIssuer,
      sub: claims.sub,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signature = createHmac('sha256', config.jwtSecret).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Number((sorted[index] ?? 0).toFixed(2));
}

function summarizeSamples(
  name: string,
  concurrency: number,
  elapsedMs: number,
  samples: RequestSample[],
): ScenarioMetrics {
  const sorted = samples.map((s) => s.durationMs).sort((a, b) => a - b);
  const statusCounts: Record<string, number> = {};
  let succeeded = 0;
  let failed = 0;
  let timeouts = 0;
  let rateLimited429 = 0;
  let dbUnavailable503 = 0;
  let conflicts409 = 0;

  for (const sample of samples) {
    const key = String(sample.status);
    statusCounts[key] = (statusCounts[key] ?? 0) + 1;
    if (sample.outcome === 'ok') {
      succeeded++;
    } else {
      failed++;
    }
    if (sample.outcome === 'timeout') timeouts++;
    if (sample.outcome === 'rate_limited') rateLimited429++;
    if (sample.outcome === 'db_unavailable') dbUnavailable503++;
    if (sample.outcome === 'conflict') conflicts409++;
  }

  const elapsedSeconds = elapsedMs > 0 ? elapsedMs / 1000 : 1;
  return {
    name,
    concurrency,
    elapsedSeconds: Number(elapsedSeconds.toFixed(2)),
    totalRequests: samples.length,
    succeeded,
    failed,
    rps: Number((samples.length / elapsedSeconds).toFixed(2)),
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    timeouts,
    rateLimited429,
    dbUnavailable503,
    conflicts409,
    statusCounts,
  };
}

async function timedHttpCall(
  url: string,
  init: RequestInit,
  activeRequests: Set<Promise<unknown>>,
): Promise<RequestSample> {
  const start = performance.now();
  const task = (async (): Promise<RequestSample> => {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      const durationMs = performance.now() - start;
      const errCode =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof (body as { error?: { code?: unknown } }).error?.code === 'string'
          ? (body as { error: { code: string } }).error.code
          : undefined;

      if (response.ok) {
        return { durationMs, status: response.status, outcome: 'ok', body };
      }
      if (response.status === 409) {
        return { durationMs, status: 409, outcome: 'conflict', code: errCode, body };
      }
      if (response.status === 429) {
        return { durationMs, status: 429, outcome: 'rate_limited', code: errCode, body };
      }
      if (response.status === 503) {
        return { durationMs, status: 503, outcome: 'db_unavailable', code: errCode, body };
      }
      return { durationMs, status: response.status, outcome: 'http_error', code: errCode, body };
    } catch (err) {
      const durationMs = performance.now() - start;
      if (err instanceof DOMException && err.name === 'TimeoutError') {
        return { durationMs, status: 0, outcome: 'timeout' };
      }
      return { durationMs, status: 0, outcome: 'network_error' };
    }
  })();

  activeRequests.add(task);
  try {
    return await task;
  } finally {
    activeRequests.delete(task);
  }
}

async function runTimedReadScenario(
  name: string,
  concurrency: number,
  buildRequest: (workerIdx: number, iter: number) => { url: string; init: RequestInit },
  activeRequests: Set<Promise<unknown>>,
): Promise<ScenarioMetrics> {
  const warmupEnd = performance.now() + WARMUP_MS;
  await Promise.all(
    Array.from({ length: concurrency }, async (_unused, workerIdx) => {
      let iter = 0;
      while (performance.now() < warmupEnd) {
        const { url, init } = buildRequest(workerIdx, iter++);
        await timedHttpCall(url, init, activeRequests);
      }
    }),
  );

  const samples: RequestSample[] = [];
  const measureStart = performance.now();
  const measureEnd = measureStart + MEASURE_MS;

  await Promise.all(
    Array.from({ length: concurrency }, async (_unused, workerIdx) => {
      let iter = 0;
      while (performance.now() < measureEnd) {
        const { url, init } = buildRequest(workerIdx, iter++);
        const sample = await timedHttpCall(url, init, activeRequests);
        samples.push(sample);
      }
    }),
  );

  return summarizeSamples(name, concurrency, performance.now() - measureStart, samples);
}

function createPrismaDbAdapter(prisma: PrismaClient): RecoveryDbAdapter {
  return {
    findRunUsers: (userIds) =>
      prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, email: true, role: true },
      }),
    findEventByCode: (eventCode) =>
      prisma.event.findFirst({
        where: { eventCode },
        select: { id: true, availableSeats: true, totalCapacity: true },
      }),
    findBookingsByUserIds: (userIds) =>
      prisma.booking.findMany({
        where: { userId: { in: userIds } },
        select: { id: true, userId: true, eventId: true, status: true },
      }),
    findBookingsByEventId: (eventId) =>
      prisma.booking.findMany({
        where: { eventId },
        select: { id: true, userId: true, eventId: true, status: true },
      }),
    findEventsByIds: (eventIds) =>
      prisma.event.findMany({
        where: { id: { in: eventIds } },
        select: { id: true, availableSeats: true, totalCapacity: true },
      }),
    findBookingStatus: async (bookingId) => {
      const row = await prisma.booking.findUnique({
        where: { id: bookingId },
        select: { status: true },
      });
      return row?.status ?? null;
    },
    deleteScopedBookings: async (userIds, eventIds) => {
      const res = await prisma.booking.deleteMany({
        where: { userId: { in: userIds }, eventId: { in: eventIds } },
      });
      return res.count;
    },
    deleteEventById: async (eventId) => {
      const res = await prisma.event.deleteMany({ where: { id: eventId } });
      return res.count;
    },
    deleteRunUsersByIds: async (userIds) => {
      const res = await prisma.user.deleteMany({
        where: { id: { in: userIds }, role: 'USER' },
      });
      return res.count;
    },
  };
}

async function main(): Promise<void> {
  const config = loadPerfRuntimeConfig();
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: config.databaseUrl,
      application_name: 'event_booking_perf_benchmark',
    }),
  });
  const dbAdapter = createPrismaDbAdapter(prisma);
  const activeRequests = new Set<Promise<unknown>>();

  const recoverArgIndex = process.argv.indexOf('--recover');
  if (recoverArgIndex !== -1) {
    const targetPath = process.argv[recoverArgIndex + 1];
    if (!targetPath) {
      throw new Error('--recover requires a manifest file path.');
    }
    const manifest = readManifest(targetPath);
    const tokensByUserId = new Map(
      manifest.runUsers.map((u) => [u.id, signHs256Jwt({ sub: u.id, role: 'USER' }, config)]),
    );
    try {
      const summary = await recoverAndCleanupRun({
        manifest,
        manifestPath: targetPath,
        db: dbAdapter,
        cancelViaApi: async (bookingId, userId) => {
          const token = tokensByUserId.get(userId);
          if (!token) throw new Error(`Missing token for run user ${userId}`);
          const sample = await timedHttpCall(
            `${config.apiBaseUrl}/bookings/${bookingId}/cancel`,
            { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
            activeRequests,
          );
          return { status: sample.status, code: sample.code };
        },
      });
      console.log('Recovery complete:', summary);
    } finally {
      await prisma.$disconnect();
    }
    return;
  }

  const healthRes = await fetch(`${config.apiBaseUrl}/health`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (healthRes.status !== 200) {
    throw new Error(
      `Benchmark pre-flight health check failed with status ${String(healthRes.status)}.`,
    );
  }

  const runId = randomBytes(4).toString('hex').toUpperCase();
  const manifestPath = getManifestPath(runId);

  const [adminUser, seededUsers, upcomingEvents] = await Promise.all([
    prisma.user.findFirst({ where: { role: 'ADMIN', email: { startsWith: 'perf-admin-' } } }),
    prisma.user.findMany({
      where: {
        role: 'USER',
        email: { startsWith: 'perf-user-' },
        bookings: { some: {} },
      },
      take: 50,
      select: {
        id: true,
        email: true,
        _count: { select: { bookings: true } },
      },
    }),
    prisma.event.findMany({
      where: { eventCode: { startsWith: 'PERF-UP-' }, availableSeats: { gte: 20 } },
      take: 200,
      select: { id: true, eventCode: true },
    }),
  ]);

  if (
    !adminUser ||
    seededUsers.length === 0 ||
    seededUsers.some((u) => u._count.bookings < 1) ||
    upcomingEvents.length < 50
  ) {
    await prisma.$disconnect();
    throw new Error('event_booking_perf is missing expected seeded baseline records.');
  }

  const adminToken = signHs256Jwt({ sub: adminUser.id, role: 'ADMIN' }, config);
  const seededUserTokens = seededUsers.map((u) =>
    signHs256Jwt({ sub: u.id, role: 'USER' }, config),
  );
  const spreadEventIds = upcomingEvents.slice(0, 50).map((e) => e.id);

  const runUsers = Array.from({ length: RUN_USER_COUNT }, (_, idx) => ({
    id: randomUUID(),
    email: `perf-bench-${runId}-${String(idx + 1).padStart(3, '0')}@perf.test`,
  }));

  const manifest: BenchManifest = {
    runId,
    startedAt: new Date().toISOString(),
    hotEventCode: `PERF-HOT-${runId}`,
    hotEventId: null,
    hotEventCapacity: HOT_EVENT_CAPACITY,
    runUsers,
    authorizedEventIds: [...spreadEventIds],
    operations: [],
  };

  // Persist manifest BEFORE any DB or API fixture creation
  writeManifestAtomically(manifestPath, manifest);

  const runUserTokensById = new Map(
    runUsers.map((u) => [u.id, signHs256Jwt({ sub: u.id, role: 'USER' }, config)]),
  );

  try {
    const hasher = new Argon2PasswordHasher();
    const passwordHash = await hasher.hash(`Bench-${runId}!1`);

    await prisma.user.createMany({
      data: runUsers.map((u) => ({
        id: u.id,
        name: `Bench User ${runId}`,
        email: u.email,
        passwordHash,
        role: 'USER' as const,
      })),
      skipDuplicates: true,
    });

    const persistedRunUsers = await dbAdapter.findRunUsers(runUsers.map((u) => u.id));
    verifyRunUsersIdentity(runUsers, persistedRunUsers);

    const existingHot = await dbAdapter.findEventByCode(manifest.hotEventCode);
    if (existingHot) {
      manifest.hotEventId = existingHot.id;
    } else {
      const createHotRes = await timedHttpCall(
        `${config.apiBaseUrl}/admin/events`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            eventCode: manifest.hotEventCode,
            name: `Perf Hot Event ${runId}`,
            description: 'Run-scoped hot-event contention benchmark.',
            venue: 'Contention Arena',
            category: 'Music',
            dateTime: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            ticketPrice: 500,
            availableSeats: HOT_EVENT_CAPACITY,
          }),
        },
        activeRequests,
      );
      if (createHotRes.status !== 201) {
        throw new Error(`Failed to create hot event (status=${String(createHotRes.status)}).`);
      }
      const createdData = (createHotRes.body as { data: { id: string } }).data;
      manifest.hotEventId = createdData.id;
    }
    manifest.authorizedEventIds.push(manifest.hotEventId);
    writeManifestAtomically(manifestPath, manifest);

    const results: ScenarioMetrics[] = [];

    // Read scenarios
    results.push(
      await runTimedReadScenario(
        'GET /health',
        10,
        () => ({ url: `${config.apiBaseUrl}/health`, init: { method: 'GET' } }),
        activeRequests,
      ),
    );
    results.push(
      await runTimedReadScenario(
        'GET /events (listing)',
        10,
        () => ({ url: `${config.apiBaseUrl}/events?page=1&limit=20`, init: { method: 'GET' } }),
        activeRequests,
      ),
    );
    results.push(
      await runTimedReadScenario(
        'GET /events (search/filter)',
        10,
        () => ({
          url: `${config.apiBaseUrl}/events?name=Perf&venue=Grand&category=Music&minPrice=200&maxPrice=1500`,
          init: { method: 'GET' },
        }),
        activeRequests,
      ),
    );
    results.push(
      await runTimedReadScenario(
        'GET /events/:id',
        25,
        (w, i) => {
          const eventId = upcomingEvents[(w * 13 + i) % upcomingEvents.length]!.id;
          return { url: `${config.apiBaseUrl}/events/${eventId}`, init: { method: 'GET' } };
        },
        activeRequests,
      ),
    );
    results.push(
      await runTimedReadScenario(
        'GET /bookings (My Bookings)',
        15,
        (w, i) => {
          const token = seededUserTokens[(w + i) % seededUserTokens.length]!;
          return {
            url: `${config.apiBaseUrl}/bookings?page=1&limit=20`,
            init: { method: 'GET', headers: { Authorization: `Bearer ${token}` } },
          };
        },
        activeRequests,
      ),
    );

    // Spread Booking + Independent Cancellation (5s warm-up excluded, 20s measured)
    const spreadConcurrency = 10;
    const runSpreadCycle = async (
      workerIdx: number,
      iter: number,
      recordMetrics: boolean,
      bookingSamplesOut: RequestSample[],
      cancelSamplesOut: RequestSample[],
      pairedDurationsOut: number[],
    ): Promise<void> => {
      const user = runUsers[(workerIdx * 7 + iter) % runUsers.length]!;
      const eventId = spreadEventIds[(workerIdx * 5 + iter) % spreadEventIds.length]!;
      const token = runUserTokensById.get(user.id)!;

      const createOp: BenchOperationRecord = {
        opId: `${runId}-spread-c-${recordMetrics ? 'm' : 'w'}-${String(workerIdx)}-${String(iter)}`,
        type: 'CREATE',
        userId: user.id,
        eventId,
        quantity: 1,
        status: 'PENDING',
        startedAt: new Date().toISOString(),
      };
      manifest.operations.push(createOp);
      writeManifestAtomically(manifestPath, manifest);

      const pairStart = performance.now();
      const bookRes = await timedHttpCall(
        `${config.apiBaseUrl}/bookings`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ eventId, quantity: 1 }),
        },
        activeRequests,
      );
      if (recordMetrics) {
        bookingSamplesOut.push(bookRes);
      }

      const bookingId =
        bookRes.status === 201 ? (bookRes.body as { data?: { id?: string } })?.data?.id : undefined;
      createOp.status = 'RECORDED';
      createOp.httpStatus = bookRes.status;
      createOp.bookingId = bookingId;
      createOp.outcome = bookRes.outcome;
      writeManifestAtomically(manifestPath, manifest);

      if (bookingId) {
        const cancelOp: BenchOperationRecord = {
          opId: `${runId}-spread-x-${bookingId}`,
          type: 'CANCEL',
          userId: user.id,
          eventId,
          bookingId,
          status: 'PENDING',
          startedAt: new Date().toISOString(),
        };
        manifest.operations.push(cancelOp);
        writeManifestAtomically(manifestPath, manifest);

        const cancelRes = await timedHttpCall(
          `${config.apiBaseUrl}/bookings/${bookingId}/cancel`,
          { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
          activeRequests,
        );
        if (recordMetrics) {
          cancelSamplesOut.push(cancelRes);
          pairedDurationsOut.push(performance.now() - pairStart);
        }
        cancelOp.status = 'RECORDED';
        cancelOp.httpStatus = cancelRes.status;
        cancelOp.outcome = cancelRes.outcome;
        writeManifestAtomically(manifestPath, manifest);
      }
    };

    const spreadWarmupEnd = performance.now() + WARMUP_MS;
    await Promise.all(
      Array.from({ length: spreadConcurrency }, async (_unused, workerIdx) => {
        let iter = 0;
        while (performance.now() < spreadWarmupEnd) {
          await runSpreadCycle(workerIdx, iter++, false, [], [], []);
        }
      }),
    );

    const bookingSamples: RequestSample[] = [];
    const cancelSamples: RequestSample[] = [];
    const pairedDurations: number[] = [];
    const spreadStart = performance.now();
    const spreadEnd = spreadStart + MEASURE_MS;

    await Promise.all(
      Array.from({ length: spreadConcurrency }, async (_unused, workerIdx) => {
        let iter = 0;
        while (performance.now() < spreadEnd) {
          await runSpreadCycle(
            workerIdx,
            iter++,
            true,
            bookingSamples,
            cancelSamples,
            pairedDurations,
          );
        }
      }),
    );

    const spreadElapsedMs = performance.now() - spreadStart;
    const bookingElapsedMs =
      bookingSamples.reduce((sum, s) => sum + s.durationMs, 0) / spreadConcurrency;
    const cancelElapsedMs =
      cancelSamples.reduce((sum, s) => sum + s.durationMs, 0) / spreadConcurrency;

    results.push(
      summarizeSamples(
        'POST /bookings (spread)',
        spreadConcurrency,
        bookingElapsedMs,
        bookingSamples,
      ),
    );
    results.push(
      summarizeSamples(
        'POST /bookings/:id/cancel (spread)',
        spreadConcurrency,
        cancelElapsedMs,
        cancelSamples,
      ),
    );

    // Hot-event contention: persist all 100 CREATE intents BEFORE launching any requests
    const hotIntents: Array<{ user: (typeof runUsers)[number]; op: BenchOperationRecord }> =
      runUsers.map((user, idx) => {
        const op: BenchOperationRecord = {
          opId: `${runId}-hot-${String(idx)}`,
          type: 'CREATE',
          userId: user.id,
          eventId: manifest.hotEventId!,
          quantity: 1,
          status: 'PENDING',
          startedAt: new Date().toISOString(),
        };
        manifest.operations.push(op);
        return { user, op };
      });
    writeManifestAtomically(manifestPath, manifest);

    const hotStart = performance.now();
    const hotSamples = await Promise.all(
      hotIntents.map(({ user, op }) => {
        const token = runUserTokensById.get(user.id)!;
        return timedHttpCall(
          `${config.apiBaseUrl}/bookings`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ eventId: manifest.hotEventId, quantity: 1 }),
          },
          activeRequests,
        ).then((sample) => {
          op.status = 'RECORDED';
          op.httpStatus = sample.status;
          op.outcome = sample.outcome;
          if (sample.status === 201) {
            op.bookingId = (sample.body as { data?: { id?: string } })?.data?.id;
          }
          writeManifestAtomically(manifestPath, manifest);
          return sample;
        });
      }),
    );
    results.push(
      summarizeSamples(
        'POST /bookings (hot-event 100 concurrent)',
        RUN_USER_COUNT,
        performance.now() - hotStart,
        hotSamples,
      ),
    );

    const [hotEventRow, hotConfirmedCount] = await Promise.all([
      prisma.event.findUnique({
        where: { id: manifest.hotEventId! },
        select: { id: true, availableSeats: true, totalCapacity: true },
      }),
      prisma.booking.count({
        where: { eventId: manifest.hotEventId!, status: 'CONFIRMED' },
      }),
    ]);
    const hotVerification = verifyHotEventPostContention(hotEventRow, hotConfirmedCount);
    if (!hotVerification.passed) {
      process.exitCode = 1;
    }

    const sortedPaired = [...pairedDurations].sort((a, b) => a - b);
    const pairedSeconds = spreadElapsedMs > 0 ? spreadElapsedMs / 1000 : 1;
    console.log(
      JSON.stringify(
        {
          runId,
          scenarios: results,
          pairedLifecycle: {
            count: pairedDurations.length,
            elapsedSeconds: Number(pairedSeconds.toFixed(2)),
            rps: Number((pairedDurations.length / pairedSeconds).toFixed(2)),
            p50Ms: percentile(sortedPaired, 0.5),
            p95Ms: percentile(sortedPaired, 0.95),
            p99Ms: percentile(sortedPaired, 0.99),
          },
          hotEventVerification: hotVerification,
        },
        null,
        2,
      ),
    );

    if (!hotVerification.passed) {
      throw new Error(
        `Hot-event post-contention verification failed: ${hotVerification.failures.join('; ')}`,
      );
    }
  } finally {
    const cleanupSummary = await recoverAndCleanupRun({
      manifest,
      manifestPath,
      db: dbAdapter,
      activeRequests: [...activeRequests],
      settlingDeadlineMs: DEFAULT_SETTLING_DEADLINE_MS,
      cancelViaApi: async (bookingId, userId) => {
        const token = runUserTokensById.get(userId);
        if (!token) throw new Error(`Missing token for run user ${userId}`);
        const sample = await timedHttpCall(
          `${config.apiBaseUrl}/bookings/${bookingId}/cancel`,
          { method: 'POST', headers: { Authorization: `Bearer ${token}` } },
          activeRequests,
        );
        return { status: sample.status, code: sample.code };
      },
    });
    console.log('Run cleanup complete:', cleanupSummary);
    await prisma.$disconnect();
  }
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
