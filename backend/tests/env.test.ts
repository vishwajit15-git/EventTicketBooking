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

  it('requires explicit valid non-wildcard HTTPS CORS_ORIGIN and 64-char hex JWT_SECRET in production while keeping dev defaults', () => {
    const validProdSecret = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const validDb = 'postgresql://user:pass@localhost:5432/test_db';

    const dev = parseEnv({
      NODE_ENV: 'development',
      DATABASE_URL: validDb,
      JWT_SECRET: 'dev-secret-at-least-32-characters-long',
    });
    expect(dev.CORS_ORIGIN).toBe('http://localhost:5173');

    // Production CORS_ORIGIN validation
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: validDb,
        JWT_SECRET: validProdSecret,
      }),
    ).toThrow(/CORS_ORIGIN/i);

    for (const badOrigin of [
      '*',
      'http://events.example.com',
      'https://localhost:5173',
      'https://sub.localhost:5173',
      'https://127.0.0.1:5173',
      'https://127.0.0.2:5173',
      'https://127.10.20.30',
      'https://[::1]:5173',
      'https://[0:0:0:0:0:0:0:1]:5173',
      'not-a-url',
      'https://events.example.com/path',
      'https://events.example.com?a=1',
      'https://events.example.com#frag',
    ]) {
      expect(() =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: validDb,
          JWT_SECRET: validProdSecret,
          CORS_ORIGIN: badOrigin,
        }),
      ).toThrow(/CORS_ORIGIN/i);
    }

    // Production JWT_SECRET validation (rejects placeholders and non-64-hex formats)
    for (const badSecret of [
      'CHANGE_ME_GENERATE_WITH_CRYPTO_RANDOM_BYTES_32',
      'replace-with-a-random-secret-of-at-least-32-characters',
      'not-64-hex-characters-but-still-at-least-32-chars',
      'g'.repeat(64),
      'a'.repeat(63),
    ]) {
      expect(() =>
        parseEnv({
          NODE_ENV: 'production',
          DATABASE_URL: validDb,
          JWT_SECRET: badSecret,
          CORS_ORIGIN: 'https://events.example.com',
        }),
      ).toThrow(/JWT_SECRET/i);
    }

    const singleProd = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: validDb,
      JWT_SECRET: validProdSecret,
      CORS_ORIGIN: 'https://events.example.com',
    });
    expect(singleProd.CORS_ORIGIN).toBe('https://events.example.com');

    const multiProd = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: validDb,
      JWT_SECRET: validProdSecret,
      CORS_ORIGIN: 'https://events.example.com, https://admin.example.com',
    });
    expect(multiProd.CORS_ORIGIN).toBe('https://events.example.com, https://admin.example.com');
  });

  it('defaults TRUST_PROXY to false, accepts bounded hop counts, and rejects unrestricted true', () => {
    const validDb = 'postgresql://user:pass@localhost:5432/test_db';
    const validSecret = 'dev-secret-at-least-32-characters-long';

    const defaultEnv = parseEnv({
      DATABASE_URL: validDb,
      JWT_SECRET: validSecret,
    });
    expect(defaultEnv.TRUST_PROXY).toBe(false);

    const oneHop = parseEnv({
      DATABASE_URL: validDb,
      JWT_SECRET: validSecret,
      TRUST_PROXY: '1',
    });
    expect(oneHop.TRUST_PROXY).toBe(1);

    for (const badProxy of ['true', '-1', '11', 'all']) {
      expect(() =>
        parseEnv({
          DATABASE_URL: validDb,
          JWT_SECRET: validSecret,
          TRUST_PROXY: badProxy,
        }),
      ).toThrow(/TRUST_PROXY/i);
    }
  });
});
