import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { RateLimitError } from '../errors/app-error.js';

export interface LoginRateLimiterOptions {
  windowMs?: number;
  max?: number;
  skip?: () => boolean;
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const DEFAULT_MAX_LOGIN_ATTEMPTS = 10;

/**
 * Creates an IP-based rate limiter for login requests with standard RateLimit-* headers.
 */
export function createLoginRateLimiter(options: LoginRateLimiterOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? FIFTEEN_MINUTES_MS,
    limit: options.max ?? DEFAULT_MAX_LOGIN_ATTEMPTS,
    standardHeaders: true,
    legacyHeaders: false,
    ...(options.skip ? { skip: options.skip } : {}),
    handler: (_req, _res, next) => {
      next(new RateLimitError());
    },
  });
}
