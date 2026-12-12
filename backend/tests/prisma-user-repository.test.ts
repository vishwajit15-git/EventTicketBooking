import { Prisma, type PrismaClient } from '../src/generated/prisma/client.js';
import { describe, expect, it, vi } from 'vitest';
import { PrismaUserRepository } from '../src/modules/users/prisma-user.repository.js';
import { ConflictError } from '../src/shared/errors/app-error.js';

describe('PrismaUserRepository P2002 error mapping (Unit)', () => {
  function makeMockPrisma(errorToThrow: unknown): PrismaClient {
    return {
      user: {
        create: vi.fn().mockRejectedValue(errorToThrow),
      },
    } as unknown as PrismaClient;
  }

  it('translates email-index P2002 violation into ConflictError', async () => {
    const p2002Email = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`lower(btrim(email::text))`)',
      {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { modelName: 'User', target: ['lower(btrim(email::text))'] },
      },
    );
    const repo = new PrismaUserRepository(makeMockPrisma(p2002Email));

    await expect(
      repo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' }),
    ).rejects.toThrow(ConflictError);
  });

  it('propagates unrelated P2002 violations (e.g. target id) unchanged', async () => {
    const p2002Id = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`id`)',
      {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { modelName: 'User', target: ['id'] },
      },
    );
    const repo = new PrismaUserRepository(makeMockPrisma(p2002Id));

    let caught: unknown;
    try {
      await repo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBe(p2002Id);
    expect(caught).not.toBeInstanceOf(ConflictError);
  });

  it('propagates compound or generic P2002 targets unchanged without converting to ConflictError', async () => {
    const p2002Compound = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on compound key',
      {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { modelName: 'User', target: ['lower(btrim(email::text))', 'tenant_id'] },
      },
    );
    const repo = new PrismaUserRepository(makeMockPrisma(p2002Compound));

    let caught: unknown;
    try {
      await repo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBe(p2002Compound);
    expect(caught).not.toBeInstanceOf(ConflictError);
  });

  it('propagates non-P2002 errors unchanged', async () => {
    const otherError = new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', {
      code: 'P2003',
      clientVersion: '6.19.3',
      meta: { field_name: 'user_id' },
    });
    const repo = new PrismaUserRepository(makeMockPrisma(otherError));

    let caught: unknown;
    try {
      await repo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBe(otherError);
    expect(caught).not.toBeInstanceOf(ConflictError);
  });

  it('translates Prisma 7 adapter-pg P2002 on idx_users_email_normalized into ConflictError', async () => {
    const adapterP2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the constraint: `idx_users_email_normalized`',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: {
          modelName: 'User',
          driverAdapterError: {
            name: 'DriverAdapterError',
            message: 'UniqueConstraintViolation',
            cause: {
              constraint: { index: 'idx_users_email_normalized' },
              kind: 'UniqueConstraintViolation',
              originalCode: '23505',
              table: 'users',
            },
          },
        },
      },
    );
    const repo = new PrismaUserRepository(makeMockPrisma(adapterP2002));

    await expect(
      repo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' }),
    ).rejects.toThrow(ConflictError);
  });

  it('propagates Prisma 7 adapter-pg P2002 for unrelated index or missing metadata unchanged', async () => {
    const unrelatedAdapterP2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the constraint: `users_pkey`',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: {
          modelName: 'User',
          driverAdapterError: {
            name: 'DriverAdapterError',
            message: 'UniqueConstraintViolation',
            cause: {
              constraint: { index: 'users_pkey' },
              kind: 'UniqueConstraintViolation',
              originalCode: '23505',
              table: 'users',
            },
          },
        },
      },
    );
    const repo = new PrismaUserRepository(makeMockPrisma(unrelatedAdapterP2002));

    await expect(
      repo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' }),
    ).rejects.toBe(unrelatedAdapterP2002);

    const emptyMetaP2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '7.10.1',
    });
    const emptyMetaRepo = new PrismaUserRepository(makeMockPrisma(emptyMetaP2002));

    await expect(
      emptyMetaRepo.create({ name: 'Alice', email: 'alice@example.com', passwordHash: 'hash' }),
    ).rejects.toBe(emptyMetaP2002);
  });
});
