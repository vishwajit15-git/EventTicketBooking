import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('Environment validation', () => {
  it('accepts valid environment configuration with 1h JWT defaults', () => {
    const parsed = parseEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test_db',
      JWT_SECRET: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      CORS_ORIGIN: 'http://localhost:5173',
    });

    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.PORT).toBe(4000);
    expect(parsed.JWT_EXPIRES_IN).toBe('1h');
    expect(parsed.JWT_ISSUER).toBe('event-ticket-booking-api');
    expect(parsed.JWT_AUDIENCE).toBe('event-ticket-booking-client');
  });

  it('allows overriding JWT_EXPIRES_IN, JWT_ISSUER, and JWT_AUDIENCE', () => {
    const parsed = parseEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test_db',
      JWT_SECRET: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      JWT_EXPIRES_IN: '15m',
      JWT_ISSUER: 'custom-issuer',
      JWT_AUDIENCE: 'custom-audience',
    });

    expect(parsed.JWT_EXPIRES_IN).toBe('15m');
    expect(parsed.JWT_ISSUER).toBe('custom-issuer');
    expect(parsed.JWT_AUDIENCE).toBe('custom-audience');
  });

  it('throws when DATABASE_URL or JWT_SECRET is missing or too short', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        JWT_SECRET: 'short',
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it('throws when JWT_EXPIRES_IN has an invalid duration format', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/test_db',
        JWT_SECRET: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        JWT_EXPIRES_IN: 'not-a-duration',
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it('requires explicit non-wildcard CORS_ORIGIN in production while keeping dev default', () => {
    const validSecret = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const validDb = 'postgresql://user:pass@localhost:5432/test_db';

    const dev = parseEnv({
      NODE_ENV: 'development',
      DATABASE_URL: validDb,
      JWT_SECRET: validSecret,
    });
    expect(dev.CORS_ORIGIN).toBe('http://localhost:5173');

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: validDb,
        JWT_SECRET: validSecret,
      }),
    ).toThrow(/CORS_ORIGIN/i);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: validDb,
        JWT_SECRET: validSecret,
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/CORS_ORIGIN/i);

    const prod = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: validDb,
      JWT_SECRET: validSecret,
      CORS_ORIGIN: 'https://events.example.com',
    });
    expect(prod.CORS_ORIGIN).toBe('https://events.example.com');
  });
});
