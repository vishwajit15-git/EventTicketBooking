import { UnauthorizedError } from '../../shared/errors/app-error.js';
import type { PasswordHasher } from '../../shared/security/password-hasher.js';
import type { TokenService } from '../../shared/security/token-service.js';
import { normalizeEmail } from '../users/user.domain.js';
import type { UserRepository } from '../users/user.repository.js';
import { toPublicUser, type PublicUserDTO } from './auth.domain.js';
import type { LoginInput, RegisterInput } from './auth.schema.js';

export interface AuthServiceDeps {
  userRepository: UserRepository;
  passwordHasher: PasswordHasher;
  tokenService: TokenService;
}

export interface RegisterResult {
  user: PublicUserDTO;
}

export interface LoginResult {
  token: string;
  user: PublicUserDTO;
}

export class AuthService {
  constructor(private readonly deps: AuthServiceDeps) {}

  async register(input: RegisterInput): Promise<RegisterResult> {
    const email = normalizeEmail(input.email);
    const passwordHash = await this.deps.passwordHasher.hash(input.password);

    const created = await this.deps.userRepository.create({
      name: input.name,
      email,
      passwordHash,
    });

    return {
      user: toPublicUser(created),
    };
  }

  async login(input: LoginInput): Promise<LoginResult> {
    const email = normalizeEmail(input.email);
    const user = await this.deps.userRepository.findByNormalizedEmail(email);

    const isValid = await this.deps.passwordHasher.verifyOrDummy(
      user?.passwordHash ?? null,
      input.password,
    );

    if (!user || !isValid) {
      throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const token = this.deps.tokenService.sign({
      sub: user.id,
      role: user.role,
    });

    return {
      token,
      user: toPublicUser(user),
    };
  }
}
