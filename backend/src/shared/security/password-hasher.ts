import argon2 from 'argon2';
import crypto from 'node:crypto';

export interface PasswordHasher {
  hash(plainText: string): Promise<string>;
  verify(hash: string, plainText: string): Promise<boolean>;
  verifyOrDummy(storedHash: string | null, plainText: string): Promise<boolean>;
}

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
} as const;

/**
 * Argon2id password hasher with cached dummy-hash verification to mitigate timing enumeration.
 */
export class Argon2PasswordHasher implements PasswordHasher {
  private dummyHashPromise: Promise<string> | null = null;

  async hash(plainText: string): Promise<string> {
    return argon2.hash(plainText, ARGON2_OPTIONS);
  }

  async verify(hash: string, plainText: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plainText);
    } catch {
      return false;
    }
  }

  async verifyOrDummy(storedHash: string | null, plainText: string): Promise<boolean> {
    if (storedHash !== null) {
      return this.verify(storedHash, plainText);
    }

    const dummyHash = await this.getDummyHash();
    await this.verify(dummyHash, plainText);
    return false;
  }

  private getDummyHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      this.dummyHashPromise = this.hash(crypto.randomBytes(32).toString('hex'));
    }
    return this.dummyHashPromise;
  }
}
