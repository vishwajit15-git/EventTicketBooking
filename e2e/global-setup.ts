import type { PrismaClient } from '../backend/src/generated/prisma/client.js';
import { seedAdmin } from '../backend/prisma/seed.js';
import { Argon2PasswordHasher } from '../backend/src/shared/security/password-hasher.js';
import { cleanupRunRecords, createE2ePrismaClient, type E2ePrismaLike } from './helpers/e2e-db.js';
import { ensureE2eRunId, loadAndValidateE2eConfig, type E2eConfig } from './helpers/e2e-env.js';
import {
  acquireRunLock,
  createRunState,
  releaseRunLock,
  removeRunState,
  RUN_LOCK_FILE_PATH,
  RUN_STATE_FILE_PATH,
  writeRunState,
} from './helpers/run-context.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export type SetupPrismaClient = E2ePrismaLike & {
  user: { create: PrismaClient['user']['create'] };
  event: { create: PrismaClient['event']['create'] };
  $disconnect: () => Promise<void>;
};

export interface GlobalSetupDeps {
  loadConfig?: () => E2eConfig;
  getRunId?: () => string;
  createPrisma?: () => SetupPrismaClient;
  seedAdminFn?: typeof seedAdmin;
  lockPath?: string;
  statePath?: string;
}

export async function runGlobalSetup(deps: GlobalSetupDeps = {}): Promise<void> {
  const loadConfig = deps.loadConfig ?? loadAndValidateE2eConfig;
  const getRunId = deps.getRunId ?? ensureE2eRunId;
  const createPrisma = deps.createPrisma ?? createE2ePrismaClient;
  const seedAdminFn = deps.seedAdminFn ?? seedAdmin;
  const lockPath = deps.lockPath ?? RUN_LOCK_FILE_PATH;
  const statePath = deps.statePath ?? RUN_STATE_FILE_PATH;

  const config = loadConfig();
  const runId = getRunId();
  acquireRunLock(runId, lockPath);

  const runState = createRunState(runId);
  let prisma: SetupPrismaClient | null = null;
  let statePersisted = false;

  try {
    // Persist run state before creating records so partial setup failures remain recoverable.
    writeRunState(runState, statePath);
    statePersisted = true;

    prisma = createPrisma();
    const passwordHasher = new Argon2PasswordHasher();

    await seedAdminFn({
      prisma: prisma as unknown as PrismaClient,
      passwordHasher,
      env: {
        ADMIN_SEED_EMAIL: config.adminEmail,
        ADMIN_SEED_PASSWORD: config.adminPassword,
      },
    });

    const memberPasswordHash = await passwordHasher.hash(runState.memberPassword);
    await prisma.user.create({
      data: {
        name: runState.memberName,
        email: runState.memberEmail,
        passwordHash: memberPasswordHash,
        role: 'USER',
      },
    });

    const now = Date.now();
    const upcomingEvent = await prisma.event.create({
      data: {
        eventCode: runState.baselineEvents.upcomingEventCode,
        name: runState.baselineEvents.upcomingEventName,
        description: 'Run-scoped upcoming event for Playwright E2E.',
        venue: runState.baselineEvents.upcomingVenue,
        category: runState.baselineEvents.upcomingCategory,
        dateTime: new Date(now + 7 * ONE_DAY_MS),
        ticketPrice: runState.baselineEvents.upcomingTicketPrice,
        totalCapacity: 50,
        availableSeats: 50,
      },
    });

    const soldOutEvent = await prisma.event.create({
      data: {
        eventCode: runState.baselineEvents.soldOutEventCode,
        name: runState.baselineEvents.soldOutEventName,
        description: 'Run-scoped sold-out event for Playwright E2E.',
        venue: runState.baselineEvents.soldOutVenue,
        category: runState.baselineEvents.soldOutCategory,
        dateTime: new Date(now + 10 * ONE_DAY_MS),
        ticketPrice: runState.baselineEvents.soldOutTicketPrice,
        totalCapacity: 20,
        availableSeats: 0,
      },
    });

    const pastEvent = await prisma.event.create({
      data: {
        eventCode: runState.baselineEvents.pastEventCode,
        name: runState.baselineEvents.pastEventName,
        description: 'Run-scoped past event for Playwright E2E.',
        venue: 'Archive Stage',
        category: 'Workshop',
        dateTime: new Date(now - 3 * ONE_DAY_MS),
        ticketPrice: 300,
        totalCapacity: 30,
        availableSeats: 15,
      },
    });

    runState.baselineEvents.upcomingEventId = upcomingEvent.id;
    runState.baselineEvents.soldOutEventId = soldOutEvent.id;
    runState.baselineEvents.pastEventId = pastEvent.id;
    writeRunState(runState, statePath);
  } catch (setupError) {
    let cleanupSucceeded = true;
    if (prisma) {
      try {
        await cleanupRunRecords(prisma, runState);
      } catch (cleanupError) {
        cleanupSucceeded = false;
        console.error(
          `E2E setup failed for runId="${runId}" and rollback cleanup also failed; recovery state preserved at ${statePath}:`,
          cleanupError,
        );
      }
    }

    if (cleanupSucceeded) {
      if (statePersisted) {
        removeRunState(statePath);
      }
      releaseRunLock(lockPath, runId);
    }

    throw setupError;
  } finally {
    if (prisma) {
      await prisma.$disconnect();
    }
  }
}

export default async function globalSetup(): Promise<void> {
  await runGlobalSetup();
}
