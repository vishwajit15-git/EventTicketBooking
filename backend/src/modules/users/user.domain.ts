export type UserRole = 'USER' | 'ADMIN';

/**
 * Normalizes an email address to match PostgreSQL LOWER(BTRIM(email)) uniqueness.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
