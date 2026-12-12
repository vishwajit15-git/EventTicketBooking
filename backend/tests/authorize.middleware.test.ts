import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthorizedError } from '../src/shared/errors/app-error.js';
import { authorize } from '../src/shared/middleware/authorize.js';

describe('authorize middleware', () => {
  const res = {} as Response;

  it('allows ADMIN when authorize("ADMIN") is required', () => {
    const next = vi.fn() as unknown as NextFunction;
    const req = {
      user: { id: 'u1', name: 'Admin', email: 'admin@example.com', role: 'ADMIN' },
    } as Request;

    authorize('ADMIN')(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects USER with 403 ForbiddenError when authorize("ADMIN") is required', () => {
    const next = vi.fn() as unknown as NextFunction;
    const req = {
      user: { id: 'u2', name: 'User', email: 'user@example.com', role: 'USER' },
    } as Request;

    authorize('ADMIN')(req, res, next);

    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(ForbiddenError);
  });

  it('rejects missing req.user with 401 UnauthorizedError', () => {
    const next = vi.fn() as unknown as NextFunction;
    const req = {} as Request;

    authorize('USER')(req, res, next);

    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(UnauthorizedError);
  });

  it('allows USER when authorize("USER") is required', () => {
    const next = vi.fn() as unknown as NextFunction;
    const req = {
      user: { id: 'u2', name: 'User', email: 'user@example.com', role: 'USER' },
    } as Request;

    authorize('USER')(req, res, next);

    expect(next).toHaveBeenCalledWith();
  });

  it('supports multiple allowed roles and uses current req.user.role', () => {
    const middleware = authorize('USER', 'ADMIN');
    const nextUser = vi.fn() as unknown as NextFunction;
    const nextAdmin = vi.fn() as unknown as NextFunction;

    middleware(
      { user: { id: 'u1', name: 'User', email: 'u@example.com', role: 'USER' } } as Request,
      res,
      nextUser,
    );
    middleware(
      { user: { id: 'u2', name: 'Admin', email: 'a@example.com', role: 'ADMIN' } } as Request,
      res,
      nextAdmin,
    );

    expect(nextUser).toHaveBeenCalledWith();
    expect(nextAdmin).toHaveBeenCalledWith();
  });
});
