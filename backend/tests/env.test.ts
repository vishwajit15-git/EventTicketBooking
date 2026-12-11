import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('Environment validation', () => {
  it('accepts valid environment configuration', () => {
    const parsed = parseEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/test_db',
      JWT_SECRET: 'a-very-long-secret-key-that-is-at-least-32-chars',
      CORS_ORIGIN: 'http://localhost:5173',
    });

    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.PORT).toBe(4000);
  });

  it('throws when DATABASE_URL or JWT_SECRET is missing or too short', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        JWT_SECRET: 'short',
      }),
    ).toThrow(/Invalid environment configuration/);
  });
});
