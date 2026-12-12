import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedAdmin } from '../prisma/seed.js';
import { Argon2PasswordHasher } from '../src/shared/security/password-hasher.js';
import { createTestPrismaClient, resetTestDatabase } from './helpers/test-db.js';

describe('seedAdmin (PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  const passwordHasher = new Argon2PasswordHasher();

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates an ADMIN account with normalized email and Argon2id password hash without logging secrets', async () => {
    const logSpy = vi.fn();
    const rawPassword = 'AdminSeedPassword123!';

    const result = await seedAdmin({
      prisma,
      passwordHasher,
      env: {
        ADMIN_SEED_EMAIL: '  Admin@Example.COM  ',
        ADMIN_SEED_PASSWORD: rawPassword,
      },
      log: logSpy,
    });

    expect(result.created).toBe(true);
    expect(result.user.email).toBe('admin@example.com');
    expect(result.user.role).toBe('ADMIN');

    const stored = await prisma.user.findFirst({ where: { email: 'admin@example.com' } });
    expect(stored).not.toBeNull();
    expect(stored?.role).toBe('ADMIN');
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(passwordHasher.verify(stored?.passwordHash ?? '', rawPassword)).resolves.toBe(
      true,
    );

    const loggedText = logSpy.mock.calls.flat().join(' ');
    expect(loggedText).not.toContain(rawPassword);
    expect(loggedText).not.toContain('$argon2id$');
  });

  it('is idempotent on repeated execution and leaves existing ADMIN credentials unchanged', async () => {
    await seedAdmin({
      prisma,
      passwordHasher,
      env: {
        ADMIN_SEED_EMAIL: 'admin@example.com',
        ADMIN_SEED_PASSWORD: 'FirstAdminPassword123!',
      },
      log: vi.fn(),
    });

    const firstRecord = await prisma.user.findFirst({ where: { email: 'admin@example.com' } });

    const secondResult = await seedAdmin({
      prisma,
      passwordHasher,
      env: {
        ADMIN_SEED_EMAIL: '  ADMIN@example.com ',
        ADMIN_SEED_PASSWORD: 'DifferentPassword456!',
      },
      log: vi.fn(),
    });

    expect(secondResult.created).toBe(false);
    const count = await prisma.user.count();
    expect(count).toBe(1);

    const afterRecord = await prisma.user.findFirst({ where: { email: 'admin@example.com' } });
    expect(afterRecord?.passwordHash).toBe(firstRecord?.passwordHash);
  });

  it('fails explicitly and does not promote an existing USER account with the same normalized email', async () => {
    const userHash = await passwordHasher.hash('UserPassword123!');
    await prisma.user.create({
      data: {
        name: 'Regular User',
        email: 'admin@example.com',
        passwordHash: userHash,
        role: 'USER',
      },
    });

    await expect(
      seedAdmin({
        prisma,
        passwordHasher,
        env: {
          ADMIN_SEED_EMAIL: '  ADMIN@Example.com ',
          ADMIN_SEED_PASSWORD: 'AdminPassword123!',
        },
        log: vi.fn(),
      }),
    ).rejects.toThrow(/already exists.*USER/i);

    const stored = await prisma.user.findFirst({ where: { email: 'admin@example.com' } });
    expect(stored?.role).toBe('USER');
  });

  it('fails clearly when ADMIN_SEED_EMAIL or ADMIN_SEED_PASSWORD is missing or invalid', async () => {
    await expect(
      seedAdmin({
        prisma,
        passwordHasher,
        env: {},
        log: vi.fn(),
      }),
    ).rejects.toThrow(/ADMIN_SEED_EMAIL|ADMIN_SEED_PASSWORD/i);

    await expect(
      seedAdmin({
        prisma,
        passwordHasher,
        env: {
          ADMIN_SEED_EMAIL: 'admin@example.com',
          ADMIN_SEED_PASSWORD: 'short',
        },
        log: vi.fn(),
      }),
    ).rejects.toThrow(/ADMIN_SEED_PASSWORD/i);
  });

  it('uses default ADMIN_SEED_NAME when omitted and preserves required-field error messages', async () => {
    await expect(
      seedAdmin({
        prisma,
        passwordHasher,
        env: {},
        log: vi.fn(),
      }),
    ).rejects.toThrow(/ADMIN_SEED_EMAIL is required/);

    await expect(
      seedAdmin({
        prisma,
        passwordHasher,
        env: { ADMIN_SEED_EMAIL: 'admin@example.com' },
        log: vi.fn(),
      }),
    ).rejects.toThrow(/ADMIN_SEED_PASSWORD is required/);

    const result = await seedAdmin({
      prisma,
      passwordHasher,
      env: {
        ADMIN_SEED_EMAIL: 'default-name@example.com',
        ADMIN_SEED_PASSWORD: 'StrongPassword123!',
      },
      log: vi.fn(),
    });
    expect(result.user.name).toBe('System Administrator');
  });
});
