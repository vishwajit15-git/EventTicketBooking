import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../src/modules/auth/auth.service.js';
import type { UserRecord, UserRepository } from '../src/modules/users/user.repository.js';
import { UnauthorizedError } from '../src/shared/errors/app-error.js';
import type { PasswordHasher } from '../src/shared/security/password-hasher.js';
import type { TokenService } from '../src/shared/security/token-service.js';

describe('AuthService.login', () => {
  const existingUser: UserRecord = {
    id: 'user-uuid-1',
    name: 'Alice Smith',
    email: 'alice@example.com',
    passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash',
    role: 'USER',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function makeDeps(foundUser: UserRecord | null = existingUser, verifyResult = true) {
    const userRepository: UserRepository = {
      findByNormalizedEmail: vi.fn().mockResolvedValue(foundUser),
      findById: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    };

    const passwordHasher: PasswordHasher = {
      hash: vi.fn(),
      verify: vi.fn(),
      verifyOrDummy: vi.fn().mockResolvedValue(verifyResult),
    };

    const tokenService: TokenService = {
      sign: vi.fn().mockReturnValue('signed-jwt-token'),
      verify: vi.fn(),
    };

    return {
      userRepository,
      passwordHasher,
      tokenService,
      service: new AuthService({ userRepository, passwordHasher, tokenService }),
    };
  }

  it('normalizes email, verifies password, signs JWT with sub and role, and returns public user DTO', async () => {
    const { service, userRepository, passwordHasher, tokenService } = makeDeps(existingUser, true);

    const result = await service.login({
      email: '  Alice@Example.COM  ',
      password: '  Secret123  ',
    });

    expect(userRepository.findByNormalizedEmail).toHaveBeenCalledWith('alice@example.com');
    expect(passwordHasher.verifyOrDummy).toHaveBeenCalledWith(
      existingUser.passwordHash,
      '  Secret123  ',
    );
    expect(tokenService.sign).toHaveBeenCalledWith({
      sub: existingUser.id,
      role: existingUser.role,
    });
    expect(result).toEqual({
      token: 'signed-jwt-token',
      user: {
        id: 'user-uuid-1',
        name: 'Alice Smith',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
    expect('passwordHash' in result.user).toBe(false);
  });

  it('throws UnauthorizedError INVALID_CREDENTIALS for wrong password and does not sign a token', async () => {
    const { service, passwordHasher, tokenService } = makeDeps(existingUser, false);

    let caught: unknown;
    try {
      await service.login({ email: 'alice@example.com', password: 'WrongPassword' });
    } catch (err) {
      caught = err;
    }

    expect(passwordHasher.verifyOrDummy).toHaveBeenCalledWith(
      existingUser.passwordHash,
      'WrongPassword',
    );
    expect(tokenService.sign).not.toHaveBeenCalled();
    expect(caught).toBeInstanceOf(UnauthorizedError);
    expect((caught as UnauthorizedError).code).toBe('INVALID_CREDENTIALS');
    expect((caught as UnauthorizedError).message).toBe('Invalid email or password.');
  });

  it('calls verifyOrDummy(null, password) for unknown email, throws identical error, and does not sign a token', async () => {
    const { service, passwordHasher, tokenService } = makeDeps(null, false);

    let caught: unknown;
    try {
      await service.login({ email: 'unknown@example.com', password: 'AnyPassword123' });
    } catch (err) {
      caught = err;
    }

    expect(passwordHasher.verifyOrDummy).toHaveBeenCalledWith(null, 'AnyPassword123');
    expect(tokenService.sign).not.toHaveBeenCalled();
    expect(caught).toBeInstanceOf(UnauthorizedError);
    expect((caught as UnauthorizedError).code).toBe('INVALID_CREDENTIALS');
    expect((caught as UnauthorizedError).message).toBe('Invalid email or password.');
  });

  it('authenticates an ADMIN account, signs JWT with role ADMIN, and omits passwordHash', async () => {
    const adminUser: UserRecord = {
      ...existingUser,
      id: 'admin-uuid-1',
      name: 'Admin User',
      email: 'admin@example.com',
      role: 'ADMIN',
    };
    const { service, tokenService } = makeDeps(adminUser, true);

    const result = await service.login({
      email: 'admin@example.com',
      password: 'AdminPassword123!',
    });

    expect(tokenService.sign).toHaveBeenCalledWith({
      sub: 'admin-uuid-1',
      role: 'ADMIN',
    });
    expect(result).toEqual({
      token: 'signed-jwt-token',
      user: {
        id: 'admin-uuid-1',
        name: 'Admin User',
        email: 'admin@example.com',
        role: 'ADMIN',
      },
    });
    expect('passwordHash' in result.user).toBe(false);
  });
});
