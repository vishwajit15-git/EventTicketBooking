import type { RequestHandler } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { AuthService } from '../src/modules/auth/auth.service.js';

describe('Express application security hardening', () => {
  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
  });

  it('returns standard 404 NOT_FOUND JSON envelope for unknown routes', async () => {
    const response = await request(app).get('/api/v1/nonexistent-route');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found.',
      },
    });
  });

  it('sets Helmet security headers and removes X-Powered-By', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBeDefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('enforces CORS allowlist, methods, allowed headers, and disables credentials', async () => {
    const allowedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');

    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();

    const disallowedRes = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example.com');

    expect(disallowedRes.headers['access-control-allow-origin']).toBeUndefined();

    const preflightRes = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');

    expect(preflightRes.headers['access-control-allow-methods']).toBe(
      'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    );
    expect(preflightRes.headers['access-control-allow-headers']).toBe('Content-Type,Authorization');
  });

  it('rejects oversized JSON (>16kb) with 413 PAYLOAD_TOO_LARGE and malformed JSON with 400 VALIDATION_ERROR', async () => {
    const malformed = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"invalid":');

    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    const oversized = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ payload: 'a'.repeat(20 * 1024) }));

    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('fails fast when authService is provided without registerRateLimiter', () => {
    const stubAuthService = { register: vi.fn(), login: vi.fn() } as unknown as AuthService;
    const noop: RequestHandler = (_req, _res, next) => {
      next();
    };

    expect(() =>
      createApp({
        corsOrigins: ['http://localhost:5173'],
        checkDbHealth: () => Promise.resolve(true),
        authService: stubAuthService,
        loginRateLimiter: noop,
        authenticate: noop,
      }),
    ).toThrow(/registerRateLimiter/i);
  });
});
