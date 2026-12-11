import { describe, expect, it } from 'vitest';
import {
  AppError,
  ConflictError,
  DatabaseUnavailableError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from '../src/shared/errors/app-error.js';

describe('Typed AppError subclasses', () => {
  it('constructs ValidationError with 400 and optional details', () => {
    const details = [{ field: 'email', message: 'Invalid email' }];
    const err = new ValidationError('Invalid input', details);

    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).toBe('Invalid input');
    expect(err.details).toEqual(details);
  });

  it('constructs UnauthorizedError with 401', () => {
    const err = new UnauthorizedError('Invalid credentials', 'INVALID_CREDENTIALS');
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(401);
    expect(err.code).toBe('INVALID_CREDENTIALS');
  });

  it('constructs ForbiddenError with 403', () => {
    const err = new ForbiddenError();
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(403);
    expect(err.code).toBe('FORBIDDEN');
  });

  it('constructs NotFoundError with 404', () => {
    const err = new NotFoundError('Event not found');
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
  });

  it('constructs ConflictError with 409', () => {
    const err = new ConflictError('Email already registered', 'EMAIL_EXISTS');
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('EMAIL_EXISTS');
  });

  it('constructs RateLimitError with 429', () => {
    const err = new RateLimitError();
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(429);
    expect(err.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('constructs DatabaseUnavailableError with 503', () => {
    const err = new DatabaseUnavailableError();
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(503);
    expect(err.code).toBe('SERVICE_UNAVAILABLE');
  });
});
