import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../backend/src/generated/prisma/client.js';
import { loadAndValidateE2eConfig, validateE2eDatabaseUrl } from './e2e-env.js';

export { validateE2eDatabaseUrl };

export interface RunCleanupTarget {
  runId: string;
  emailPrefix: string;
  codePrefix: string;
}

export interface CleanupResult {
  bookingsDeleted: number;
  eventsDeleted: number;
  usersDeleted: number;
}

export interface E2ePrismaLike {
  booking: {
    deleteMany: (args: { where: unknown }) => Promise<{ count: number }>;
  };
  event: {
    deleteMany: (args: { where: unknown }) => Promise<{ count: number }>;
  };
  user: {
    deleteMany: (args: { where: unknown }) => Promise<{ count: number }>;
  };
}

/**
 * Resolves and validates the dedicated E2E database URL from backend/.env.e2e or process.env.
 */
export function getE2eDatabaseUrl(): string {
  const config = loadAndValidateE2eConfig();
  return validateE2eDatabaseUrl(config.databaseUrl);
}

/**
 * Creates a non-destructive Prisma 7 adapter-based client targeting event_booking_e2e only.
 */
export function createE2ePrismaClient(): PrismaClient {
  const connectionString = getE2eDatabaseUrl();
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

/**
 * Deletes only records belonging to a single E2E run in FK-safe order (bookings -> events -> users).
 * Never touches ADMIN accounts or unprefixed data.
 */
export async function cleanupRunRecords(
  prisma: E2ePrismaLike,
  target: RunCleanupTarget,
): Promise<CleanupResult> {
  const trimmedRunId = target.runId.trim();
  if (!trimmedRunId) {
    throw new Error('Refusing cleanup without a valid runId.');
  }

  const expectedEmailPrefix = `e2e-${trimmedRunId.toLowerCase()}-`;
  const expectedCodePrefix = `E2E-${trimmedRunId.toUpperCase()}-`;

  if (target.emailPrefix !== expectedEmailPrefix) {
    throw new Error(
      `Refusing cleanup with inconsistent emailPrefix "${target.emailPrefix}" for runId "${trimmedRunId}".`,
    );
  }
  if (target.codePrefix !== expectedCodePrefix) {
    throw new Error(
      `Refusing cleanup with inconsistent codePrefix "${target.codePrefix}" for runId "${trimmedRunId}".`,
    );
  }

  const bookings = await prisma.booking.deleteMany({
    where: {
      OR: [
        { user: { email: { startsWith: target.emailPrefix } } },
        { event: { eventCode: { startsWith: target.codePrefix } } },
      ],
    },
  });

  const events = await prisma.event.deleteMany({
    where: {
      eventCode: { startsWith: target.codePrefix },
    },
  });

  const users = await prisma.user.deleteMany({
    where: {
      email: { startsWith: target.emailPrefix },
      role: 'USER',
    },
  });

  return {
    bookingsDeleted: bookings.count,
    eventsDeleted: events.count,
    usersDeleted: users.count,
  };
}
