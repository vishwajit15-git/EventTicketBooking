import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../backend/src/generated/prisma/client.js';
import { Argon2PasswordHasher } from '../backend/src/shared/security/password-hasher.js';
import {
  DEFAULT_PERF_SEED,
  generatePerfDataset,
  getBenchmarkEventCodes,
  getBenchmarkUserEmails,
  loadPerfDatabaseUrl,
  REQUIRED_PERF_DB,
  REQUIRED_PERF_HOST,
  REQUIRED_PERF_PORT,
} from './perf-dataset.js';

const BENCHMARK_PASSWORD = 'PerfBenchmarkPassword123!';

async function insertInBatches<T>(
  label: string,
  rows: T[],
  batchSize: number,
  insertFn: (batch: T[]) => Promise<unknown>,
): Promise<void> {
  const totalBatches = Math.ceil(rows.length / batchSize);
  for (let i = 0; i < totalBatches; i++) {
    const batchNumber = i + 1;
    const batch = rows.slice(i * batchSize, (i + 1) * batchSize);
    try {
      await insertFn(batch);
    } catch (err) {
      console.error(
        `Seed failed on ${label} batch ${String(batchNumber)}/${String(totalBatches)}.`,
      );
      throw err;
    }
  }
}

async function main(): Promise<void> {
  const connectionString = loadPerfDatabaseUrl();
  console.log(
    `Target database verified: ${REQUIRED_PERF_HOST}:${REQUIRED_PERF_PORT}/${REQUIRED_PERF_DB}`,
  );

  const adapter = new PrismaPg({
    connectionString,
    application_name: 'event_booking_perf_seed',
  });
  const prisma = new PrismaClient({ adapter });

  try {
    const [existingUsers, existingEvents, existingBookings] = await Promise.all([
      prisma.user.count(),
      prisma.event.count(),
      prisma.booking.count(),
    ]);

    if (existingUsers > 0 || existingEvents > 0 || existingBookings > 0) {
      throw new Error(
        `Refusing to seed non-empty database (users=${String(existingUsers)}, events=${String(existingEvents)}, bookings=${String(existingBookings)}). Run cleanup first.`,
      );
    }

    const passwordHasher = new Argon2PasswordHasher();
    const passwordHash = await passwordHasher.hash(BENCHMARK_PASSWORD);
    const dataset = generatePerfDataset({ seed: DEFAULT_PERF_SEED, passwordHash });

    await insertInBatches('users', dataset.users, 501, (batch) =>
      prisma.user.createMany({ data: batch }),
    );
    await insertInBatches('events', dataset.events, 500, (batch) =>
      prisma.event.createMany({ data: batch }),
    );
    await insertInBatches('bookings', dataset.bookings, 1_000, (batch) =>
      prisma.booking.createMany({ data: batch }),
    );

    const benchmarkEmails = getBenchmarkUserEmails();
    const benchmarkCodes = getBenchmarkEventCodes();

    const [
      userRoles,
      eventCounts,
      bookingBreakdown,
      soldOutViolations,
      availableViolations,
      dateViolations,
      seatMismatches,
      invalidBookings,
    ] = await Promise.all([
      prisma.user.groupBy({
        by: ['role'],
        where: { email: { in: benchmarkEmails } },
        _count: { _all: true },
      }),
      prisma.$queryRaw<Array<{ up_count: number; so_count: number; past_count: number }>>`
        SELECT
          COUNT(*) FILTER (WHERE event_code LIKE 'PERF-UP-%')::int AS up_count,
          COUNT(*) FILTER (WHERE event_code LIKE 'PERF-SO-%')::int AS so_count,
          COUNT(*) FILTER (WHERE event_code LIKE 'PERF-PAST-%')::int AS past_count
        FROM events
        WHERE event_code = ANY(${benchmarkCodes})
      `,
      prisma.$queryRaw<
        Array<{
          so_confirmed: number;
          up_confirmed: number;
          up_cancelled: number;
          past_total: number;
        }>
      >`
        SELECT
          COUNT(*) FILTER (WHERE e.event_code LIKE 'PERF-SO-%' AND b.status = 'CONFIRMED')::int AS so_confirmed,
          COUNT(*) FILTER (WHERE e.event_code LIKE 'PERF-UP-%' AND b.status = 'CONFIRMED')::int AS up_confirmed,
          COUNT(*) FILTER (WHERE e.event_code LIKE 'PERF-UP-%' AND b.status = 'CANCELLED')::int AS up_cancelled,
          COUNT(*) FILTER (WHERE e.event_code LIKE 'PERF-PAST-%')::int AS past_total
        FROM bookings b
        JOIN users u ON u.id = b.user_id
        JOIN events e ON e.id = b.event_id
        WHERE u.email = ANY(${benchmarkEmails})
          AND e.event_code = ANY(${benchmarkCodes})
      `,
      prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count
        FROM events e
        LEFT JOIN (
          SELECT event_id, COALESCE(SUM(quantity), 0)::int AS confirmed_qty
          FROM bookings
          WHERE status = 'CONFIRMED'
          GROUP BY event_id
        ) b ON b.event_id = e.id
        WHERE e.event_code LIKE 'PERF-SO-%'
          AND e.event_code = ANY(${benchmarkCodes})
          AND (e.total_capacity <> 20 OR e.available_seats <> 0 OR COALESCE(b.confirmed_qty, 0) <> 20)
      `,
      prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count
        FROM events
        WHERE event_code LIKE 'PERF-UP-%'
          AND event_code = ANY(${benchmarkCodes})
          AND available_seats < 1
      `,
      prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count
        FROM events
        WHERE event_code = ANY(${benchmarkCodes})
          AND (
            ((event_code LIKE 'PERF-UP-%' OR event_code LIKE 'PERF-SO-%') AND date_time <= NOW())
            OR (event_code LIKE 'PERF-PAST-%' AND date_time >= NOW())
          )
      `,
      prisma.$queryRaw<Array<{ mismatches: number }>>`
        SELECT COUNT(*)::int AS mismatches
        FROM events e
        LEFT JOIN (
          SELECT event_id, COALESCE(SUM(quantity), 0)::int AS confirmed_qty
          FROM bookings
          WHERE status = 'CONFIRMED'
          GROUP BY event_id
        ) b ON b.event_id = e.id
        WHERE e.event_code = ANY(${benchmarkCodes})
          AND e.available_seats <> (e.total_capacity - COALESCE(b.confirmed_qty, 0))
      `,
      prisma.$queryRaw<Array<{ invalid_count: number }>>`
        SELECT COUNT(*)::int AS invalid_count
        FROM bookings b
        JOIN users u ON u.id = b.user_id
        JOIN events e ON e.id = b.event_id
        WHERE u.email = ANY(${benchmarkEmails})
          AND e.event_code = ANY(${benchmarkCodes})
          AND (
            b.total_price <> b.quantity * b.ticket_price_at_booking
            OR (b.status = 'CONFIRMED' AND b.cancelled_at IS NOT NULL)
            OR (b.status = 'CANCELLED' AND b.cancelled_at IS NULL)
            OR b.booked_at > e.date_time
          )
      `,
    ]);

    const userCount = userRoles.find((r) => r.role === 'USER')?._count._all ?? 0;
    const adminCount = userRoles.find((r) => r.role === 'ADMIN')?._count._all ?? 0;
    const ev = eventCounts[0];
    const bk = bookingBreakdown[0];

    const failures: string[] = [];
    if (userCount !== 1_000 || adminCount !== 2) {
      failures.push(
        `user counts mismatch (USER=${String(userCount)}, ADMIN=${String(adminCount)})`,
      );
    }
    if (!ev || ev.up_count !== 1_400 || ev.so_count !== 100 || ev.past_count !== 500) {
      failures.push(`event counts mismatch (${JSON.stringify(ev)})`);
    }
    if (
      !bk ||
      bk.so_confirmed !== 500 ||
      bk.up_confirmed !== 7_500 ||
      bk.up_cancelled !== 2_000 ||
      bk.past_total !== 0
    ) {
      failures.push(`booking distribution mismatch (${JSON.stringify(bk)})`);
    }
    if ((soldOutViolations[0]?.count ?? -1) !== 0) {
      failures.push(`sold-out invariant violations: ${String(soldOutViolations[0]?.count)}`);
    }
    if ((availableViolations[0]?.count ?? -1) !== 0) {
      failures.push(`available-event seat violations: ${String(availableViolations[0]?.count)}`);
    }
    if ((dateViolations[0]?.count ?? -1) !== 0) {
      failures.push(`event date range violations: ${String(dateViolations[0]?.count)}`);
    }
    if ((seatMismatches[0]?.mismatches ?? -1) !== 0) {
      failures.push(`seat consistency mismatches: ${String(seatMismatches[0]?.mismatches)}`);
    }
    if ((invalidBookings[0]?.invalid_count ?? -1) !== 0) {
      failures.push(`invalid booking rows: ${String(invalidBookings[0]?.invalid_count)}`);
    }

    if (failures.length > 0) {
      throw new Error(`Post-seed verification failed: ${failures.join('; ')}`);
    }

    console.log('Post-seed verification passed:', {
      users: { USER: userCount, ADMIN: adminCount },
      events: ev,
      bookings: bk,
    });
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
