import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { UnauthorizedError } from '../src/shared/errors/app-error.js';
import { JwtTokenService } from '../src/shared/security/token-service.js';

describe('JwtTokenService', () => {
  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const service = new JwtTokenService({
    secret,
    expiresIn: '1h',
    issuer: 'event-ticket-booking-api',
    audience: 'event-ticket-booking-client',
  });

  it('signs and verifies a valid HS256 token with sub, role, iss, aud, and exp', () => {
    const token = service.sign({ sub: 'user-123', role: 'USER' });
    const claims = service.verify(token);

    expect(claims).toEqual({ sub: 'user-123', role: 'USER' });

    const decoded = jwt.decode(token, { complete: true });
    expect(decoded?.header.alg).toBe('HS256');
  });

  it('rejects a token with a tampered signature', () => {
    const token = service.sign({ sub: 'user-123', role: 'USER' });
    const parts = token.split('.');
    const tampered = `${parts[0] ?? ''}.${parts[1] ?? ''}.tampered-sig`;

    expect(() => service.verify(tampered)).toThrow(UnauthorizedError);
  });

  it('rejects an expired token', () => {
    const expiredToken = jwt.sign({ role: 'USER' }, secret, {
      algorithm: 'HS256',
      subject: 'user-123',
      issuer: 'event-ticket-booking-api',
      audience: 'event-ticket-booking-client',
      expiresIn: -10,
    });

    expect(() => service.verify(expiredToken)).toThrow(UnauthorizedError);
  });

  it('rejects a token with a mismatched issuer or audience', () => {
    const wrongIssuer = jwt.sign({ role: 'USER' }, secret, {
      algorithm: 'HS256',
      subject: 'user-123',
      issuer: 'wrong-issuer',
      audience: 'event-ticket-booking-client',
      expiresIn: '1h',
    });

    const wrongAudience = jwt.sign({ role: 'USER' }, secret, {
      algorithm: 'HS256',
      subject: 'user-123',
      issuer: 'event-ticket-booking-api',
      audience: 'wrong-audience',
      expiresIn: '1h',
    });

    expect(() => service.verify(wrongIssuer)).toThrow(UnauthorizedError);
    expect(() => service.verify(wrongAudience)).toThrow(UnauthorizedError);
  });

  it('rejects unsigned alg=none tokens', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: 'user-123',
        role: 'ADMIN',
        iss: 'event-ticket-booking-api',
        aud: 'event-ticket-booking-client',
      }),
    ).toString('base64url');
    const unsignedToken = `${header}.${payload}.`;

    expect(() => service.verify(unsignedToken)).toThrow(UnauthorizedError);
  });

  it('rejects tokens whose payload fails claim validation after signature verification', () => {
    const invalidRoleToken = jwt.sign({ role: 'SUPERADMIN' }, secret, {
      algorithm: 'HS256',
      subject: 'user-123',
      issuer: 'event-ticket-booking-api',
      audience: 'event-ticket-booking-client',
      expiresIn: '1h',
    });

    const missingSubToken = jwt.sign({ role: 'USER' }, secret, {
      algorithm: 'HS256',
      issuer: 'event-ticket-booking-api',
      audience: 'event-ticket-booking-client',
      expiresIn: '1h',
    });

    expect(() => service.verify(invalidRoleToken)).toThrow(UnauthorizedError);
    expect(() => service.verify(missingSubToken)).toThrow(UnauthorizedError);
  });

  it('rejects tokens missing numeric exp or iat claims even with a valid signature', () => {
    const missingExpToken = jwt.sign({ role: 'USER' }, secret, {
      algorithm: 'HS256',
      subject: 'user-123',
      issuer: 'event-ticket-booking-api',
      audience: 'event-ticket-booking-client',
    });

    const missingIatToken = jwt.sign({ role: 'USER' }, secret, {
      algorithm: 'HS256',
      subject: 'user-123',
      issuer: 'event-ticket-booking-api',
      audience: 'event-ticket-booking-client',
      expiresIn: '1h',
      noTimestamp: true,
    });

    expect(() => service.verify(missingExpToken)).toThrow(UnauthorizedError);
    expect(() => service.verify(missingIatToken)).toThrow(UnauthorizedError);
  });

  it('validates signing claims at runtime before issuing a token', () => {
    expect(() => service.sign({ sub: '', role: 'USER' })).toThrow();
    expect(() => service.sign({ sub: '   ', role: 'USER' })).toThrow();
    expect(() => service.sign({ sub: 'user-123', role: 'SUPERADMIN' as never })).toThrow();
  });
});
