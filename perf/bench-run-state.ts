import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { PERF_ENV_PATH, REPO_ROOT, validatePerfDatabaseUrl } from './perf-dataset.js';

export const REQUIRED_PERF_API_BASE_URL = 'http://127.0.0.1:3200/api/v1';
export const DEFAULT_SETTLING_DEADLINE_MS = 25_000;

export interface PerfRuntimeConfig {
  databaseUrl: string;
  apiBaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  jwtIssuer: string;
  jwtAudience: string;
}

export interface BenchRunUser {
  id: string;
  email: string;
}

export interface BenchOperationRecord {
  opId: string;
  type: 'CREATE' | 'CANCEL';
  userId: string;
  eventId: string;
  quantity?: number;
  bookingId?: string;
  status: 'PENDING' | 'RECORDED';
  httpStatus?: number;
  outcome?: string;
  startedAt: string;
}

export interface BenchManifest {
  runId: string;
  startedAt: string;
  hotEventCode: string;
  hotEventId: string | null;
  hotEventCapacity: number;
  runUsers: BenchRunUser[];
  authorizedEventIds: string[];
  operations: BenchOperationRecord[];
}

export interface StabilityBookingRow {
  id: string;
  userId: string;
  eventId: string;
  status: string;
}

export interface StabilityEventRow {
  id: string;
  availableSeats: number;
  totalCapacity: number;
}

export interface StabilitySnapshot {
  bookings: StabilityBookingRow[];
  eventInventory: StabilityEventRow[];
}

export interface RecoveryDbAdapter {
  findRunUsers: (userIds: string[]) => Promise<Array<{ id: string; email: string; role: string }>>;
  findEventByCode: (eventCode: string) => Promise<StabilityEventRow | null>;
  findBookingsByUserIds: (userIds: string[]) => Promise<StabilityBookingRow[]>;
  findBookingsByEventId: (eventId: string) => Promise<StabilityBookingRow[]>;
  findEventsByIds: (eventIds: string[]) => Promise<StabilityEventRow[]>;
  findBookingStatus: (bookingId: string) => Promise<string | null>;
  deleteScopedBookings: (userIds: string[], eventIds: string[]) => Promise<number>;
  deleteEventById: (eventId: string) => Promise<number>;
  deleteRunUsersByIds: (userIds: string[]) => Promise<number>;
}

export interface RecoverCleanupDeps {
  manifest: BenchManifest;
  manifestPath: string;
  db: RecoveryDbAdapter;
  cancelViaApi: (bookingId: string, userId: string) => Promise<{ status: number; code?: string }>;
  activeRequests?: Promise<unknown>[];
  settlingDeadlineMs?: number;
  stabilityDeadlineMs?: number;
  stabilityAttempts?: number;
  stabilityIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface HotEventContentionVerification {
  availableSeats: number;
  totalCapacity: number;
  confirmedCount: number;
  passed: boolean;
  failures: string[];
}

export function verifyRunUsersIdentity(
  expectedUsers: BenchRunUser[],
  persistedUsers: Array<{ id: string; email: string; role: string }>,
): void {
  if (persistedUsers.length !== expectedUsers.length) {
    throw new Error(
      `Expected ${String(expectedUsers.length)} persisted run users, found ${String(persistedUsers.length)}.`,
    );
  }
  const expectedById = new Map(expectedUsers.map((u) => [u.id, u.email]));
  for (const user of persistedUsers) {
    if (expectedById.get(user.id) !== user.email || user.role !== 'USER') {
      throw new Error(`Unexpected run-user identity or role for ${user.id}; manifest preserved.`);
    }
  }
}

export function verifyHotEventPostContention(
  hotEvent: StabilityEventRow | null,
  confirmedCount: number,
): HotEventContentionVerification {
  if (!hotEvent) {
    return {
      availableSeats: -1,
      totalCapacity: -1,
      confirmedCount,
      passed: false,
      failures: ['Hot event not found in PostgreSQL after contention workload.'],
    };
  }

  const failures: string[] = [];
  if (hotEvent.availableSeats < 0) {
    failures.push(`availableSeats (${String(hotEvent.availableSeats)}) < 0`);
  }
  if (confirmedCount > hotEvent.totalCapacity) {
    failures.push(
      `confirmedCount (${String(confirmedCount)}) > totalCapacity (${String(hotEvent.totalCapacity)})`,
    );
  }
  if (confirmedCount + hotEvent.availableSeats !== hotEvent.totalCapacity) {
    failures.push(
      `confirmedCount (${String(confirmedCount)}) + availableSeats (${String(hotEvent.availableSeats)}) !== totalCapacity (${String(hotEvent.totalCapacity)})`,
    );
  }

  return {
    availableSeats: hotEvent.availableSeats,
    totalCapacity: hotEvent.totalCapacity,
    confirmedCount,
    passed: failures.length === 0,
    failures,
  };
}

/**
 * Validates that the benchmark API URL targets http://127.0.0.1:3200/api/v1 exclusively.
 */
export function validatePerfApiBaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl || rawUrl.trim().length === 0) {
    throw new Error('Benchmark API base URL is required.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Benchmark API base URL is not a valid URL.');
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== '127.0.0.1' ||
    parsed.port !== '3200' ||
    normalizedPath !== '/api/v1'
  ) {
    throw new Error(
      `Refusing benchmark API URL "${rawUrl}". Expected "${REQUIRED_PERF_API_BASE_URL}".`,
    );
  }

  return REQUIRED_PERF_API_BASE_URL;
}

/**
 * Loads backend/.env.perf with override enabled and validates DB + JWT config without logging secrets.
 */
export function loadPerfRuntimeConfig(): PerfRuntimeConfig {
  const result = dotenv.config({ path: PERF_ENV_PATH, override: true, quiet: true });
  if (result.error) {
    throw new Error(`Unable to load ${PERF_ENV_PATH}: ${result.error.message}`);
  }

  const databaseUrl = validatePerfDatabaseUrl(process.env.DATABASE_URL);
  const apiBaseUrl = validatePerfApiBaseUrl(REQUIRED_PERF_API_BASE_URL);
  const jwtSecret = process.env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET in backend/.env.perf must be at least 32 characters.');
  }

  return {
    databaseUrl,
    apiBaseUrl,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
    jwtIssuer: process.env.JWT_ISSUER ?? 'event-ticket-booking-api',
    jwtAudience: process.env.JWT_AUDIENCE ?? 'event-ticket-booking-client',
  };
}

export function getManifestPath(
  runId: string,
  baseDir: string = path.resolve(REPO_ROOT, 'perf'),
): string {
  return path.resolve(baseDir, `.bench-run-${runId}.json`);
}

export function writeManifestAtomically(manifestPath: string, manifest: BenchManifest): void {
  const tempPath = `${manifestPath}.${String(process.pid)}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(manifest, null, 2), 'utf8');
  fs.renameSync(tempPath, manifestPath);
}

export function readManifest(manifestPath: string): BenchManifest {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<BenchManifest>;
  if (
    typeof parsed.runId !== 'string' ||
    typeof parsed.hotEventCode !== 'string' ||
    !Array.isArray(parsed.runUsers) ||
    !Array.isArray(parsed.authorizedEventIds) ||
    !Array.isArray(parsed.operations)
  ) {
    throw new Error(`Invalid benchmark manifest at ${manifestPath}.`);
  }
  return parsed as BenchManifest;
}

export function removeManifest(manifestPath: string): void {
  if (fs.existsSync(manifestPath)) {
    fs.unlinkSync(manifestPath);
  }
}

/**
 * Drains active request promises up to a bounded deadline.
 */
export async function drainActiveRequests(
  activeRequests: Promise<unknown>[],
  deadlineMs: number = DEFAULT_SETTLING_DEADLINE_MS,
): Promise<{ settled: boolean }> {
  if (activeRequests.length === 0) {
    return { settled: true };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const settled = await Promise.race([
      Promise.allSettled(activeRequests).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => {
          resolve(false);
        }, deadlineMs);
      }),
    ]);
    return { settled };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function normalizeSnapshot(snapshot: StabilitySnapshot): string {
  const bookings = [...snapshot.bookings].sort((a, b) => a.id.localeCompare(b.id));
  const eventInventory = [...snapshot.eventInventory].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({ bookings, eventInventory });
}

/**
 * Repeatedly snapshots run bookings and authorized event inventory until two consecutive reads match
 * or the bounded settling deadline (`DEFAULT_SETTLING_DEADLINE_MS` = 25s) expires.
 */
export async function waitForStableState(
  takeSnapshot: () => Promise<StabilitySnapshot>,
  options: {
    deadlineMs?: number;
    maxAttempts?: number;
    intervalMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<StabilitySnapshot> {
  const deadlineMs = options.deadlineMs ?? DEFAULT_SETTLING_DEADLINE_MS;
  const intervalMs = options.intervalMs ?? 500;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const deadlineAt = now() + deadlineMs;

  let previousSerialized: string | null = null;
  let attempt = 0;

  while (true) {
    attempt++;
    const current = await takeSnapshot();
    const currentSerialized = normalizeSnapshot(current);
    if (previousSerialized !== null && currentSerialized === previousSerialized) {
      return current;
    }
    previousSerialized = currentSerialized;

    const hitAttemptCap = options.maxAttempts !== undefined && attempt >= options.maxAttempts;
    if (hitAttemptCap || now() >= deadlineAt) {
      throw new Error(
        `Benchmark state did not stabilize within ${String(deadlineMs)}ms (${String(attempt)} checks); manifest preserved.`,
      );
    }

    await sleep(intervalMs);
  }
}

/**
 * Reconciles, cancels, verifies, and deletes ONLY records owned by the current benchmark run.
 * Preserves the manifest if any unexpected ownership, inventory, or cleanup error occurs.
 */
export async function recoverAndCleanupRun(deps: RecoverCleanupDeps): Promise<{
  cancelledCount: number;
  deletedBookings: number;
  deletedHotEvent: number;
  deletedUsers: number;
}> {
  const { manifest, manifestPath, db } = deps;
  const settlingDeadlineMs = deps.settlingDeadlineMs ?? DEFAULT_SETTLING_DEADLINE_MS;

  if (deps.activeRequests && deps.activeRequests.length > 0) {
    const drainResult = await drainActiveRequests(deps.activeRequests, settlingDeadlineMs);
    if (!drainResult.settled) {
      throw new Error(
        `Active benchmark requests did not drain within ${String(settlingDeadlineMs)}ms; manifest preserved.`,
      );
    }
  }

  const runUserIds = manifest.runUsers.map((u) => u.id);
  if (runUserIds.length > 0) {
    const persistedUsers = await db.findRunUsers(runUserIds);
    verifyRunUsersIdentity(manifest.runUsers, persistedUsers);
  }

  // Recover hotEventId by exact event code if response was lost before recording ID
  if (!manifest.hotEventId && manifest.hotEventCode) {
    const recoveredHot = await db.findEventByCode(manifest.hotEventCode);
    if (recoveredHot) {
      manifest.hotEventId = recoveredHot.id;
      if (!manifest.authorizedEventIds.includes(recoveredHot.id)) {
        manifest.authorizedEventIds.push(recoveredHot.id);
      }
      writeManifestAtomically(manifestPath, manifest);
    }
  }

  const authorizedEventIdSet = new Set(manifest.authorizedEventIds);
  const runUserIdSet = new Set(runUserIds);

  const stable = await waitForStableState(
    async () => {
      const [bookings, eventInventory] = await Promise.all([
        runUserIds.length > 0 ? db.findBookingsByUserIds(runUserIds) : Promise.resolve([]),
        manifest.authorizedEventIds.length > 0
          ? db.findEventsByIds(manifest.authorizedEventIds)
          : Promise.resolve([]),
      ]);
      return { bookings, eventInventory };
    },
    {
      deadlineMs: deps.stabilityDeadlineMs ?? settlingDeadlineMs,
      maxAttempts: deps.stabilityAttempts,
      intervalMs: deps.stabilityIntervalMs,
      sleep: deps.sleep,
      now: deps.now,
    },
  );

  for (const booking of stable.bookings) {
    if (!runUserIdSet.has(booking.userId)) {
      throw new Error(`Unexpected booking userId ${booking.userId}; manifest preserved.`);
    }
    if (!authorizedEventIdSet.has(booking.eventId)) {
      throw new Error(
        `Run-user booking ${booking.id} references unauthorized event ${booking.eventId}; manifest preserved.`,
      );
    }
  }

  if (manifest.hotEventId) {
    const hotBookings = await db.findBookingsByEventId(manifest.hotEventId);
    for (const booking of hotBookings) {
      if (!runUserIdSet.has(booking.userId)) {
        throw new Error(
          `Hot event ${manifest.hotEventCode} has non-run booking ${booking.id}; preserving and stopping cleanup.`,
        );
      }
    }
  }

  let cancelledCount = 0;
  for (const booking of stable.bookings) {
    if (booking.status !== 'CONFIRMED') {
      continue;
    }

    const cancelOp: BenchOperationRecord = {
      opId: `${manifest.runId}-cancel-${booking.id}`,
      type: 'CANCEL',
      userId: booking.userId,
      eventId: booking.eventId,
      bookingId: booking.id,
      status: 'PENDING',
      startedAt: new Date().toISOString(),
    };
    manifest.operations.push(cancelOp);
    writeManifestAtomically(manifestPath, manifest);

    const res = await deps.cancelViaApi(booking.id, booking.userId);
    cancelOp.httpStatus = res.status;
    cancelOp.outcome = res.code ?? String(res.status);

    if (res.status === 200) {
      cancelOp.status = 'RECORDED';
      cancelledCount++;
    } else if (res.status === 409 && res.code === 'BOOKING_ALREADY_CANCELLED') {
      const persistedStatus = await db.findBookingStatus(booking.id);
      if (persistedStatus !== 'CANCELLED') {
        writeManifestAtomically(manifestPath, manifest);
        throw new Error(
          `Booking ${booking.id} returned BOOKING_ALREADY_CANCELLED but DB status is ${String(persistedStatus)}; manifest preserved.`,
        );
      }
      cancelOp.status = 'RECORDED';
    } else {
      writeManifestAtomically(manifestPath, manifest);
      throw new Error(
        `Failed to cancel run booking ${booking.id} (status=${String(res.status)}); manifest preserved.`,
      );
    }
    writeManifestAtomically(manifestPath, manifest);
  }

  if (manifest.hotEventId) {
    const hotEvents = await db.findEventsByIds([manifest.hotEventId]);
    const hotEvent = hotEvents[0];
    if (hotEvent && hotEvent.availableSeats !== hotEvent.totalCapacity) {
      throw new Error(
        `Hot event ${manifest.hotEventCode} capacity not fully restored (${String(hotEvent.availableSeats)}/${String(hotEvent.totalCapacity)}); manifest preserved.`,
      );
    }
  }

  const deletedBookings =
    runUserIds.length > 0 && manifest.authorizedEventIds.length > 0
      ? await db.deleteScopedBookings(runUserIds, manifest.authorizedEventIds)
      : 0;

  let deletedHotEvent = 0;
  if (manifest.hotEventId) {
    const remainingHotBookings = await db.findBookingsByEventId(manifest.hotEventId);
    if (remainingHotBookings.length > 0) {
      throw new Error(
        `Hot event ${manifest.hotEventCode} still has ${String(remainingHotBookings.length)} bookings; refusing to delete event.`,
      );
    }
    deletedHotEvent = await db.deleteEventById(manifest.hotEventId);
  }

  const deletedUsers = runUserIds.length > 0 ? await db.deleteRunUsersByIds(runUserIds) : 0;

  removeManifest(manifestPath);

  return {
    cancelledCount,
    deletedBookings,
    deletedHotEvent,
    deletedUsers,
  };
}
