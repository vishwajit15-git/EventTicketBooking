import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';

let prismaInstance: PrismaClient | null = null;

export function getPrismaClient(
  databaseUrl: string | undefined = process.env.DATABASE_URL,
): PrismaClient {
  if (!prismaInstance) {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is required to initialize PrismaClient.');
    }
    const adapter = new PrismaPg({ connectionString: databaseUrl });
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
