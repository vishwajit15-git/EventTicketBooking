import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { RateLimitError } from '../errors/app-error.js';

export interface RateLimiterOptions {
  windowMs?: number;
  max?: number;
  skip?: () => boolean;
}

export type LoginRateLimiterOptions = RateLimiterOptions;

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const DEFAULT_MAX_LOGIN_ATTEMPTS = 10;
const DEFAULT_MAX_REGISTER_ATTEMPTS = 5;

function createIpRateLimiter(defaultMax: number, options: RateLimiterOptions = {}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs ?? FIFTEEN_MINUTES_MS,
    limit: options.max ?? defaultMax,
    standardHeaders: true,
    legacyHeaders: false,
    ...(options.skip ? { skip: options.skip } : {}),
    handler: (_req, _res, next) => {
      next(new RateLimitError());
    },
  });
}

/**
 * Creates an IP-based rate limiter for login requests (10 requests / 15 minutes by default).
 */
export function createLoginRateLimiter(options: RateLimiterOptions = {}): RequestHandler {
  return createIpRateLimiter(DEFAULT_MAX_LOGIN_ATTEMPTS, options);
}

/**
 * Creates an IP-based rate limiter for registration requests (5 requests / 15 minutes by default).
 */
export function createRegisterRateLimiter(options: RateLimiterOptions = {}): RequestHandler {
  return createIpRateLimiter(DEFAULT_MAX_REGISTER_ATTEMPTS, options);
}
