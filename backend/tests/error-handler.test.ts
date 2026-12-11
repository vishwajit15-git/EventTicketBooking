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
});
