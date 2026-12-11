import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaUserRepository } from '../src/modules/users/prisma-user.repository.js';
import { ConflictError } from '../src/shared/errors/app-error.js';
import { createTestPrismaClient, resetTestDatabase } from './helpers/test-db.js';

describe('PrismaUserRepository (PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  const repository = new PrismaUserRepository(prisma);

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates a user without passing role so PostgreSQL assigns USER default, and retrieves by normalized email', async () => {
    const created = await repository.create({
      name: 'Alice',
      email: 'alice@example.com',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash',
    });

    expect(created.id).toBeTruthy();
    expect(created.email).toBe('alice@example.com');
    expect(created.role).toBe('USER');

    const found = await repository.findByNormalizedEmail('  ALICE@Example.com  ');
    expect(found?.id).toBe(created.id);
  });

  it('maps PostgreSQL P2002 unique violation on idx_users_email_normalized to ConflictError', async () => {
    await repository.create({
      name: 'Alice',
      email: 'alice@example.com',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash1',
    });

    await expect(
      repository.create({
        name: 'Alice Duplicate',
        email: '  ALICE@example.com ',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash2',
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('does not misclassify non-unique database errors as ConflictError', async () => {
    // Violates users_name_not_blank CHECK constraint rather than unique index
    let caughtError: unknown;
    try {
      await repository.create({
        name: '   ',
        email: 'blank-name@example.com',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash',
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError).not.toBeInstanceOf(ConflictError);
  });
});
