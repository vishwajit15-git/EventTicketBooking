import { describe, expect, it } from 'vitest';
import { toPublicUser } from '../src/modules/auth/auth.domain.js';
import { normalizeEmail } from '../src/modules/users/user.domain.js';

describe('Auth domain helpers', () => {
  it('normalizes email by trimming whitespace and lowercasing', () => {
    expect(normalizeEmail('  Alice.Smith@Example.COM  ')).toBe('alice.smith@example.com');
  });

  it('projects a public user DTO without exposing passwordHash or extra internal fields', () => {
    const publicUser = toPublicUser({
      id: 'user-uuid-1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'USER',
      passwordHash: '$argon2id$secret-hash',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(publicUser).toEqual({
      id: 'user-uuid-1',
      name: 'Alice',
      email: 'alice@example.com',
      role: 'USER',
    });
    expect('passwordHash' in publicUser).toBe(false);
    expect('createdAt' in publicUser).toBe(false);
  });
});
