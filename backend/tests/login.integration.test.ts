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

const TEST_TOKEN_CONFIG = {
  secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  expiresIn: '1h',
  issuer: 'event-ticket-booking-api',
  audience: 'event-ticket-booking-client',
} as const;

describe('POST /api/v1/auth/login (HTTP + PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  const userRepository = new PrismaUserRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const tokenService = new JwtTokenService(TEST_TOKEN_CONFIG);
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
    const passwordHash = await passwordHasher.hash('  CorrectPass123  ');
    await userRepository.create({
      name: 'Alice Smith',
      email: 'alice@example.com',
      passwordHash,
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('logs in with valid credentials and returns verifiable JWT and safe public user DTO', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: '  CorrectPass123  ',
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      token: expect.any(String),
      user: {
        id: expect.any(String),
        name: 'Alice Smith',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
    expect(response.body.user.passwordHash).toBeUndefined();

    const claims = tokenService.verify(response.body.token as string);
    expect(claims).toEqual({
      sub: response.body.user.id,
      role: 'USER',
    });
  });

  it('supports case-insensitive and whitespace-insensitive email login', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      email: '  ALICE@Example.COM  ',
      password: '  CorrectPass123  ',
    });

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe('alice@example.com');
  });

  it('returns identical 401 INVALID_CREDENTIALS response for wrong password and unknown email', async () => {
    const wrongPasswordRes = await request(app).post('/api/v1/auth/login').send({
      email: 'alice@example.com',
      password: 'WrongPassword',
    });

    const unknownEmailRes = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'WrongPassword',
    });

    expect(wrongPasswordRes.status).toBe(401);
    expect(unknownEmailRes.status).toBe(401);
    expect(wrongPasswordRes.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      },
    });
    expect(unknownEmailRes.body).toEqual(wrongPasswordRes.body);
  });

  it('returns 400 VALIDATION_ERROR for malformed input or unexpected fields', async () => {
    const response = await request(app).post('/api/v1/auth/login').send({
      email: 'not-an-email',
      password: '',
      extra: true,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/v1/auth/login rate limiting (Isolated Limiter)', () => {
  const prisma = createTestPrismaClient();
  const userRepository = new PrismaUserRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const tokenService = new JwtTokenService(TEST_TOKEN_CONFIG);
  const authService = new AuthService({ userRepository, passwordHasher, tokenService });
  const authenticate = createAuthenticateMiddleware({ tokenService, userRepository });

  const isolatedApp = createApp({
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
    authService,
    loginRateLimiter: createLoginRateLimiter({ max: 2, windowMs: 60_000 }),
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

  it('enforces 429 RATE_LIMIT_EXCEEDED with standard headers and no legacy headers', async () => {
    const first = await request(isolatedApp).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123',
    });
    const second = await request(isolatedApp).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123',
    });
    const third = await request(isolatedApp).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123',
    });

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(first.headers['ratelimit-limit']).toBeDefined();
    expect(first.headers['x-ratelimit-limit']).toBeUndefined();

    expect(third.status).toBe(429);
    expect(third.body).toEqual({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      },
    });
  });
});
