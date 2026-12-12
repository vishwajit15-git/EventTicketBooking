import { PrismaPg } from '@prisma/adapter-pg';
import dotenv from 'dotenv';
import path from 'node:path';
import { PrismaClient } from '../../src/generated/prisma/client.js';

const REQUIRED_TEST_DB_NAME = 'event_booking_test';

/**
 * Resolves and validates the isolated PostgreSQL test database URL.
 * Explicitly requires TEST_DATABASE_URL and refuses any database other than event_booking_test.
 */
export function getTestDatabaseUrl(): string {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.test'), quiet: true });
  const rawUrl = process.env.TEST_DATABASE_URL;

  if (!rawUrl) {
    throw new Error('TEST_DATABASE_URL must be configured to run PostgreSQL integration tests.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL.');
  }

  const dbName = parsed.pathname.replace(/^\//, '');
  if (dbName !== REQUIRED_TEST_DB_NAME) {
    throw new Error(
      `Refusing to run integration tests against "${dbName || '(empty)'}". Expected "${REQUIRED_TEST_DB_NAME}".`,
    );
  }

  return rawUrl;
}

export function createTestPrismaClient(): PrismaClient {
  const adapter = new PrismaPg({ connectionString: getTestDatabaseUrl() });
  return new PrismaClient({ adapter });
}

export async function resetTestDatabase(prisma: PrismaClient): Promise<void> {
  getTestDatabaseUrl();
  await prisma.$executeRawUnsafe('TRUNCATE TABLE bookings, events, users RESTART IDENTITY CASCADE');
}
