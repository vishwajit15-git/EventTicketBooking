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

describe('POST /api/v1/auth/register rate limiting (Isolated Default Limiter)', () => {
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

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
    authService,
    loginRateLimiter: createLoginRateLimiter({ skip: () => true }),
    registerRateLimiter: createRegisterRateLimiter(),
    authenticate: createAuthenticateMiddleware({ tokenService, userRepository }),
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

  it('allows 5 registrations per 15 minutes, rejects the 6th with 429, and leaves health and login unaffected', async () => {
    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          name: `User ${String(i)}`,
          email: `user${String(i)}@example.com`,
          password: 'Password123!',
        });

      expect(res.status).toBe(201);
      expect(res.headers['ratelimit-limit']).toBe('5');
      expect(res.headers['x-ratelimit-limit']).toBeUndefined();
    }

    const sixth = await request(app).post('/api/v1/auth/register').send({
      name: 'User 6',
      email: 'user6@example.com',
      password: 'Password123!',
    });

    expect(sixth.status).toBe(429);
    expect(sixth.headers['ratelimit-limit']).toBe('5');
    expect(sixth.headers['x-ratelimit-limit']).toBeUndefined();
    expect(sixth.body).toEqual({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      },
    });

    // Health and login remain unaffected by the registration limiter
    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123!',
    });
    expect(loginRes.status).toBe(401);
  });
});
