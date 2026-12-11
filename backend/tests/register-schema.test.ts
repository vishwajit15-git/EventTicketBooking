import { describe, expect, it } from 'vitest';
import { registerSchema } from '../src/modules/auth/auth.schema.js';

describe('registerSchema validation', () => {
  const validPayload = {
    name: '  Alice Smith  ',
    email: '  Alice@Example.COM  ',
    password: 'Password123!',
  };

  it('accepts a valid registration request and trims/normalizes name and email', () => {
    const result = registerSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        name: 'Alice Smith',
        email: 'alice@example.com',
        password: 'Password123!',
      });
    }
  });

  it('rejects missing name, email, or password', () => {
    expect(registerSchema.safeParse({ email: 'a@b.com', password: 'Password1' }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ name: 'Alice', password: 'Password1' }).success).toBe(false);
    expect(registerSchema.safeParse({ name: 'Alice', email: 'a@b.com' }).success).toBe(false);
  });

  it('rejects empty or whitespace-only name', () => {
    expect(registerSchema.safeParse({ ...validPayload, name: '' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validPayload, name: '     ' }).success).toBe(false);
  });

  it('accepts name at 120 characters and rejects 121 characters', () => {
    expect(registerSchema.safeParse({ ...validPayload, name: 'a'.repeat(120) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validPayload, name: 'a'.repeat(121) }).success).toBe(
      false,
    );
  });

  it('rejects invalid email formats', () => {
    expect(registerSchema.safeParse({ ...validPayload, email: 'not-an-email' }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ ...validPayload, email: 'alice@' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validPayload, email: '@example.com' }).success).toBe(
      false,
    );
  });

  it('accepts valid email at 255 characters and rejects 256 characters', () => {
    const baseLocal = 'a'.repeat(64);
    const domainPrefix = `${'b'.repeat(63)}.${'c'.repeat(63)}.`;
    const email255 = `${baseLocal}@${domainPrefix}${'d'.repeat(58)}.com`;
    const email256 = `${baseLocal}@${domainPrefix}${'d'.repeat(59)}.com`;

    expect(email255.length).toBe(255);
    expect(email256.length).toBe(256);
    expect(registerSchema.safeParse({ ...validPayload, email: email255 }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validPayload, email: email256 }).success).toBe(false);
  });

  it('accepts password at 8 and 128 characters, and rejects 7 or 129 characters', () => {
    expect(registerSchema.safeParse({ ...validPayload, password: 'p'.repeat(7) }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ ...validPayload, password: 'p'.repeat(8) }).success).toBe(
      true,
    );
    expect(registerSchema.safeParse({ ...validPayload, password: 'p'.repeat(128) }).success).toBe(
      true,
    );
    expect(registerSchema.safeParse({ ...validPayload, password: 'p'.repeat(129) }).success).toBe(
      false,
    );
  });

  it('rejects non-string input values', () => {
    expect(registerSchema.safeParse({ ...validPayload, name: 123 }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validPayload, email: true }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validPayload, password: 12345678 }).success).toBe(false);
  });

  it('rejects client-supplied role (USER or ADMIN)', () => {
    expect(registerSchema.safeParse({ ...validPayload, role: 'ADMIN' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validPayload, role: 'USER' }).success).toBe(false);
  });

  it('rejects unexpected request properties', () => {
    expect(registerSchema.safeParse({ ...validPayload, isVerified: true }).success).toBe(false);
  });

  it('preserves password leading/trailing whitespace rather than silently trimming', () => {
    const result = registerSchema.safeParse({
      name: 'Alice',
      email: 'alice@example.com',
      password: '  pass  ',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.password).toBe('  pass  ');
      expect(result.data.password.length).toBe(8);
    }
  });
});
