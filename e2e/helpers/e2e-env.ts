import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_E2E_DB_NAME = 'event_booking_e2e';
const REQUIRED_E2E_DB_HOST = '127.0.0.1';
const REQUIRED_E2E_DB_PORT = '5432';
const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(CURRENT_DIR, '..', '..');
export const E2E_ENV_FILE_PATH = path.resolve(REPO_ROOT, 'backend', '.env.e2e');

export interface E2eConfig {
  envFilePath: string;
  databaseUrl: string;
  adminEmail: string;
  adminPassword: string;
  jwtSecret: string;
}

/**
 * Validates that an E2E database URL targets postgresql://user:pass@127.0.0.1:5432/event_booking_e2e.
 */
export function validateE2eDatabaseUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    throw new Error(
      `E2E_DATABASE_URL must be configured (in environment or ${E2E_ENV_FILE_PATH}).`,
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new Error('E2E_DATABASE_URL is not a valid URL.');
  }

  if (parsedUrl.protocol !== 'postgresql:' && parsedUrl.protocol !== 'postgres:') {
    throw new Error(
      `E2E_DATABASE_URL must use postgresql:// or postgres:// protocol, received "${parsedUrl.protocol}".`,
    );
  }

  if (parsedUrl.hostname !== REQUIRED_E2E_DB_HOST) {
    throw new Error(
      `Refusing E2E database host "${parsedUrl.hostname || '(empty)'}". Expected "${REQUIRED_E2E_DB_HOST}".`,
    );
  }

  if (parsedUrl.port !== REQUIRED_E2E_DB_PORT) {
    throw new Error(
      `Refusing E2E database port "${parsedUrl.port || '(empty)'}". Expected "${REQUIRED_E2E_DB_PORT}".`,
    );
  }

  if (!parsedUrl.username || !parsedUrl.password) {
    throw new Error('E2E_DATABASE_URL must include both username and password credentials.');
  }

  const dbName = parsedUrl.pathname.replace(/^\//, '');
  if (dbName !== REQUIRED_E2E_DB_NAME) {
    throw new Error(
      `Refusing to run E2E tests against "${dbName || '(empty)'}". Expected "${REQUIRED_E2E_DB_NAME}".`,
    );
  }

  return trimmed;
}

/**
 * Loads backend/.env.e2e deterministically and validates all required E2E variables
 * before Playwright starts any webServer processes.
 */
export function loadAndValidateE2eConfig(): E2eConfig {
  dotenv.config({ path: E2E_ENV_FILE_PATH, quiet: true });

  const databaseUrl = validateE2eDatabaseUrl(process.env.E2E_DATABASE_URL);

  const adminEmail = process.env.E2E_ADMIN_EMAIL?.trim();
  if (!adminEmail) {
    throw new Error('E2E_ADMIN_EMAIL must be configured.');
  }

  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  if (!adminPassword || adminPassword.length < 8) {
    throw new Error('E2E_ADMIN_PASSWORD must be configured and at least 8 characters.');
  }

  const jwtSecret = process.env.E2E_JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('E2E_JWT_SECRET must be configured and at least 32 characters.');
  }

  return {
    envFilePath: E2E_ENV_FILE_PATH,
    databaseUrl,
    adminEmail,
    adminPassword,
    jwtSecret,
  };
}

/**
 * Generates or reuses a unique per-execution run ID across coordinator and worker processes.
 */
export function ensureE2eRunId(): string {
  if (!process.env.E2E_RUN_ID) {
    process.env.E2E_RUN_ID = `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  }
  return process.env.E2E_RUN_ID;
}
