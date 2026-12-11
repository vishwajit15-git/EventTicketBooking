import { describe, expect, it, vi } from 'vitest';
import { Argon2PasswordHasher } from '../src/shared/security/password-hasher.js';

describe('Argon2PasswordHasher', () => {
  it('hashes a password using Argon2id and never returns plaintext', async () => {
    const hasher = new Argon2PasswordHasher();
    const hash = await hasher.hash('SuperSecret123');

    expect(hash).not.toBe('SuperSecret123');
    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('verifies matching password as true and non-matching password as false', async () => {
    const hasher = new Argon2PasswordHasher();
    const hash = await hasher.hash('CorrectHorseBatteryStaple');

    await expect(hasher.verify(hash, 'CorrectHorseBatteryStaple')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'WrongPassword')).resolves.toBe(false);
  });

  it('executes real Argon2id verification against a cached dummy hash when storedHash is null', async () => {
    const hasher = new Argon2PasswordHasher();
    const verifySpy = vi.spyOn(hasher, 'verify');

    const firstResult = await hasher.verifyOrDummy(null, 'AnyPassword123');
    const secondResult = await hasher.verifyOrDummy(null, 'AnotherPassword123');

    expect(firstResult).toBe(false);
    expect(secondResult).toBe(false);
    expect(verifySpy).toHaveBeenCalledTimes(2);

    const firstDummyHash = verifySpy.mock.calls[0]?.[0];
    const secondDummyHash = verifySpy.mock.calls[1]?.[0];
    expect(firstDummyHash).toMatch(/^\$argon2id\$/);
    expect(firstDummyHash).toBe(secondDummyHash);
  });

  it('verifies normally when storedHash is provided to verifyOrDummy', async () => {
    const hasher = new Argon2PasswordHasher();
    const hash = await hasher.hash('MyPassword123');

    await expect(hasher.verifyOrDummy(hash, 'MyPassword123')).resolves.toBe(true);
    await expect(hasher.verifyOrDummy(hash, 'WrongPassword')).resolves.toBe(false);
  });
});
