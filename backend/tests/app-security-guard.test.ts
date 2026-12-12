import type { RequestHandler } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { AuthService } from '../src/modules/auth/auth.service.js';

describe('createApp() security guard for auth routes', () => {
  const baseDeps = {
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
  };

  const stubAuthService = {
    register: vi.fn(),
    login: vi.fn(),
  } as unknown as AuthService;

  const stubRateLimiter: RequestHandler = (_req, _res, next) => {
    next();
  };

  const stubAuthenticate: RequestHandler = (_req, _res, next) => {
    next();
  };

  it('works without authService and without requiring loginRateLimiter or authenticate', () => {
    expect(() => createApp(baseDeps)).not.toThrow();
  });

  it('fails fast when authService is provided without loginRateLimiter', () => {
    expect(() =>
      createApp({
        ...baseDeps,
        authService: stubAuthService,
        registerRateLimiter: stubRateLimiter,
        authenticate: stubAuthenticate,
      }),
    ).toThrow(/loginRateLimiter/i);
  });

  it('fails fast when authService is provided without authenticate', () => {
    expect(() =>
      createApp({
        ...baseDeps,
        authService: stubAuthService,
        loginRateLimiter: stubRateLimiter,
        registerRateLimiter: stubRateLimiter,
      }),
    ).toThrow(/authenticate/i);
  });

  it('accepts authService when loginRateLimiter, registerRateLimiter, and authenticate are provided', () => {
    expect(() =>
      createApp({
        ...baseDeps,
        authService: stubAuthService,
        loginRateLimiter: stubRateLimiter,
        registerRateLimiter: stubRateLimiter,
        authenticate: stubAuthenticate,
      }),
    ).not.toThrow();
  });
});
