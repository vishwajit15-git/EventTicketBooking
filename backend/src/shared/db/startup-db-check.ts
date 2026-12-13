import { Prisma } from '../../generated/prisma/client.js';
import { getDatabaseUnavailableReason } from './prisma-errors.js';

export const STARTUP_DB_RETRY_DEFAULTS = {
  maxDeadlineMs: 30_000,
  backoffScheduleMs: [1_000, 2_000, 4_000, 8_000] as const,
} as const;

const TRANSIENT_NODE_SOCKET_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);

const PERMANENT_PG_SQLSTATES = new Set(['28P01', '28000', '3D000', '42501']);
const PERMANENT_PRISMA_CODES = new Set(['P1000', 'P1003', 'P1010', 'P1013']);
const PG_POOL_TIMEOUT_MESSAGE_PATTERN =
  /connection timeout|timeout exceeded when trying to connect/i;

export interface StartupDbErrorClassification {
  transient: boolean;
  reason: string;
}

export interface WaitForDatabaseReadyDeps {
  probe: () => Promise<void>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  logWarn?: (message: string) => void;
  logError?: (message: string) => void;
  maxDeadlineMs?: number;
  backoffScheduleMs?: readonly number[];
}

export interface WaitForDatabaseReadyResult {
  ok: boolean;
  attempts: number;
  elapsedMs: number;
  reason?: string;
}

export interface EnsureDatabaseReadyOrExitDeps {
  waitForDb: () => Promise<WaitForDatabaseReadyResult>;
  disconnect: () => Promise<void>;
  exit: (code: number) => void;
  onReady?: () => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getNestedDriverAdapterCode(err: Prisma.PrismaClientKnownRequestError): string | null {
  const driverAdapterError = err.meta?.['driverAdapterError'];
  if (!isRecord(driverAdapterError)) {
    return null;
  }
  const cause = driverAdapterError['cause'];
  if (!isRecord(cause)) {
    return null;
  }
  if (typeof cause['code'] === 'string' && cause['code'].length > 0) {
    return cause['code'];
  }
  if (typeof cause['originalCode'] === 'string' && cause['originalCode'].length > 0) {
    return cause['originalCode'];
  }
  return null;
}

function getDirectErrorCode(err: unknown): string | null {
  if (!isRecord(err) || typeof err['code'] !== 'string' || err['code'].length === 0) {
    return null;
  }
  return err['code'];
}

/**
 * Classifies a startup database probe error into a safe, non-sensitive reason code
 * and whether retrying is appropriate. Never returns raw error messages or credentials.
 */
export function classifyStartupDbError(err: unknown): StartupDbErrorClassification {
  const unavailableReason = getDatabaseUnavailableReason(err);
  if (unavailableReason !== null) {
    return { transient: true, reason: unavailableReason };
  }

  if (err instanceof Prisma.PrismaClientInitializationError && err.errorCode) {
    if (PERMANENT_PRISMA_CODES.has(err.errorCode)) {
      return { transient: false, reason: `PRISMA_INIT_${err.errorCode}` };
    }
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (PERMANENT_PRISMA_CODES.has(err.code)) {
      return { transient: false, reason: `PRISMA_${err.code}` };
    }

    const nestedCode = getNestedDriverAdapterCode(err);
    if (nestedCode) {
      if (TRANSIENT_NODE_SOCKET_CODES.has(nestedCode)) {
        return { transient: true, reason: `NODE_${nestedCode}` };
      }
      if (PERMANENT_PG_SQLSTATES.has(nestedCode)) {
        return { transient: false, reason: `PG_${nestedCode}` };
      }
    }
  }

  const directCode = getDirectErrorCode(err);
  if (directCode) {
    if (TRANSIENT_NODE_SOCKET_CODES.has(directCode)) {
      return { transient: true, reason: `NODE_${directCode}` };
    }
    if (PERMANENT_PG_SQLSTATES.has(directCode)) {
      return { transient: false, reason: `PG_${directCode}` };
    }
  }

  if (err instanceof Error && PG_POOL_TIMEOUT_MESSAGE_PATTERN.test(err.message)) {
    return { transient: true, reason: 'PG_CONNECTION_TIMEOUT' };
  }

  return {
    transient: false,
    reason: 'UNKNOWN_ERROR',
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Waits for the database probe to succeed using bounded exponential backoff
 * up to a maximum startup deadline, failing fast on permanent or unknown errors.
 */
export async function waitForDatabaseReady(
  deps: WaitForDatabaseReadyDeps,
): Promise<WaitForDatabaseReadyResult> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const logWarn =
    deps.logWarn ??
    ((msg: string) => {
      console.warn(msg);
    });
  const logError =
    deps.logError ??
    ((msg: string) => {
      console.error(msg);
    });
  const maxDeadlineMs = deps.maxDeadlineMs ?? STARTUP_DB_RETRY_DEFAULTS.maxDeadlineMs;
  const backoffScheduleMs =
    deps.backoffScheduleMs && deps.backoffScheduleMs.length > 0
      ? deps.backoffScheduleMs
      : STARTUP_DB_RETRY_DEFAULTS.backoffScheduleMs;

  const startMs = now();

  for (let attempts = 1; ; attempts += 1) {
    try {
      await deps.probe();
      return {
        ok: true,
        attempts,
        elapsedMs: Math.max(0, now() - startMs),
      };
    } catch (err) {
      const { transient, reason } = classifyStartupDbError(err);
      const elapsedMs = Math.max(0, now() - startMs);
      const remainingMs = maxDeadlineMs - elapsedMs;

      if (!transient || remainingMs <= 0) {
        logError(
          `Startup database check failed (attempt=${String(attempts)}, elapsedMs=${String(elapsedMs)}, transient=${String(transient)}, reason=${reason}).`,
        );
        return {
          ok: false,
          attempts,
          elapsedMs,
          reason,
        };
      }

      const scheduleIdx = Math.min(attempts - 1, backoffScheduleMs.length - 1);
      const scheduledMs = backoffScheduleMs[scheduleIdx] ?? 8_000;
      const delayMs = Math.min(scheduledMs, remainingMs);

      logWarn(
        `Startup database check failed (attempt=${String(attempts)}, elapsedMs=${String(elapsedMs)}, transient=true, reason=${reason}). Retrying in ${String(delayMs)}ms...`,
      );
      await sleep(delayMs);

      const postSleepElapsedMs = Math.max(0, now() - startMs);
      if (postSleepElapsedMs >= maxDeadlineMs) {
        logError(
          `Startup database check failed after deadline (attempt=${String(attempts)}, elapsedMs=${String(postSleepElapsedMs)}, transient=true, reason=${reason}).`,
        );
        return {
          ok: false,
          attempts,
          elapsedMs: postSleepElapsedMs,
          reason,
        };
      }
    }
  }
}

/**
 * Runs startup database readiness verification and cleanly disconnects Prisma
 * before exiting with code 1 if readiness fails.
 */
export async function ensureDatabaseReadyOrExit(
  deps: EnsureDatabaseReadyOrExitDeps,
): Promise<boolean> {
  const result = await deps.waitForDb();
  if (!result.ok) {
    try {
      await deps.disconnect();
    } catch {
      // Ensure process still exits with code 1 if disconnect rejects.
    }
    deps.exit(1);
    return false;
  }

  deps.onReady?.();
  return true;
}
