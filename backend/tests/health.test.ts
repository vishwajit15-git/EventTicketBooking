import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

describe('GET /api/v1/health', () => {
  it('returns 200 OK when database is connected', async () => {
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth: () => Promise.resolve(true),
    });

    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(response.body).toEqual({ status: 'ok', db: 'connected' });
  });

  it('returns 503 Service Unavailable when database is disconnected', async () => {
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth: () => Promise.resolve(false),
    });

    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(503);
    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(response.body).toEqual({ status: 'error', db: 'disconnected' });
  });
});
