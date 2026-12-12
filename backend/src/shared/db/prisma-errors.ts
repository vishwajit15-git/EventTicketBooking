import { Prisma } from '../../generated/prisma/client.js';

interface DriverAdapterCause {
  originalCode?: string;
  constraint?: {
    index?: string;
  };
}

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
  const rawConstraint = cause['constraint'];
  const index =
    isRecord(rawConstraint) && typeof rawConstraint['index'] === 'string'
      ? rawConstraint['index']
      : undefined;

  return {
    ...(originalCode !== undefined ? { originalCode } : {}),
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
