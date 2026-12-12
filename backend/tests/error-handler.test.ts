import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler, ValidationError } from '../src/shared/errors/app-error.js';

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
});
