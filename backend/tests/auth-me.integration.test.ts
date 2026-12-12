import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { PrismaUserRepository } from '../src/modules/users/prisma-user.repository.js';
import type { UserRepository } from '../src/modules/users/user.repository.js';
import { errorHandler } from '../src/shared/errors/app-error.js';
import { createAuthenticateMiddleware } from '../src/shared/middleware/authenticate.js';
import { authorize } from '../src/shared/middleware/authorize.js';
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

describe('GET /api/v1/auth/me & Authorization (HTTP + PostgreSQL Integration)', () => {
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

  // Test-only ADMIN route using real authenticate + authorize('ADMIN') without adding dummy production routes
  const adminTestApp = express();
  adminTestApp.get('/api/v1/test-admin-only', authenticate, authorize('ADMIN'), (req, res) => {
    res.status(200).json({ ok: true, user: req.user });
  });
  adminTestApp.use(errorHandler);

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedAndLogin(email: string, role: 'USER' | 'ADMIN' = 'USER') {
    const passwordHash = await passwordHasher.hash('Password123!');
    const created = await prisma.user.create({
      data: {
        name: 'Test User',
        email,
        passwordHash,
        role,
      },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'Password123!',
    });

    return {
      userId: created.id,
      token: loginRes.body.token as string,
    };
  }

  it('returns 200 and safe user DTO for valid login JWT without passwordHash', async () => {
    const { userId, token } = await seedAndLogin('alice@example.com');

    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: userId,
        name: 'Test User',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
    expect(response.body.user.passwordHash).toBeUndefined();
  });

  it('returns 401 for missing, malformed, invalid-signature, expired, or non-UUID tokens', async () => {
    const { userId } = await seedAndLogin('alice@example.com');

    const badSig = jwt.sign({ role: 'USER' }, 'wrong-secret-0123456789abcdef0123456789', {
      algorithm: 'HS256',
      subject: userId,
      issuer: TEST_TOKEN_CONFIG.issuer,
      audience: TEST_TOKEN_CONFIG.audience,
      expiresIn: '1h',
    });

    const expired = jwt.sign({ role: 'USER' }, TEST_TOKEN_CONFIG.secret, {
      algorithm: 'HS256',
      subject: userId,
      issuer: TEST_TOKEN_CONFIG.issuer,
      audience: TEST_TOKEN_CONFIG.audience,
      expiresIn: -5,
    });

    const nonUuid = tokenService.sign({ sub: 'not-a-uuid', role: 'USER' });

    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer bad token')).status,
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${badSig}`)).status,
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${expired}`)).status,
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${nonUuid}`)).status,
    ).toBe(401);
  });

  it('returns 401 when the authenticated user has been deleted from PostgreSQL', async () => {
    const { userId, token } = await seedAndLogin('deleted@example.com');
    await prisma.user.delete({ where: { id: userId } });

    const response = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(401);
  });

  it('propagates repository/database failures as 500 instead of 401', async () => {
    const { userId } = await seedAndLogin('alice@example.com');
    const token = tokenService.sign({ sub: userId, role: 'USER' });

    const failingRepo: UserRepository = {
      findByNormalizedEmail: vi.fn(),
      findById: vi.fn().mockRejectedValue(new Error('Database connection lost')),
      create: vi.fn(),
    };
    const failingAuth = createAuthenticateMiddleware({ tokenService, userRepository: failingRepo });
    const failingApp = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth: () => Promise.resolve(true),
      authService: new AuthService({ userRepository: failingRepo, passwordHasher, tokenService }),
      loginRateLimiter: createLoginRateLimiter({ skip: () => true }),
      registerRateLimiter: createRegisterRateLimiter({ skip: () => true }),
      authenticate: failingAuth,
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await request(failingApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`);
    consoleSpy.mockRestore();

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_SERVER_ERROR');
  });

  it('reflects database role changes immediately in both directions, overriding stale JWT roles', async () => {
    // 1. USER logs in -> promoted to ADMIN in DB
    const promoted = await seedAndLogin('promoted@example.com', 'USER');
    expect(
      (
        await request(adminTestApp)
          .get('/api/v1/test-admin-only')
          .set('Authorization', `Bearer ${promoted.token}`)
      ).status,
    ).toBe(403);

    await prisma.user.update({ where: { id: promoted.userId }, data: { role: 'ADMIN' } });

    const mePromoted = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${promoted.token}`);
    expect(mePromoted.status).toBe(200);
    expect(mePromoted.body.user.role).toBe('ADMIN');
    expect(
      (
        await request(adminTestApp)
          .get('/api/v1/test-admin-only')
          .set('Authorization', `Bearer ${promoted.token}`)
      ).status,
    ).toBe(200);

    // 2. ADMIN logs in -> demoted to USER in DB
    const demoted = await seedAndLogin('demoted@example.com', 'ADMIN');
    expect(
      (
        await request(adminTestApp)
          .get('/api/v1/test-admin-only')
          .set('Authorization', `Bearer ${demoted.token}`)
      ).status,
    ).toBe(200);

    await prisma.user.update({ where: { id: demoted.userId }, data: { role: 'USER' } });

    const meDemoted = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${demoted.token}`);
    expect(meDemoted.status).toBe(200);
    expect(meDemoted.body.user.role).toBe('USER');
    expect(
      (
        await request(adminTestApp)
          .get('/api/v1/test-admin-only')
          .set('Authorization', `Bearer ${demoted.token}`)
      ).status,
    ).toBe(403);
  });

  it('keeps public health, registration, and login endpoints accessible without Authorization header', async () => {
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    expect(
      (
        await request(app).post('/api/v1/auth/register').send({
          name: 'Public User',
          email: 'public@example.com',
          password: 'Password123!',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await request(app).post('/api/v1/auth/login').send({
          email: 'public@example.com',
          password: 'Password123!',
        })
      ).status,
    ).toBe(200);
  });
});
