import type { UserRole } from '../users/user.domain.js';

export interface PublicUserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface UserProjectionSource {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

/**
 * Projects a persisted user record to a safe public DTO without password hashes or internal fields.
 */
export function toPublicUser(user: UserProjectionSource): PublicUserDTO {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}
