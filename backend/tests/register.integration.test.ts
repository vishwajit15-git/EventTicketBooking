import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { PrismaUserRepository } from '../src/modules/users/prisma-user.repository.js';
import { createAuthenticateMiddleware } from '../src/shared/middleware/authenticate.js';
import {
  createLoginRateLimiter,
  createRegisterRateLimiter,
} from '../src/shared/middleware/rate-limit.js';
import { Argon2PasswordHasher } from '../src/shared/security/password-hasher.js';
import { JwtTokenService } from '../src/shared/security/token-service.js';
import { createTestPrismaClient, resetTestDatabase } from './helpers/test-db.js';

describe('POST /api/v1/auth/register (HTTP + PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  const userRepository = new PrismaUserRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const tokenService = new JwtTokenService({
    secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    expiresIn: '1h',
    issuer: 'event-ticket-booking-api',
    audience: 'event-ticket-booking-client',
  });
  const authService = new AuthService({ userRepository, passwordHasher, tokenService });
  const authenticate = createAuthenticateMiddleware({ tokenService, userRepository });

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
    authService,
    loginRateLimiter: createLoginRateLimiter({ skip: () => true }),
    registerRateLimiter: createRegisterRateLimiter({ skip: () => true }),
    authenticate,
  });

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('registers a user with HTTP 201, safe envelope, and no password/token leakage', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: '  Alice Smith  ',
      email: '  Alice@Example.COM ',
      password: 'Password123!',
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      user: {
        id: expect.any(String),
        name: 'Alice Smith',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
    expect(response.body.token).toBeUndefined();
    expect(response.body.user.password).toBeUndefined();
    expect(response.body.user.passwordHash).toBeUndefined();

    const stored = await prisma.user.findFirst({ where: { email: 'alice@example.com' } });
    expect(stored).not.toBeNull();
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('returns HTTP 400 VALIDATION_ERROR for invalid registration inputs or client-supplied role', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: '   ',
      email: 'bad-email',
      password: 'short',
      role: 'ADMIN',
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toBeDefined();
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns structured HTTP 400 VALIDATION_ERROR details with path, message, and code for invalid and unknown fields', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: '   ',
      email: 'bad-email',
      password: 'short',
      unexpectedField: true,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.error.details)).toBe(true);

    const details = response.body.error.details as Array<Record<string, unknown>>;
    expect(details.length).toBeGreaterThanOrEqual(4);
    for (const issue of details) {
      expect(Object.keys(issue).sort()).toEqual(['code', 'field', 'message', 'path']);
      expect(typeof issue['code']).toBe('string');
      expect(typeof issue['field']).toBe('string');
      expect(typeof issue['message']).toBe('string');
      expect(Array.isArray(issue['path'])).toBe(true);
      expect(issue).not.toHaveProperty('pattern');
      expect(issue).not.toHaveProperty('origin');
      expect(issue).not.toHaveProperty('format');
      expect(issue).not.toHaveProperty('expected');
      expect(issue).not.toHaveProperty('keys');
    }

    expect(details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'INVALID_VALUE', field: 'name', path: ['name'] }),
        expect.objectContaining({ code: 'INVALID_FORMAT', field: 'email', path: ['email'] }),
        expect.objectContaining({ code: 'INVALID_VALUE', field: 'password', path: ['password'] }),
        expect.objectContaining({
          code: 'UNRECOGNIZED_FIELD',
          field: 'unexpectedField',
          path: [],
        }),
      ]),
    );

    const missingResponse = await request(app).post('/api/v1/auth/register').send({});
    expect(missingResponse.status).toBe(400);
    expect(missingResponse.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'INVALID_TYPE', field: 'name', path: ['name'] }),
        expect.objectContaining({ code: 'INVALID_TYPE', field: 'email', path: ['email'] }),
        expect.objectContaining({ code: 'INVALID_TYPE', field: 'password', path: ['password'] }),
      ]),
    );
  });

  it('returns HTTP 409 CONFLICT for duplicate normalized email', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123!',
    });

    const duplicate = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice 2',
      email: '  ALICE@example.com ',
      password: 'Password123!',
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: expect.any(String),
      },
    });
  });

  it('allows only one registration to succeed when concurrent requests use the same normalized email', async () => {
    const [res1, res2] = await Promise.all([
      request(app).post('/api/v1/auth/register').send({
        name: 'Race One',
        email: 'RaceUser@Example.com',
        password: 'Password123!',
      }),
      request(app).post('/api/v1/auth/register').send({
        name: 'Race Two',
        email: '  raceuser@example.com ',
        password: 'Password123!',
      }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const count = await prisma.user.count({ where: { email: 'raceuser@example.com' } });
    expect(count).toBe(1);
  });
});
