import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { toPublicUser, type PublicUserDTO } from '../src/modules/auth/auth.domain.js';
import { PrismaUserRepository } from '../src/modules/users/prisma-user.repository.js';
import { normalizeEmail } from '../src/modules/users/user.domain.js';
import {
  Argon2PasswordHasher,
  type PasswordHasher,
} from '../src/shared/security/password-hasher.js';

export interface SeedAdminDeps {
  prisma: PrismaClient;
  passwordHasher: PasswordHasher;
  env?: NodeJS.ProcessEnv;
  log?: (message: string) => void;
}

export interface SeedAdminResult {
  created: boolean;
  user: PublicUserDTO;
}

const seedEnvSchema = z.object({
  ADMIN_SEED_EMAIL: z
    .string({
      error: (iss) => (iss.input === undefined ? 'ADMIN_SEED_EMAIL is required' : undefined),
    })
    .trim()
    .max(255, 'ADMIN_SEED_EMAIL must be at most 255 characters')
    .pipe(z.email('ADMIN_SEED_EMAIL must be a valid email address'))
    .transform(normalizeEmail),
  ADMIN_SEED_PASSWORD: z
    .string({
      error: (iss) => (iss.input === undefined ? 'ADMIN_SEED_PASSWORD is required' : undefined),
    })
    .min(8, 'ADMIN_SEED_PASSWORD must be at least 8 characters')
    .max(128, 'ADMIN_SEED_PASSWORD must be at most 128 characters'),
  ADMIN_SEED_NAME: z.string().trim().min(1).max(120).optional().default('System Administrator'),
});

/**
 * Idempotently provisions the initial ADMIN user without using Prisma upsert on the functional index.
 */
export async function seedAdmin(deps: SeedAdminDeps): Promise<SeedAdminResult> {
  const rawEnv = deps.env ?? process.env;
  const log = deps.log ?? console.log;

  const parsed = seedEnvSchema.safeParse({
    ADMIN_SEED_EMAIL: rawEnv.ADMIN_SEED_EMAIL,
    ADMIN_SEED_PASSWORD: rawEnv.ADMIN_SEED_PASSWORD,
    ADMIN_SEED_NAME: rawEnv.ADMIN_SEED_NAME,
  });

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid admin seed configuration: ${details}`);
  }

  const {
    ADMIN_SEED_EMAIL: email,
    ADMIN_SEED_PASSWORD: password,
    ADMIN_SEED_NAME: name,
  } = parsed.data;

  const userRepository = new PrismaUserRepository(deps.prisma);
  const existing = await userRepository.findByNormalizedEmail(email);

  if (existing) {
    if (existing.role !== 'ADMIN') {
      throw new Error(
        `Cannot seed admin: an account for ${email} already exists with role ${existing.role}.`,
      );
    }

    log(`Admin account already exists for ${email}; leaving unchanged.`);
    return {
      created: false,
      user: toPublicUser(existing),
    };
  }

  const passwordHash = await deps.passwordHasher.hash(password);
  const created = await deps.prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: 'ADMIN',
    },
  });

  log(`Created admin account for ${email}.`);
  return {
    created: true,
    user: toPublicUser(created),
  };
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run the admin seed.');
  }
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });
  const passwordHasher = new Argon2PasswordHasher();

  try {
    await seedAdmin({ prisma, passwordHasher });
  } finally {
    await prisma.$disconnect();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error('Admin seed failed:', err instanceof Error ? err.message : 'Unknown error');
    process.exit(1);
  });
}
