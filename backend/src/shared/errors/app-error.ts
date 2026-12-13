import type { NextFunction, Request, Response } from 'express';
import { getDatabaseUnavailableReason } from '../db/prisma-errors.js';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Request validation failed.', details?: unknown) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required.', code = 'UNAUTHORIZED') {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action.') {
    super(403, 'FORBIDDEN', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found.') {
    super(404, 'NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict.', code = 'CONFLICT') {
    super(409, code, message);
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Too many requests. Please try again later.') {
    super(429, 'RATE_LIMIT_EXCEEDED', message);
  }
}

export class DatabaseUnavailableError extends AppError {
  constructor(message = 'Database service is currently unavailable.') {
    super(503, 'SERVICE_UNAVAILABLE', message);
  }
}

interface BodyParserError {
  type?: unknown;
  status?: unknown;
}

function isMalformedJsonError(err: unknown): boolean {
  if (!(err instanceof SyntaxError)) {
    return false;
  }
  const parserErr = err as BodyParserError;
  return parserErr.type === 'entity.parse.failed' && parserErr.status === 400;
}

function isPayloadTooLargeError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const parserErr = err as BodyParserError;
  return parserErr.type === 'entity.too.large' || parserErr.status === 413;
}

/**
 * Terminal middleware for unmatched routes, forwarding a standard 404 NotFoundError.
 */
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError('Route not found.'));
}

/**
 * Central Express error handler returning the standard JSON error envelope.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (isMalformedJsonError(err)) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body.',
      },
    });
    return;
  }

  if (isPayloadTooLargeError(err)) {
    res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds the 16kb limit.',
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  const dbUnavailableReason = getDatabaseUnavailableReason(err);
  if (dbUnavailableReason) {
    const requestId = (req as Request & { requestId?: string }).requestId;
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'database_unavailable',
        reason: dbUnavailableReason,
        ...(requestId ? { requestId } : {}),
      }),
    );
    const dbErr = new DatabaseUnavailableError(
      'Database service is currently busy or unavailable. Please try again.',
    );
    res.status(dbErr.statusCode).json({
      error: {
        code: dbErr.code,
        message: dbErr.message,
      },
    });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
    },
  });
}
