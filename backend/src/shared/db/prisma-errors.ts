import { Prisma } from '../../generated/prisma/client.js';

interface DriverAdapterCause {
  originalCode?: string;
  code?: string;
  constraint?: {
    index?: string;
  };
}

const TRANSIENT_DB_PRISMA_CODES = new Set(['P1001', 'P1008', 'P1017', 'P2024']);
const TRANSIENT_PG_SQLSTATES = new Set(['53300', '55P03', '57014']);
const TRANSIENT_P2028_MESSAGE_PATTERN = /unable to start a transaction in the given time/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getDriverAdapterCause(
  err: Prisma.PrismaClientKnownRequestError,
): DriverAdapterCause | null {
  const driverAdapterError = err.meta?.['driverAdapterError'];
  if (!isRecord(driverAdapterError)) {
    return null;
  }

  const cause = driverAdapterError['cause'];
  if (!isRecord(cause)) {
    return null;
  }

  const originalCode =
    typeof cause['originalCode'] === 'string' ? cause['originalCode'] : undefined;
  const code = typeof cause['code'] === 'string' ? cause['code'] : undefined;
  const rawConstraint = cause['constraint'];
  const index =
    isRecord(rawConstraint) && typeof rawConstraint['index'] === 'string'
      ? rawConstraint['index']
      : undefined;

  return {
    ...(originalCode !== undefined ? { originalCode } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(index !== undefined ? { constraint: { index } } : {}),
  };
}

/**
 * Checks whether a Prisma P2002 error targets one of the expected constraint/index names,
 * supporting both standard `meta.target` and Prisma 7 driver-adapter `driverAdapterError` metadata.
 */
export function matchesUniqueConstraintTarget(
  err: Prisma.PrismaClientKnownRequestError,
  knownTargets: ReadonlySet<string>,
): boolean {
  if (err.code !== 'P2002') {
    return false;
  }

  const target = err.meta?.['target'];
  if (Array.isArray(target)) {
    return (
      target.length === 1 &&
      typeof target[0] === 'string' &&
      knownTargets.has(target[0].toLowerCase())
    );
  }
  if (typeof target === 'string') {
    return knownTargets.has(target.toLowerCase());
  }

  const adapterIndex = getDriverAdapterCause(err)?.constraint?.index;
  return typeof adapterIndex === 'string' && knownTargets.has(adapterIndex.toLowerCase());
}

/**
 * Detects PostgreSQL SQLSTATE 22003 integer/numeric overflow errors from both
 * Prisma 7 driver-adapter P2020 errors and legacy PrismaClientUnknownRequestError.
 */
export function isSqlState22003Overflow(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2020') {
    return getDriverAdapterCause(err)?.originalCode === '22003';
  }

  return (
    err instanceof Prisma.PrismaClientUnknownRequestError &&
    err.message.includes('code: "22003"') &&
    (err.message.includes('numeric field overflow') || err.message.includes('integer out of range'))
  );
}

/**
 * Returns a safe, non-sensitive diagnostic code for transient PostgreSQL / Prisma
 * timeout or connection-availability errors, or null if the error is not transient.
 *
 * Limitation: Prisma uses P2028 for both interactive transaction timeouts and
 * closed-transaction programming misuse without a structured subcode, so P2028
 * classification narrows on timeout/start-wait message indicators.
 */
export function getDatabaseUnavailableReason(err: unknown): string | null {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (TRANSIENT_DB_PRISMA_CODES.has(err.code)) {
      return `PRISMA_${err.code}`;
    }
    if (err.code === 'P2028' && TRANSIENT_P2028_MESSAGE_PATTERN.test(err.message)) {
      return 'PRISMA_P2028_TIMEOUT';
    }
    const cause = getDriverAdapterCause(err);
    const pgCode = cause?.code ?? cause?.originalCode;
    if (pgCode && TRANSIENT_PG_SQLSTATES.has(pgCode)) {
      return `PG_${pgCode}`;
    }
  }

  if (
    err instanceof Prisma.PrismaClientInitializationError &&
    err.errorCode &&
    TRANSIENT_DB_PRISMA_CODES.has(err.errorCode)
  ) {
    return `PRISMA_INIT_${err.errorCode}`;
  }

  if (isRecord(err) && typeof err['code'] === 'string') {
    if (TRANSIENT_PG_SQLSTATES.has(err['code'])) {
      return `PG_${err['code']}`;
    }
  }

  return null;
}

/**
 * Detects transient PostgreSQL / Prisma timeout or connection-availability errors
 * (e.g., lock_timeout 55P03, statement_timeout 57014, pool timeout P2024, or P2028 timeout).
 */
export function isDatabaseTimeoutOrUnavailableError(err: unknown): boolean {
  return getDatabaseUnavailableReason(err) !== null;
}
