import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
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

describe('GET /api/v1/health/live and /api/v1/health/ready', () => {
  it('liveness returns 200 { status: "ok" } without calling checkDbHealth', async () => {
    const checkDbHealth = vi.fn().mockRejectedValue(new Error('DB down'));
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth,
    });

    const response = await request(app).get('/api/v1/health/live');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(checkDbHealth).not.toHaveBeenCalled();
  });

  it('liveness returns 503 { status: "shutting_down" } during shutdown without calling checkDbHealth', async () => {
    const checkDbHealth = vi.fn().mockResolvedValue(true);
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth,
      isShuttingDown: () => true,
    });

    const response = await request(app).get('/api/v1/health/live');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'shutting_down' });
    expect(checkDbHealth).not.toHaveBeenCalled();
  });

  it('readiness returns 200 { status: "ok", db: "connected" } when database check succeeds', async () => {
    const checkDbHealth = vi.fn().mockResolvedValue(true);
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth,
      isShuttingDown: () => false,
    });

    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', db: 'connected' });
    expect(checkDbHealth).toHaveBeenCalledTimes(1);
  });

  it('readiness returns 503 { status: "error", db: "disconnected" } when database check fails without leaking internals', async () => {
    const checkDbHealth = vi.fn().mockResolvedValue(false);
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth,
    });

    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'error', db: 'disconnected' });
  });

  it('readiness returns 503 { status: "shutting_down" } during shutdown without querying database', async () => {
    const checkDbHealth = vi.fn().mockResolvedValue(true);
    const app = createApp({
      corsOrigins: ['http://localhost:5173'],
      checkDbHealth,
      isShuttingDown: () => true,
    });

    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'shutting_down' });
    expect(checkDbHealth).not.toHaveBeenCalled();
  });

  it('readiness returns 500 without exposing internal database details when checkDbHealth rejects unexpectedly', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const checkDbHealth = vi
        .fn()
        .mockRejectedValue(
          new Error('postgres://internal-host:5432/private_database password=secret'),
        );
      const app = createApp({
        corsOrigins: ['http://localhost:5173'],
        checkDbHealth,
      });

      const response = await request(app).get('/api/v1/health/ready');
      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred.',
        },
      });
      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain('postgres://');
      expect(serialized).not.toContain('internal-host');
      expect(serialized).not.toContain('private_database');
      expect(serialized).not.toContain('password=secret');
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
