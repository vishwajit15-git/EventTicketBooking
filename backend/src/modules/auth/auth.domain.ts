import type { UserRole } from '../../shared/security/token-service.js';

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
 * Normalizes an email address to match PostgreSQL LOWER(BTRIM(email)) uniqueness.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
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
