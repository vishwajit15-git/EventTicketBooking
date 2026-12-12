import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../src/modules/auth/auth.service.js';
import type { UserRecord, UserRepository } from '../src/modules/users/user.repository.js';
import { ConflictError } from '../src/shared/errors/app-error.js';
import type { PasswordHasher } from '../src/shared/security/password-hasher.js';
import type { TokenService } from '../src/shared/security/token-service.js';

describe('AuthService.register', () => {
  function makeDeps() {
    const userRepository: UserRepository = {
      findByNormalizedEmail: vi.fn().mockResolvedValue(null),
      findById: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async (input) => {
        const record: UserRecord = {
          id: 'user-uuid-1',
          name: input.name,
          email: input.email,
          passwordHash: input.passwordHash,
          role: 'USER',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        return record;
      }),
    };

    const passwordHasher: PasswordHasher = {
      hash: vi.fn().mockResolvedValue('$argon2id$hashed-password'),
      verify: vi.fn().mockResolvedValue(true),
      verifyOrDummy: vi.fn().mockResolvedValue(false),
    };

    const tokenService: TokenService = {
      sign: vi.fn(),
      verify: vi.fn(),
    };

    return {
      userRepository,
      passwordHasher,
      tokenService,
      service: new AuthService({ userRepository, passwordHasher, tokenService }),
    };
  }

  it('normalizes email, hashes raw password, creates user with role USER without pre-lookup, and excludes passwordHash', async () => {
    const { service, userRepository, passwordHasher } = makeDeps();

    const result = await service.register({
      name: 'Alice',
      email: '  Alice@Example.COM ',
      password: '  Secret123  ',
    });

    expect(userRepository.findByNormalizedEmail).not.toHaveBeenCalled();
    expect(passwordHasher.hash).toHaveBeenCalledWith('  Secret123  ');
    expect(userRepository.create).toHaveBeenCalledWith({
      name: 'Alice',
      email: 'alice@example.com',
      passwordHash: '$argon2id$hashed-password',
    });
    expect(result).toEqual({
      user: {
        id: 'user-uuid-1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
    expect('passwordHash' in result.user).toBe(false);
    expect('password' in result.user).toBe(false);
  });

  it('propagates ConflictError translated by repository on duplicate email', async () => {
    const { service, userRepository } = makeDeps();
    vi.mocked(userRepository.create).mockRejectedValue(
      new ConflictError('Email is already registered.', 'CONFLICT'),
    );

    await expect(
      service.register({
        name: 'Alice',
        email: 'ALICE@example.com',
        password: 'Password123',
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('propagates unexpected repository errors without converting them to ConflictError', async () => {
    const { service, userRepository } = makeDeps();
    vi.mocked(userRepository.create).mockRejectedValue(new Error('Connection reset'));

    await expect(
      service.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      }),
    ).rejects.toThrow('Connection reset');
  });

  it('does not call repository.create if password hashing fails', async () => {
    const { service, userRepository, passwordHasher } = makeDeps();
    vi.mocked(passwordHasher.hash).mockRejectedValue(new Error('Argon2 failure'));

    await expect(
      service.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'Password123',
      }),
    ).rejects.toThrow('Argon2 failure');

    expect(userRepository.create).not.toHaveBeenCalled();
  });
});
