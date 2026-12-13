import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../backend/src/generated/prisma/client.js';
import {
  getBenchmarkEventCodes,
  getBenchmarkUserEmails,
  loadPerfDatabaseUrl,
  REQUIRED_PERF_DB,
  REQUIRED_PERF_HOST,
  REQUIRED_PERF_PORT,
} from './perf-dataset.js';

async function main(): Promise<void> {
  if (!process.argv.includes('--confirm-cleanup')) {
    throw new Error(
      'Cleanup requires explicit --confirm-cleanup flag. Refusing to delete without confirmation.',
    );
  }

  const connectionString = loadPerfDatabaseUrl();
  console.log(
    `Target database verified: ${REQUIRED_PERF_HOST}:${REQUIRED_PERF_PORT}/${REQUIRED_PERF_DB}`,
  );

  const benchmarkEmails = getBenchmarkUserEmails();
  const benchmarkCodes = getBenchmarkEventCodes();

  const adapter = new PrismaPg({
    connectionString,
    application_name: 'event_booking_perf_cleanup',
  });
  const prisma = new PrismaClient({ adapter });

  try {
    const [matchingBookings, matchingEvents, matchingUsers] = await Promise.all([
      prisma.booking.count({
        where: {
          user: { email: { in: benchmarkEmails } },
          event: { eventCode: { in: benchmarkCodes } },
        },
      }),
      prisma.event.count({
        where: { eventCode: { in: benchmarkCodes } },
      }),
      prisma.user.count({
        where: { email: { in: benchmarkEmails } },
      }),
    ]);

    console.log(
      `Found benchmark records to delete: bookings=${String(matchingBookings)}, events=${String(matchingEvents)}, users=${String(matchingUsers)}`,
    );

    const deletedBookings = await prisma.booking.deleteMany({
      where: {
        user: { email: { in: benchmarkEmails } },
        event: { eventCode: { in: benchmarkCodes } },
      },
    });
    const deletedEvents = await prisma.event.deleteMany({
      where: { eventCode: { in: benchmarkCodes } },
    });
    const deletedUsers = await prisma.user.deleteMany({
      where: { email: { in: benchmarkEmails } },
    });

    console.log(
      `Cleanup complete: bookings=${String(deletedBookings.count)}, events=${String(deletedEvents.count)}, users=${String(deletedUsers.count)}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
