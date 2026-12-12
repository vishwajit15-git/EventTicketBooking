import { describe, expect, it } from 'vitest';
import { loginSchema } from '../src/modules/auth/auth.schema.js';

describe('loginSchema validation', () => {
  const validPayload = {
    email: '  Alice@Example.COM  ',
    password: 'Password123!',
  };

  it('accepts valid login input and trims/lowercases email', () => {
    const result = loginSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        email: 'alice@example.com',
        password: 'Password123!',
      });
    }
  });

  it('preserves leading and trailing whitespace in password', () => {
    const result = loginSchema.safeParse({
      email: 'alice@example.com',
      password: '  secret  ',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.password).toBe('  secret  ');
    }
  });

  it('rejects missing email or password', () => {
    expect(loginSchema.safeParse({ password: 'Password123!' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'alice@example.com' }).success).toBe(false);
  });

  it('rejects invalid email formats and empty password', () => {
    expect(loginSchema.safeParse({ email: 'not-an-email', password: 'Password1' }).success).toBe(
      false,
    );
    expect(loginSchema.safeParse({ email: 'alice@', password: 'Password1' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'alice@example.com', password: '' }).success).toBe(false);
  });

  it('accepts email at 255 characters and rejects 256 characters', () => {
    const baseLocal = 'a'.repeat(64);
    const domainPrefix = `${'b'.repeat(63)}.${'c'.repeat(63)}.`;
    const email255 = `${baseLocal}@${domainPrefix}${'d'.repeat(58)}.com`;
    const email256 = `${baseLocal}@${domainPrefix}${'d'.repeat(59)}.com`;

    expect(email255.length).toBe(255);
    expect(email256.length).toBe(256);
    expect(loginSchema.safeParse({ email: email255, password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: email256, password: 'x' }).success).toBe(false);
  });

  it('accepts password between 1 and 128 characters and rejects 129 characters', () => {
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'a' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'a'.repeat(128) }).success).toBe(
      true,
    );
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 'a'.repeat(129) }).success).toBe(
      false,
    );
  });

  it('rejects non-string input values and unknown properties', () => {
    expect(loginSchema.safeParse({ email: 123, password: 'Password1' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.com', password: 12345678 }).success).toBe(false);
    expect(
      loginSchema.safeParse({ email: 'a@b.com', password: 'Password1', rememberMe: true }).success,
    ).toBe(false);
  });
});
