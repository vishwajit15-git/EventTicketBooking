import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import { errorHandler, ValidationError } from '../src/shared/errors/app-error.js';
import { createRequestLogger } from '../src/shared/middleware/request-logger.js';

describe('Express errorHandler middleware', () => {
  function createErrorTestApp(thrower: () => never) {
    const app = express();
    app.get('/test-error', () => {
      thrower();
    });
    app.use(errorHandler);
    return app;
  }

  it('formats AppError subclasses using the standard JSON error envelope', async () => {
    const app = createErrorTestApp(() => {
      throw new ValidationError('Request validation failed.', [
        { field: 'email', message: 'Invalid email' },
      ]);
    });

    const response = await request(app).get('/test-error');
    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: [{ field: 'email', message: 'Invalid email' }],
      },
    });
  });

  it('returns 500 without leaking internal error details for unexpected errors', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createErrorTestApp(() => {
      throw new Error('Sensitive database connection string leak');
    });

    const response = await request(app).get('/test-error');
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(consoleSpy).toHaveBeenCalledOnce();
    consoleSpy.mockRestore();
  });

  it('maps malformed JSON SyntaxError to 400 VALIDATION_ERROR without exposing parser details', async () => {
    const app = express();
    app.use(express.json({ limit: '16kb' }));
    app.post('/echo', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    const response = await request(app)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body.',
      },
    });
  });

  it('maps oversized JSON body to 413 PAYLOAD_TOO_LARGE', async () => {
    const app = express();
    app.use(express.json({ limit: '16kb' }));
    app.post('/echo', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    const oversized = JSON.stringify({ data: 'x'.repeat(20 * 1024) });
    const response = await request(app)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send(oversized);

    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the 16kb limit.',
      },
    });
  });

  it('treats unrelated SyntaxError instances as 500 INTERNAL_SERVER_ERROR without leaking details', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createErrorTestApp(() => {
      throw new SyntaxError('Internal regex compilation failure');
    });

    const response = await request(app).get('/test-error');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('Internal regex');
    consoleSpy.mockRestore();
  });

  it('maps verified PostgreSQL/Prisma timeouts to 503 with safe server diagnostics including requestId', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const lockTimeoutErr = new Prisma.PrismaClientKnownRequestError(
      'canceling statement due to lock timeout on SELECT * FROM events FOR UPDATE',
      {
        code: 'P2010',
        clientVersion: '7.10.1',
        meta: {
          driverAdapterError: {
            cause: { code: '55P03' },
          },
        },
      },
    );

    const poolTimeoutErr = new Prisma.PrismaClientKnownRequestError(
      'Timed out fetching a new connection from the connection pool',
      {
        code: 'P2024',
        clientVersion: '7.10.1',
      },
    );

    const txTimeoutErr = new Prisma.PrismaClientKnownRequestError(
      'Transaction API error: Unable to start a transaction in the given time.',
      {
        code: 'P2028',
        clientVersion: '7.10.1',
      },
    );

    const transientInitErr = new Prisma.PrismaClientInitializationError(
      "Can't reach database server at postgresql://secret:pass@db:5432",
      '7.10.1',
      'P1001',
    );

    const cases = [
      { err: lockTimeoutErr, expectedReason: 'PG_55P03' },
      { err: poolTimeoutErr, expectedReason: 'PRISMA_P2024' },
      { err: txTimeoutErr, expectedReason: 'PRISMA_P2028_TIMEOUT' },
      { err: transientInitErr, expectedReason: 'PRISMA_INIT_P1001' },
    ];

    for (const { err, expectedReason } of cases) {
      consoleErrorSpy.mockClear();
      const app = express();
      app.use(createRequestLogger({ log: () => {}, generateId: () => 'req-503-id' }));
      app.get('/test-error', () => {
        throw err;
      });
      app.use(errorHandler);

      const response = await request(app).get('/test-error');
      expect(response.status).toBe(503);
      expect(response.headers['x-request-id']).toBe('req-503-id');
      expect(response.body).toEqual({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database service is currently busy or unavailable. Please try again.',
        },
      });
      expect(JSON.stringify(response.body)).not.toContain('SELECT');
      expect(JSON.stringify(response.body)).not.toContain('secret:pass');

      expect(consoleErrorSpy).toHaveBeenCalledOnce();
      const logged = String(consoleErrorSpy.mock.calls[0]?.[0] ?? '');
      expect(JSON.parse(logged)).toEqual({
        level: 'error',
        event: 'database_unavailable',
        reason: expectedReason,
        requestId: 'req-503-id',
      });
      expect(logged).not.toContain('SELECT');
      expect(logged).not.toContain('secret:pass');
    }

    consoleErrorSpy.mockRestore();
  });

  it('keeps closed-transaction P2028 misuse and permanent P1000 init failures as 500 INTERNAL_SERVER_ERROR', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const closedTxErr = new Prisma.PrismaClientKnownRequestError(
      'Transaction API error: Transaction already closed: A commit cannot be executed on a closed transaction.',
      {
        code: 'P2028',
        clientVersion: '7.10.1',
      },
    );

    const authInitErr = new Prisma.PrismaClientInitializationError(
      'Authentication failed against database server',
      '7.10.1',
      'P1000',
    );

    const unrelatedP2028TimeoutWordErr = new Prisma.PrismaClientKnownRequestError(
      'Transaction API error: Invalid timeout option passed by caller',
      {
        code: 'P2028',
        clientVersion: '7.10.1',
      },
    );

    for (const err of [closedTxErr, authInitErr, unrelatedP2028TimeoutWordErr]) {
      consoleErrorSpy.mockClear();
      const app = createErrorTestApp(() => {
        throw err;
      });
      const response = await request(app).get('/test-error');
      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred.',
        },
      });
      expect(consoleErrorSpy).toHaveBeenCalledOnce();
    }

    consoleErrorSpy.mockRestore();
  });
});
