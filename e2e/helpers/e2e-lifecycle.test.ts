import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGlobalSetup } from '../global-setup.js';
import { runGlobalTeardown } from '../global-teardown.js';
import { cleanupRunRecords, validateE2eDatabaseUrl, type E2ePrismaLike } from './e2e-db.js';
import {
  acquireRunLock,
  createRunState,
  readRunState,
  releaseRunLock,
  removeRunState,
  writeRunState,
} from './run-context.js';

describe('e2e-db & run-context lifecycle helpers', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-lifecycle-test-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('validateE2eDatabaseUrl', () => {
    it('accepts postgresql URLs targeting event_booking_e2e', () => {
      const url = 'postgresql://postgres:secret@127.0.0.1:5432/event_booking_e2e?schema=public';
      expect(validateE2eDatabaseUrl(url)).toBe(url);
    });

    it('rejects dev, test, missing, invalid, and non-postgres URLs', () => {
      expect(() => validateE2eDatabaseUrl(undefined)).toThrow(/E2E_DATABASE_URL/);
      expect(() => validateE2eDatabaseUrl('not-a-url')).toThrow(/not a valid URL/);
      expect(() =>
        validateE2eDatabaseUrl('mysql://user:pass@127.0.0.1:3306/event_booking_e2e'),
      ).toThrow(/postgresql/);
      expect(() =>
        validateE2eDatabaseUrl('postgresql://postgres:pass@127.0.0.1:5432/event_booking_dev'),
      ).toThrow(/event_booking_dev/);
      expect(() =>
        validateE2eDatabaseUrl('postgresql://postgres:pass@127.0.0.1:5432/event_booking_test'),
      ).toThrow(/event_booking_test/);
      expect(() => validateE2eDatabaseUrl('postgresql:///event_booking_e2e')).toThrow(
        /127\.0\.0\.1/,
      );
      expect(() =>
        validateE2eDatabaseUrl('postgresql://postgres:pass@localhost:5432/event_booking_e2e'),
      ).toThrow(/127\.0\.0\.1/);
      expect(() =>
        validateE2eDatabaseUrl('postgresql://postgres:pass@127.0.0.1:5433/event_booking_e2e'),
      ).toThrow(/5432/);
      expect(() =>
        validateE2eDatabaseUrl('postgresql://postgres:pass@127.0.0.1/event_booking_e2e'),
      ).toThrow(/5432/);
      expect(() => validateE2eDatabaseUrl('postgresql://127.0.0.1:5432/event_booking_e2e')).toThrow(
        /credentials/,
      );
      expect(() =>
        validateE2eDatabaseUrl('postgresql://postgres@127.0.0.1:5432/event_booking_e2e'),
      ).toThrow(/credentials/);
    });
  });

  describe('run-context uniqueness and exclusive lock', () => {
    it('creates distinct run-scoped prefixes, credentials, and baseline event codes', () => {
      const runA = createRunState('run-a1');
      const runB = createRunState('run-b2');

      expect(runA.emailPrefix).toBe('e2e-run-a1-');
      expect(runA.codePrefix).toBe('E2E-RUN-A1-');
      expect(runA.memberEmail).toBe('e2e-run-a1-member@eventbooking.test');
      expect(runA.baselineEvents.upcomingEventCode).toBe('E2E-RUN-A1-UPCOMING');
      expect(runA.memberPassword).not.toBe(runB.memberPassword);
      expect(runA.emailPrefix).not.toBe(runB.emailPrefix);
      expect(runA.codePrefix).not.toBe(runB.codePrefix);
    });

    it('acquires an exclusive lock and rejects simultaneous runs until released', () => {
      const dir = makeTempDir();
      const lockPath = path.join(dir, '.run.lock');
      const statePath = path.join(dir, '.run-state.json');

      acquireRunLock('run-1', lockPath);
      expect(() => acquireRunLock('run-2', lockPath)).toThrow(/Another E2E run is active/);

      const state = createRunState('run-1');
      writeRunState(state, statePath);
      expect(readRunState(statePath)).toEqual(state);

      removeRunState(statePath);
      expect(() => releaseRunLock(lockPath, 'wrong-run-id')).toThrow(/ownership/i);
      expect(fs.existsSync(lockPath)).toBe(true);

      releaseRunLock(lockPath, 'run-1');
      expect(fs.existsSync(statePath)).toBe(false);
      expect(fs.existsSync(lockPath)).toBe(false);
    });

    it('rejects malformed or invalid run-state files', () => {
      const dir = makeTempDir();
      const statePath = path.join(dir, '.run-state.json');

      fs.writeFileSync(statePath, '{not-json', 'utf8');
      expect(() => readRunState(statePath)).toThrow();

      fs.writeFileSync(
        statePath,
        JSON.stringify({ runId: 'x', emailPrefix: '', codePrefix: '' }),
        'utf8',
      );
      expect(() => readRunState(statePath)).toThrow(/Invalid E2E run-state/);

      const mismatched = createRunState('run-expected');
      mismatched.emailPrefix = 'e2e-other-';
      writeRunState(mismatched, statePath);
      expect(() => readRunState(statePath)).toThrow(/Invalid E2E run-state/);
    });
  });

  describe('cleanupRunRecords', () => {
    it('deletes bookings, then events, then USER accounts scoped strictly to the run', async () => {
      const callOrder: string[] = [];
      const mockPrisma: E2ePrismaLike = {
        booking: {
          deleteMany: vi.fn(async () => {
            callOrder.push('booking');
            return { count: 2 };
          }),
        },
        event: {
          deleteMany: vi.fn(async () => {
            callOrder.push('event');
            return { count: 3 };
          }),
        },
        user: {
          deleteMany: vi.fn(async () => {
            callOrder.push('user');
            return { count: 1 };
          }),
        },
      };

      const result = await cleanupRunRecords(mockPrisma, {
        runId: 'run123',
        emailPrefix: 'e2e-run123-',
        codePrefix: 'E2E-RUN123-',
      });

      expect(callOrder).toEqual(['booking', 'event', 'user']);
      expect(result).toEqual({ bookingsDeleted: 2, eventsDeleted: 3, usersDeleted: 1 });
      expect(mockPrisma.booking.deleteMany).toHaveBeenCalledWith({
        where: {
          OR: [
            { user: { email: { startsWith: 'e2e-run123-' } } },
            { event: { eventCode: { startsWith: 'E2E-RUN123-' } } },
          ],
        },
      });
      expect(mockPrisma.event.deleteMany).toHaveBeenCalledWith({
        where: { eventCode: { startsWith: 'E2E-RUN123-' } },
      });
      expect(mockPrisma.user.deleteMany).toHaveBeenCalledWith({
        where: { email: { startsWith: 'e2e-run123-' }, role: 'USER' },
      });
    });

    it('refuses unsafe or empty prefixes to prevent unrestricted deletes', async () => {
      const mockPrisma: E2ePrismaLike = {
        booking: { deleteMany: vi.fn() },
        event: { deleteMany: vi.fn() },
        user: { deleteMany: vi.fn() },
      };

      await expect(
        cleanupRunRecords(mockPrisma, {
          runId: 'run123',
          emailPrefix: '',
          codePrefix: 'E2E-RUN123-',
        }),
      ).rejects.toThrow(/inconsistent emailPrefix/);
      await expect(
        cleanupRunRecords(mockPrisma, {
          runId: 'run123',
          emailPrefix: 'e2e-run123-',
          codePrefix: 'E2E-OTHER-',
        }),
      ).rejects.toThrow(/inconsistent codePrefix/);
      await expect(
        cleanupRunRecords(mockPrisma, {
          runId: '   ',
          emailPrefix: 'e2e-run123-',
          codePrefix: 'E2E-RUN123-',
        }),
      ).rejects.toThrow(/valid runId/);

      expect(mockPrisma.booking.deleteMany).not.toHaveBeenCalled();
      expect(mockPrisma.event.deleteMany).not.toHaveBeenCalled();
      expect(mockPrisma.user.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('globalSetup and globalTeardown recovery', () => {
    it('cleans up partial records, disconnects, and rethrows original error when a later event fails', async () => {
      const dir = makeTempDir();
      const lockPath = path.join(dir, '.run.lock');
      const statePath = path.join(dir, '.run-state.json');

      const mockPrisma = {
        user: {
          create: vi.fn().mockResolvedValue({ id: 'u1' }),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        event: {
          create: vi
            .fn()
            .mockResolvedValueOnce({ id: 'e1' })
            .mockRejectedValueOnce(new Error('Second event insert failed')),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        booking: {
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        $disconnect: vi.fn().mockResolvedValue(undefined),
      };

      await expect(
        runGlobalSetup({
          loadConfig: () => ({
            envFilePath: 'backend/.env.e2e',
            databaseUrl: 'postgresql://postgres:pass@127.0.0.1:5432/event_booking_e2e',
            adminEmail: 'admin@example.com',
            adminPassword: 'AdminPassword123!',
            jwtSecret: 'jwt-secret-at-least-32-characters-long',
          }),
          getRunId: () => 'setup-fail-1',
          createPrisma: () => mockPrisma as never,
          seedAdminFn: vi.fn().mockResolvedValue({ created: true, user: {} }),
          lockPath,
          statePath,
        }),
      ).rejects.toThrow('Second event insert failed');

      expect(mockPrisma.booking.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.event.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.user.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.$disconnect).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(statePath)).toBe(false);
      expect(fs.existsSync(lockPath)).toBe(false);
    });

    it('preserves run-state and lock and rethrows original setup error if rollback cleanup fails', async () => {
      const dir = makeTempDir();
      const lockPath = path.join(dir, '.run.lock');
      const statePath = path.join(dir, '.run-state.json');

      const mockPrisma = {
        user: {
          create: vi.fn().mockRejectedValue(new Error('User creation failed')),
          deleteMany: vi.fn(),
        },
        event: {
          create: vi.fn(),
          deleteMany: vi.fn(),
        },
        booking: {
          deleteMany: vi.fn().mockRejectedValue(new Error('Cleanup DB connection lost')),
        },
        $disconnect: vi.fn().mockResolvedValue(undefined),
      };

      await expect(
        runGlobalSetup({
          loadConfig: () => ({
            envFilePath: 'backend/.env.e2e',
            databaseUrl: 'postgresql://postgres:pass@127.0.0.1:5432/event_booking_e2e',
            adminEmail: 'admin@example.com',
            adminPassword: 'AdminPassword123!',
            jwtSecret: 'jwt-secret-at-least-32-characters-long',
          }),
          getRunId: () => 'setup-fail-2',
          createPrisma: () => mockPrisma as never,
          seedAdminFn: vi.fn().mockResolvedValue({ created: true, user: {} }),
          lockPath,
          statePath,
        }),
      ).rejects.toThrow('User creation failed');

      expect(mockPrisma.$disconnect).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(statePath)).toBe(true);
      expect(fs.existsSync(lockPath)).toBe(true);
    });

    it('preserves run-state and lock on globalTeardown cleanup failure and removes them on success', async () => {
      const dir = makeTempDir();
      const lockPath = path.join(dir, '.run.lock');
      const statePath = path.join(dir, '.run-state.json');
      const state = createRunState('teardown-1');
      acquireRunLock(state.runId, lockPath);
      writeRunState(state, statePath);

      const failingPrisma = {
        booking: { deleteMany: vi.fn().mockRejectedValue(new Error('Teardown delete failed')) },
        event: { deleteMany: vi.fn() },
        user: { deleteMany: vi.fn() },
        $disconnect: vi.fn().mockResolvedValue(undefined),
      };

      await expect(
        runGlobalTeardown({
          createPrisma: () => failingPrisma as never,
          lockPath,
          statePath,
        }),
      ).rejects.toThrow('Teardown delete failed');

      expect(failingPrisma.$disconnect).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(statePath)).toBe(true);
      expect(fs.existsSync(lockPath)).toBe(true);

      const succeedingPrisma = {
        booking: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        event: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
        user: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        $disconnect: vi.fn().mockResolvedValue(undefined),
      };

      await runGlobalTeardown({
        createPrisma: () => succeedingPrisma as never,
        lockPath,
        statePath,
      });

      expect(succeedingPrisma.$disconnect).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(statePath)).toBe(false);
      expect(fs.existsSync(lockPath)).toBe(false);
    });
  });
});
