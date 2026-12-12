import { Prisma, type PrismaClient } from '../../generated/prisma/client.js';
import { matchesUniqueConstraintTarget } from '../../shared/db/prisma-errors.js';
import { ConflictError } from '../../shared/errors/app-error.js';
import { normalizeEmail, type UserRole } from './user.domain.js';
import type { CreateUserInput, UserRecord, UserRepository } from './user.repository.js';

interface RawUserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: Date;
  updated_at: Date;
}

const EMAIL_UNIQUE_TARGETS = new Set(['lower(btrim(email::text))', 'idx_users_email_normalized']);

function isEmailUniqueViolation(err: Prisma.PrismaClientKnownRequestError): boolean {
  return matchesUniqueConstraintTarget(err, EMAIL_UNIQUE_TARGETS);
}

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByNormalizedEmail(email: string): Promise<UserRecord | null> {
    const normalized = normalizeEmail(email);
    const rows = await this.prisma.$queryRaw<RawUserRow[]>`
      SELECT id, name, email, password_hash, role, created_at, updated_at
      FROM users
      WHERE LOWER(BTRIM(email)) = ${normalized}
      LIMIT 1
    `;

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async create(input: CreateUserInput): Promise<UserRecord> {
    try {
      return await this.prisma.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash: input.passwordHash,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && isEmailUniqueViolation(err)) {
        throw new ConflictError('Email is already registered.', 'CONFLICT');
      }
      throw err;
    }
  }
}
