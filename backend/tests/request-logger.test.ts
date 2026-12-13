import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createRequestLogger } from '../src/shared/middleware/request-logger.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Request ID and structured request logging', () => {
  it('sets a server-generated UUID X-Request-Id ignoring client headers and logs once per request', async () => {
    const logs: string[] = [];
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth: () => Promise.resolve(true),
      requestLogger: createRequestLogger({ log: (entry) => logs.push(entry) }),
    });

    const res = await request(app)
      .get('/api/v1/health?secretQuery=topsecret-value')
      .set('X-Request-Id', 'client-spoofed-id')
      .set('Authorization', 'Bearer super-secret-jwt-token');

    expect(res.status).toBe(200);
    const requestId = res.headers['x-request-id'];
    expect(requestId).toMatch(UUID_REGEX);
    expect(requestId).not.toBe('client-spoofed-id');

    expect(logs).toHaveLength(1);
    const parsed = JSON.parse(logs[0] ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({
      level: 'info',
      requestId,
      method: 'GET',
      path: '/api/v1/health',
      statusCode: 200,
    });
    expect(typeof parsed.durationMs).toBe('number');
    expect(parsed.durationMs as number).toBeGreaterThanOrEqual(0);

    expect(logs[0]).not.toContain('secretQuery');
    expect(logs[0]).not.toContain('topsecret-value');
    expect(logs[0]).not.toContain('super-secret-jwt-token');
    expect(logs[0]).not.toContain('Bearer');
  });

  it('logs failed 404 requests once and does not leak POST bodies or passwords', async () => {
    const logs: string[] = [];
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth: () => Promise.resolve(true),
      requestLogger: createRequestLogger({ log: (entry) => logs.push(entry) }),
    });

    const res = await request(app)
      .post('/api/v1/unknown-route?token=leak-check')
      .send({ password: 'MySecretPassword123!' });

    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toMatch(UUID_REGEX);
    expect(logs).toHaveLength(1);

    const parsed = JSON.parse(logs[0] ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({
      level: 'warn',
      method: 'POST',
      path: '/api/v1/unknown-route',
      statusCode: 404,
    });
    expect(logs[0]).not.toContain('MySecretPassword123!');
    expect(logs[0]).not.toContain('leak-check');
  });

  it('preserves the full mounted path without query parameters for sub-routers', async () => {
    const logs: string[] = [];
    const app = express();
    app.use(createRequestLogger({ log: (entry) => logs.push(entry) }));

    const subRouter = express.Router();
    subRouter.get('/items', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use('/api/v1/sub', subRouter);

    const res = await request(app).get('/api/v1/sub/items?secret=123');
    expect(res.status).toBe(200);
    expect(logs).toHaveLength(1);

    const parsed = JSON.parse(logs[0] ?? '{}') as Record<string, unknown>;
    expect(parsed.path).toBe('/api/v1/sub/items');
    expect(logs[0]).not.toContain('secret');
    expect(logs[0]).not.toContain('123');
  });
});
