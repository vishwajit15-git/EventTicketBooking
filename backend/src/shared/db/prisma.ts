import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from '../../generated/prisma/client.js';

export const DB_POOL_DEFAULTS = {
  max: 10,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 5_000,
  lock_timeout: 2_000,
  statement_timeout: 10_000,
} as const;

export function buildPoolConfig(databaseUrl: string): PoolConfig {
  return {
    connectionString: databaseUrl,
    ...DB_POOL_DEFAULTS,
  };
}

let prismaInstance: PrismaClient | null = null;

export function getPrismaClient(
  databaseUrl: string | undefined = process.env.DATABASE_URL,
): PrismaClient {
  if (!prismaInstance) {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is required to initialize PrismaClient.');
    }
    const adapter = new PrismaPg(buildPoolConfig(databaseUrl));
    prismaInstance = new PrismaClient({ adapter });
  }
  return prismaInstance;
}

export async function checkDatabaseHealth(
  prisma: PrismaClient = getPrismaClient(),
): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}
