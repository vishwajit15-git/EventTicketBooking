import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './e2e-env.js';

export const RUN_STATE_FILE_PATH = path.resolve(REPO_ROOT, 'e2e', '.run-state.json');
export const RUN_LOCK_FILE_PATH = path.resolve(REPO_ROOT, 'e2e', '.run.lock');

export interface BaselineEventsState {
  upcomingEventCode: string;
  upcomingEventName: string;
  upcomingVenue: string;
  upcomingCategory: string;
  upcomingTicketPrice: number;
  upcomingEventId?: string;
  soldOutEventCode: string;
  soldOutEventName: string;
  soldOutVenue: string;
  soldOutCategory: string;
  soldOutTicketPrice: number;
  soldOutEventId?: string;
  pastEventCode: string;
  pastEventName: string;
  pastEventId?: string;
}

export interface E2eRunState {
  runId: string;
  emailPrefix: string;
  codePrefix: string;
  memberEmail: string;
  memberPassword: string;
  memberName: string;
  baselineEvents: BaselineEventsState;
  createdAt: string;
}

/**
 * Builds deterministic run-scoped prefixes and unique fixture identifiers for one E2E execution.
 */
export function createRunState(runId: string): E2eRunState {
  if (!runId || runId.trim().length === 0) {
    throw new Error('runId must be a non-empty string.');
  }

  const lowerId = runId.toLowerCase();
  const upperId = runId.toUpperCase();
  const emailPrefix = `e2e-${lowerId}-`;
  const codePrefix = `E2E-${upperId}-`;

  return {
    runId,
    emailPrefix,
    codePrefix,
    memberEmail: `${emailPrefix}member@eventbooking.test`,
    memberPassword: `E2eUser-${randomBytes(8).toString('hex')}!1`,
    memberName: `E2E Member ${upperId}`,
    baselineEvents: {
      upcomingEventCode: `${codePrefix}UPCOMING`,
      upcomingEventName: `E2E Upcoming Concert ${upperId}`,
      upcomingVenue: 'Grand Heritage Hall',
      upcomingCategory: 'Music',
      upcomingTicketPrice: 500,
      soldOutEventCode: `${codePrefix}SOLDOUT`,
      soldOutEventName: `E2E Sold Out Gala ${upperId}`,
      soldOutVenue: 'Chamber Pavilion',
      soldOutCategory: 'Theater',
      soldOutTicketPrice: 750,
      pastEventCode: `${codePrefix}PAST`,
      pastEventName: `E2E Past Showcase ${upperId}`,
    },
    createdAt: new Date().toISOString(),
  };
}

/**
 * Acquires an exclusive lock file so simultaneous E2E runs cannot share runtime state.
 */
export function acquireRunLock(runId: string, lockPath: string = RUN_LOCK_FILE_PATH): void {
  let fd: number;
  try {
    fd = fs.openSync(lockPath, 'wx');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') {
      throw new Error(
        `Another E2E run is active or a previous run failed cleanup (lock exists at ${lockPath}).`,
      );
    }
    throw err;
  }

  try {
    fs.writeFileSync(
      fd,
      JSON.stringify({ pid: process.pid, runId, createdAt: new Date().toISOString() }, null, 2),
      'utf8',
    );
  } finally {
    fs.closeSync(fd);
  }
}

export function releaseRunLock(
  lockPath: string = RUN_LOCK_FILE_PATH,
  expectedRunId?: string,
): void {
  if (!fs.existsSync(lockPath)) {
    return;
  }

  if (expectedRunId !== undefined) {
    const raw = fs.readFileSync(lockPath, 'utf8');
    let parsed: { runId?: unknown };
    try {
      parsed = JSON.parse(raw) as { runId?: unknown };
    } catch {
      throw new Error(`Refusing to release lock at ${lockPath}: lock file is malformed.`);
    }
    if (parsed.runId !== expectedRunId) {
      throw new Error(
        `Refusing to release lock ownership mismatch: expected "${expectedRunId}", found "${String(parsed.runId)}".`,
      );
    }
  }

  fs.unlinkSync(lockPath);
}

export function writeRunState(state: E2eRunState, statePath: string = RUN_STATE_FILE_PATH): void {
  const tempPath = `${statePath}.${String(process.pid)}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tempPath, statePath);
}

export function readRunState(statePath: string = RUN_STATE_FILE_PATH): E2eRunState {
  const raw = fs.readFileSync(statePath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<E2eRunState>;

  if (
    typeof parsed.runId !== 'string' ||
    parsed.runId.trim().length === 0 ||
    typeof parsed.emailPrefix !== 'string' ||
    parsed.emailPrefix !== `e2e-${parsed.runId.toLowerCase()}-` ||
    typeof parsed.codePrefix !== 'string' ||
    parsed.codePrefix !== `E2E-${parsed.runId.toUpperCase()}-` ||
    typeof parsed.memberEmail !== 'string' ||
    typeof parsed.memberPassword !== 'string'
  ) {
    throw new Error(`Invalid E2E run-state file at ${statePath}.`);
  }

  return parsed as E2eRunState;
}

export function removeRunState(statePath: string = RUN_STATE_FILE_PATH): void {
  if (fs.existsSync(statePath)) {
    fs.unlinkSync(statePath);
  }
}
