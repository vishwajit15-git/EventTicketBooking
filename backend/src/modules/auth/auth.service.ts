import type { PasswordHasher } from '../../shared/security/password-hasher.js';
import { normalizeEmail } from '../users/user.domain.js';
import type { UserRepository } from '../users/user.repository.js';
import { toPublicUser, type PublicUserDTO } from './auth.domain.js';
import type { RegisterInput } from './auth.schema.js';

export interface AuthServiceDeps {
  userRepository: UserRepository;
  passwordHasher: PasswordHasher;
}

export interface RegisterResult {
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
}
