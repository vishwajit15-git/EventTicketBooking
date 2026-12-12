import fs from 'node:fs';
import { cleanupRunRecords, createE2ePrismaClient, type E2ePrismaLike } from './helpers/e2e-db.js';
import {
  createRunState,
  readRunState,
  releaseRunLock,
  removeRunState,
  RUN_LOCK_FILE_PATH,
  RUN_STATE_FILE_PATH,
} from './helpers/run-context.js';

export type TeardownPrismaClient = E2ePrismaLike & {
  $disconnect: () => Promise<void>;
};

export interface GlobalTeardownDeps {
  createPrisma?: () => TeardownPrismaClient;
  lockPath?: string;
  statePath?: string;
}

export async function runGlobalTeardown(deps: GlobalTeardownDeps = {}): Promise<void> {
  const createPrisma = deps.createPrisma ?? createE2ePrismaClient;
  const lockPath = deps.lockPath ?? RUN_LOCK_FILE_PATH;
  const statePath = deps.statePath ?? RUN_STATE_FILE_PATH;

  const runState = fs.existsSync(statePath)
    ? readRunState(statePath)
    : process.env.E2E_RUN_ID
      ? createRunState(process.env.E2E_RUN_ID)
      : null;

  if (!runState) {
    releaseRunLock(lockPath);
    return;
  }

  const prisma = createPrisma();
  try {
    await cleanupRunRecords(prisma, runState);
    removeRunState(statePath);
    releaseRunLock(lockPath, runState.runId);
  } catch (err) {
    console.error(
      `E2E cleanup failed for runId="${runState.runId}" (emailPrefix="${runState.emailPrefix}", codePrefix="${runState.codePrefix}"). Recovery state preserved at ${statePath}.`,
      err,
    );
    throw err;
  } finally {
    await prisma.$disconnect();
  }
}

export default async function globalTeardown(): Promise<void> {
  await runGlobalTeardown();
}
