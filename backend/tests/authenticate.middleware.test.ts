import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';
import type { UserRecord, UserRepository } from '../src/modules/users/user.repository.js';
import { UnauthorizedError } from '../src/shared/errors/app-error.js';
import { createAuthenticateMiddleware } from '../src/shared/middleware/authenticate.js';
import { JwtTokenService, type TokenService } from '../src/shared/security/token-service.js';

describe('createAuthenticateMiddleware', () => {
  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const jwtConfig = {
    secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    expiresIn: '1h',
    issuer: 'event-ticket-booking-api',
    audience: 'event-ticket-booking-client',
  } as const;
  const realTokenService = new JwtTokenService(jwtConfig);

  const dbUser: UserRecord = {
    id: userId,
    name: 'Alice Smith',
    email: 'alice@example.com',
    passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash',
    role: 'USER',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function makeMocks(
    foundUser: UserRecord | null = dbUser,
    tokenService: TokenService = realTokenService,
  ) {
    const userRepository: UserRepository = {
      findByNormalizedEmail: vi.fn(),
      findById: vi.fn().mockResolvedValue(foundUser),
      create: vi.fn(),
    };

    const middleware = createAuthenticateMiddleware({
      tokenService,
      userRepository,
    });

    const next = vi.fn() as unknown as NextFunction;
    const res = {} as Response;

    return { userRepository, middleware, next, res };
  }

  it('rejects missing Authorization header with 401 UnauthorizedError', async () => {
    const { middleware, next, res } = makeMocks();
    const req = { headers: {} } as Request;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(UnauthorizedError);
  });

  it('rejects unsupported authorization scheme with 401', async () => {
    const { middleware, next, res } = makeMocks();
    const req = { headers: { authorization: 'Basic dXNlcjpwYXNz' } } as Request;

    await middleware(req, res, next);

    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(UnauthorizedError);
  });

  it.each(['Bearer', 'Bearer ', 'Bearer   '])(
    'rejects empty bearer token header %j with 401',
    async (headerValue) => {
      const { middleware, next, res } = makeMocks();
      const req = { headers: { authorization: headerValue } } as Request;

      await middleware(req, res, next);

      const err = vi.mocked(next).mock.calls[0]?.[0];
      expect(err).toBeInstanceOf(UnauthorizedError);
    },
  );

  it.each([
    'Bearer  token-with-two-spaces',
    'Bearer\ttoken-with-tab',
    'Bearer token-one extra-token',
    ' Bearer leading-space',
    'Bearer trailing-space ',
  ])('rejects malformed bearer header %j with 401', async (headerValue) => {
    const { middleware, next, res } = makeMocks();
    const req = { headers: { authorization: headerValue } } as Request;

    await middleware(req, res, next);

    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(UnauthorizedError);
  });

  it('accepts case-insensitive Bearer scheme and authenticates valid token and existing user', async () => {
    const { middleware, next, res, userRepository } = makeMocks();
    const token = realTokenService.sign({ sub: userId, role: 'USER' });
    const req = { headers: { authorization: `bEaReR ${token}` } } as Request;

    await middleware(req, res, next);

    expect(userRepository.findById).toHaveBeenCalledWith(userId);
    expect(next).toHaveBeenCalledWith();
    expect(req.user).toEqual({
      id: userId,
      name: 'Alice Smith',
      email: 'alice@example.com',
      role: 'USER',
    });
    expect('passwordHash' in (req.user ?? {})).toBe(false);
  });

  it('rejects invalid JWT signature, expired JWT, and invalid claims with 401', async () => {
    const { middleware, next, res, userRepository } = makeMocks();
    const badSigToken = jwt.sign({ role: 'USER' }, 'wrong-secret-0123456789abcdef0123456789', {
      algorithm: 'HS256',
      subject: userId,
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      expiresIn: '1h',
    });
    const expiredToken = jwt.sign({ role: 'USER' }, jwtConfig.secret, {
      algorithm: 'HS256',
      subject: userId,
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      expiresIn: -10,
    });
    const invalidClaimsToken = jwt.sign({ role: 'SUPERADMIN' }, jwtConfig.secret, {
      algorithm: 'HS256',
      subject: userId,
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      expiresIn: '1h',
    });

    for (const token of [badSigToken, expiredToken, invalidClaimsToken]) {
      vi.mocked(next).mockClear();
      const req = { headers: { authorization: `Bearer ${token}` } } as Request;
      await middleware(req, res, next);

      const err = vi.mocked(next).mock.calls[0]?.[0];
      expect(err).toBeInstanceOf(UnauthorizedError);
    }

    expect(userRepository.findById).not.toHaveBeenCalled();
  });

  it('rejects non-UUID subject with 401 without calling findById', async () => {
    const { middleware, next, res, userRepository } = makeMocks();
    const nonUuidToken = realTokenService.sign({ sub: 'not-a-uuid', role: 'USER' });
    const req = { headers: { authorization: `Bearer ${nonUuidToken}` } } as Request;

    await middleware(req, res, next);

    expect(userRepository.findById).not.toHaveBeenCalled();
    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(UnauthorizedError);
  });

  it('rejects missing database user with 401', async () => {
    const { middleware, next, res } = makeMocks(null);
    const token = realTokenService.sign({ sub: userId, role: 'USER' });
    const req = { headers: { authorization: `Bearer ${token}` } } as Request;

    await middleware(req, res, next);

    const err = vi.mocked(next).mock.calls[0]?.[0];
    expect(err).toBeInstanceOf(UnauthorizedError);
    expect(req.user).toBeUndefined();
  });

  it('propagates repository/database errors unchanged to next() rather than converting to 401', async () => {
    const dbError = new Error('PostgreSQL connection refused');
    const { middleware, next, res, userRepository } = makeMocks();
    vi.mocked(userRepository.findById).mockRejectedValue(dbError);
    const token = realTokenService.sign({ sub: userId, role: 'USER' });
    const req = { headers: { authorization: `Bearer ${token}` } } as Request;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledWith(dbError);
    expect(vi.mocked(next).mock.calls[0]?.[0]).not.toBeInstanceOf(UnauthorizedError);
  });

  it('attaches current database role to req.user rather than stale JWT role', async () => {
    const promotedAdmin: UserRecord = { ...dbUser, role: 'ADMIN' };
    const { middleware, next, res } = makeMocks(promotedAdmin);
    const staleUserToken = realTokenService.sign({ sub: userId, role: 'USER' });
    const req = { headers: { authorization: `Bearer ${staleUserToken}` } } as Request;

    await middleware(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.user?.role).toBe('ADMIN');
  });
});
