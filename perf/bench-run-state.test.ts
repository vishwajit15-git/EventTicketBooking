import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTLING_DEADLINE_MS,
  drainActiveRequests,
  readManifest,
  recoverAndCleanupRun,
  validatePerfApiBaseUrl,
  verifyHotEventPostContention,
  verifyRunUsersIdentity,
  waitForStableState,
  writeManifestAtomically,
  type BenchManifest,
  type RecoveryDbAdapter,
} from './bench-run-state.js';

function createTempManifestPath(name = 'manifest.json'): { dir: string; filePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'perf-bench-test-'));
  return { dir, filePath: path.join(dir, name) };
}

function createBaseManifest(overrides: Partial<BenchManifest> = {}): BenchManifest {
  return {
    runId: 'RUN1',
    startedAt: '2026-12-13T00:00:00.000Z',
    hotEventCode: 'PERF-HOT-RUN1',
    hotEventId: 'hot-evt-1',
    hotEventCapacity: 50,
    runUsers: [{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test' }],
    authorizedEventIds: ['up-evt-1', 'hot-evt-1'],
    operations: [],
    ...overrides,
  };
}

function createMockDb(overrides: Partial<RecoveryDbAdapter> = {}): RecoveryDbAdapter {
  return {
    findRunUsers: vi
      .fn()
      .mockResolvedValue([{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test', role: 'USER' }]),
    findEventByCode: vi
      .fn()
      .mockResolvedValue({ id: 'hot-evt-1', availableSeats: 50, totalCapacity: 50 }),
    findBookingsByUserIds: vi.fn().mockResolvedValue([]),
    findBookingsByEventId: vi.fn().mockResolvedValue([]),
    findEventsByIds: vi
      .fn()
      .mockResolvedValue([{ id: 'hot-evt-1', availableSeats: 50, totalCapacity: 50 }]),
    findBookingStatus: vi.fn().mockResolvedValue('CANCELLED'),
    deleteScopedBookings: vi.fn().mockResolvedValue(0),
    deleteEventById: vi.fn().mockResolvedValue(1),
    deleteRunUsersByIds: vi.fn().mockResolvedValue(1),
    ...overrides,
  };
}

describe('Benchmark run-state, URL guards, and crash recovery', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('rejects unsafe API URLs and accepts only http://127.0.0.1:3200/api/v1', () => {
    expect(validatePerfApiBaseUrl('http://127.0.0.1:3200/api/v1')).toBe(
      'http://127.0.0.1:3200/api/v1',
    );
    expect(validatePerfApiBaseUrl('http://127.0.0.1:3200/api/v1/')).toBe(
      'http://127.0.0.1:3200/api/v1',
    );

    for (const bad of [
      undefined,
      '',
      'not-a-url',
      'https://127.0.0.1:3200/api/v1',
      'http://localhost:3200/api/v1',
      'http://127.0.0.1:3000/api/v1',
      'http://127.0.0.1:3100/api/v1',
      'http://127.0.0.1:3200/api/v2',
    ]) {
      expect(() => validatePerfApiBaseUrl(bad)).toThrow();
    }
  });

  it('persists and reads manifests atomically without leaving temp files behind', () => {
    const { dir, filePath } = createTempManifestPath();
    tempDirs.push(dir);
    const manifest = createBaseManifest();

    writeManifestAtomically(filePath, manifest);
    expect(fs.readdirSync(dir)).toEqual(['manifest.json']);
    expect(readManifest(filePath)).toEqual(manifest);
  });

  it('recovers unrecorded committed bookings, hot event by code, and already-cancelled bookings then cleans up', async () => {
    const { dir, filePath } = createTempManifestPath();
    tempDirs.push(dir);

    const manifest = createBaseManifest({
      hotEventId: null,
      authorizedEventIds: ['up-evt-1'],
      operations: [
        {
          opId: 'op-pending',
          type: 'CREATE',
          userId: 'u1',
          eventId: 'up-evt-1',
          quantity: 1,
          status: 'PENDING',
          startedAt: '2026-12-13T00:00:01.000Z',
        },
      ],
    });
    writeManifestAtomically(filePath, manifest);

    const db = createMockDb({
      findBookingsByUserIds: vi.fn().mockResolvedValue([
        { id: 'b-unrecorded', userId: 'u1', eventId: 'up-evt-1', status: 'CONFIRMED' },
        { id: 'b-already-canc', userId: 'u1', eventId: 'hot-evt-1', status: 'CONFIRMED' },
      ]),
      findBookingsByEventId: vi
        .fn()
        .mockResolvedValueOnce([
          { id: 'b-already-canc', userId: 'u1', eventId: 'hot-evt-1', status: 'CONFIRMED' },
        ])
        .mockResolvedValueOnce([]),
      findBookingStatus: vi.fn().mockResolvedValue('CANCELLED'),
      deleteScopedBookings: vi.fn().mockResolvedValue(2),
    });

    const cancelViaApi = vi
      .fn()
      .mockResolvedValueOnce({ status: 200 })
      .mockResolvedValueOnce({ status: 409, code: 'BOOKING_ALREADY_CANCELLED' });

    const result = await recoverAndCleanupRun({
      manifest,
      manifestPath: filePath,
      db,
      cancelViaApi,
      sleep: () => Promise.resolve(),
    });

    expect(result).toEqual({
      cancelledCount: 1,
      deletedBookings: 2,
      deletedHotEvent: 1,
      deletedUsers: 1,
    });
    expect(db.findEventByCode).toHaveBeenCalledWith('PERF-HOT-RUN1');
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it('preserves manifest and aborts if a hot-event booking belongs to a non-run user', async () => {
    const { dir, filePath } = createTempManifestPath();
    tempDirs.push(dir);
    const manifest = createBaseManifest();
    writeManifestAtomically(filePath, manifest);

    const db = createMockDb({
      findBookingsByEventId: vi
        .fn()
        .mockResolvedValue([
          { id: 'foreign-b', userId: 'baseline-user', eventId: 'hot-evt-1', status: 'CONFIRMED' },
        ]),
    });

    await expect(
      recoverAndCleanupRun({
        manifest,
        manifestPath: filePath,
        db,
        cancelViaApi: vi.fn(),
        sleep: () => Promise.resolve(),
      }),
    ).rejects.toThrow(/non-run booking/);

    expect(db.deleteScopedBookings).not.toHaveBeenCalled();
    expect(db.deleteEventById).not.toHaveBeenCalled();
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it('preserves manifest and aborts if run-user booking references an unauthorized event', async () => {
    const { dir, filePath } = createTempManifestPath();
    tempDirs.push(dir);
    const manifest = createBaseManifest();
    writeManifestAtomically(filePath, manifest);

    const db = createMockDb({
      findBookingsByUserIds: vi
        .fn()
        .mockResolvedValue([
          { id: 'b-unauth', userId: 'u1', eventId: 'unauthorized-evt', status: 'CONFIRMED' },
        ]),
    });

    await expect(
      recoverAndCleanupRun({
        manifest,
        manifestPath: filePath,
        db,
        cancelViaApi: vi.fn(),
        sleep: () => Promise.resolve(),
      }),
    ).rejects.toThrow(/unauthorized event/);

    expect(db.deleteScopedBookings).not.toHaveBeenCalled();
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it('preserves manifest when hot-event capacity is not restored or partial cleanup fails', async () => {
    const { dir, filePath } = createTempManifestPath();
    tempDirs.push(dir);
    const manifest = createBaseManifest();
    writeManifestAtomically(filePath, manifest);

    const dbUnrestored = createMockDb({
      findEventsByIds: vi
        .fn()
        .mockResolvedValue([{ id: 'hot-evt-1', availableSeats: 49, totalCapacity: 50 }]),
    });

    await expect(
      recoverAndCleanupRun({
        manifest,
        manifestPath: filePath,
        db: dbUnrestored,
        cancelViaApi: vi.fn(),
        sleep: () => Promise.resolve(),
      }),
    ).rejects.toThrow(/capacity not fully restored/);
    expect(fs.existsSync(filePath)).toBe(true);

    const dbPartialFail = createMockDb({
      deleteEventById: vi.fn().mockRejectedValue(new Error('FK constraint error')),
    });
    await expect(
      recoverAndCleanupRun({
        manifest,
        manifestPath: filePath,
        db: dbPartialFail,
        cancelViaApi: vi.fn(),
        sleep: () => Promise.resolve(),
      }),
    ).rejects.toThrow(/FK constraint error/);
    expect(fs.existsSync(filePath)).toBe(true);
  });

  it('fails stability verification and preserves manifest when state keeps changing, and drains active requests with deadline', async () => {
    let tick = 0;
    await expect(
      waitForStableState(
        async () => {
          tick++;
          return {
            bookings: [
              { id: `b-${String(tick)}`, userId: 'u1', eventId: 'up-evt-1', status: 'CONFIRMED' },
            ],
            eventInventory: [],
          };
        },
        { maxAttempts: 3, intervalMs: 1, sleep: () => Promise.resolve() },
      ),
    ).rejects.toThrow(/did not stabilize/);

    const neverResolves = new Promise<void>(() => {});
    const timedOut = await drainActiveRequests([neverResolves], 5);
    expect(timedOut.settled).toBe(false);

    const resolved = await drainActiveRequests([Promise.resolve('ok')], 50);
    expect(resolved.settled).toBe(true);
  });

  it('enforces the 25s settling deadline in waitForStableState and validates run-user identity and post-contention hot-event invariants', async () => {
    expect(DEFAULT_SETTLING_DEADLINE_MS).toBeGreaterThanOrEqual(25_000);

    let fakeNow = 1_000;
    let calls = 0;
    await expect(
      waitForStableState(
        async () => {
          calls++;
          return {
            bookings: [
              { id: `b-${String(calls)}`, userId: 'u1', eventId: 'e1', status: 'CONFIRMED' },
            ],
            eventInventory: [],
          };
        },
        {
          deadlineMs: 25_000,
          intervalMs: 5_000,
          now: () => fakeNow,
          sleep: (ms) => {
            fakeNow += ms;
            return Promise.resolve();
          },
        },
      ),
    ).rejects.toThrow(/within 25000ms/);
    expect(calls).toBeGreaterThanOrEqual(6);

    expect(() =>
      verifyRunUsersIdentity(
        [{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test' }],
        [{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test', role: 'USER' }],
      ),
    ).not.toThrow();

    expect(() =>
      verifyRunUsersIdentity(
        [{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test' }],
        [{ id: 'u1', email: 'wrong@perf.test', role: 'USER' }],
      ),
    ).toThrow(/Unexpected run-user identity/);

    expect(() =>
      verifyRunUsersIdentity(
        [{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test' }],
        [{ id: 'u1', email: 'perf-bench-RUN1-1@perf.test', role: 'ADMIN' }],
      ),
    ).toThrow(/Unexpected run-user identity/);

    expect(
      verifyHotEventPostContention({ id: 'hot-1', availableSeats: 0, totalCapacity: 50 }, 50),
    ).toEqual({
      availableSeats: 0,
      totalCapacity: 50,
      confirmedCount: 50,
      passed: true,
      failures: [],
    });

    const failedHot = verifyHotEventPostContention(
      { id: 'hot-1', availableSeats: 1, totalCapacity: 50 },
      50,
    );
    expect(failedHot.passed).toBe(false);
    expect(failedHot.failures[0]).toContain('!== totalCapacity');
  });
});
