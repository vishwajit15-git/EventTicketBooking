import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../src/generated/prisma/client.js';
import {
  ensureDatabaseReadyOrExit,
  STARTUP_DB_RETRY_DEFAULTS,
  waitForDatabaseReady,
} from '../src/shared/db/startup-db-check.js';

function createFakeClock(initialMs = 0) {
  let currentMs = initialMs;
  return {
    now: () => currentMs,
    advance: (ms: number) => {
      currentMs += ms;
    },
  };
}

describe('Startup database readiness retry', () => {
  it('succeeds on first attempt without retries or logs', async () => {
    const clock = createFakeClock(1_000);
    const probe = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
    });

    expect(result).toEqual({
      ok: true,
      attempts: 1,
      elapsedMs: 0,
    });
    expect(probe).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(logWarn).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it('retries once after a transient connection timeout and succeeds', async () => {
    const clock = createFakeClock(0);
    const timeoutErr = new Error('Connection terminated due to connection timeout');
    const probe = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(async () => {
        clock.advance(5_000);
        throw timeoutErr;
      })
      .mockImplementationOnce(async () => {
        clock.advance(120);
      });
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
    });

    expect(result).toEqual({
      ok: true,
      attempts: 2,
      elapsedMs: 6_120,
    });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(logWarn).toHaveBeenCalledTimes(1);
    expect(logWarn.mock.calls[0]?.[0]).toContain('PG_CONNECTION_TIMEOUT');
    expect(logError).not.toHaveBeenCalled();
  });

  it('recovers after multiple transient failures using exponential backoff', async () => {
    const clock = createFakeClock(0);
    const prismaP1001 = new Prisma.PrismaClientInitializationError(
      'Can reach database error',
      '7.10.1',
      'P1001',
    );
    const socketErr = Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' });
    const timeoutErr = new Error('timeout exceeded when trying to connect');

    const probe = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(prismaP1001)
      .mockRejectedValueOnce(socketErr)
      .mockResolvedValueOnce(undefined);
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
    });

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(4);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1_000, 2_000, 4_000]);
    expect(logWarn).toHaveBeenCalledTimes(3);
    expect(logError).not.toHaveBeenCalled();
  });

  it('clamps retry sleep to the remaining startup deadline and does not start a new probe when deadline is reached', async () => {
    const clock = createFakeClock(0);
    const timeoutErr = new Error('Connection terminated due to connection timeout');
    const probe = vi.fn<() => Promise<void>>().mockImplementation(async () => {
      clock.advance(9_000);
      throw timeoutErr;
    });
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
      maxDeadlineMs: 10_000,
      backoffScheduleMs: [2_000],
    });

    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      ok: false,
      attempts: 1,
      elapsedMs: 10_000,
      reason: 'PG_CONNECTION_TIMEOUT',
    });
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('stops without starting a new probe when un-clamped backoff reaches the exact 30-second deadline', async () => {
    const clock = createFakeClock(0);
    const timeoutErr = new Error('Connection terminated due to connection timeout');
    const probe = vi.fn<() => Promise<void>>().mockImplementation(async () => {
      clock.advance(5_000);
      throw timeoutErr;
    });
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
      maxDeadlineMs: STARTUP_DB_RETRY_DEFAULTS.maxDeadlineMs,
    });

    expect(STARTUP_DB_RETRY_DEFAULTS.maxDeadlineMs).toBe(30_000);
    expect(result.ok).toBe(false);
    expect(result.elapsedMs).toBeLessThanOrEqual(30_000);
    expect(result.reason).toBe('PG_CONNECTION_TIMEOUT');
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('does not retry when a probe finishes beyond the 30-second deadline', async () => {
    const clock = createFakeClock(0);
    const timeoutErr = new Error('Connection terminated due to connection timeout');
    const probe = vi.fn<() => Promise<void>>().mockImplementation(async () => {
      clock.advance(31_000);
      throw timeoutErr;
    });
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
    });

    expect(result).toEqual({
      ok: false,
      attempts: 1,
      elapsedMs: 31_000,
      reason: 'PG_CONNECTION_TIMEOUT',
    });
    expect(sleep).not.toHaveBeenCalled();
    expect(logWarn).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('caps backoff sequence at 1s, 2s, 4s, 8s', async () => {
    const clock = createFakeClock(0);
    const timeoutErr = new Error('Connection terminated due to connection timeout');
    const probe = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr)
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce(undefined);
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn: vi.fn<(message: string) => void>(),
      logError: vi.fn<(message: string) => void>(),
      maxDeadlineMs: 60_000,
    });

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(7);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1_000, 2_000, 4_000, 8_000, 8_000, 8_000]);
  });

  it('classifies nested Prisma driver-adapter ETIMEDOUT as transient and 28P01 as permanent', async () => {
    const clock = createFakeClock(0);
    const nestedTimedOut = new Prisma.PrismaClientKnownRequestError('Driver adapter failure', {
      code: 'P2010',
      clientVersion: '7.10.1',
      meta: {
        driverAdapterError: {
          cause: {
            code: 'ETIMEDOUT',
          },
        },
      },
    });
    const sleepTransient = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();

    const transientResult = await waitForDatabaseReady({
      probe: vi
        .fn<() => Promise<void>>()
        .mockRejectedValueOnce(nestedTimedOut)
        .mockResolvedValueOnce(undefined),
      now: clock.now,
      sleep: sleepTransient,
      logWarn,
      logError: vi.fn<(message: string) => void>(),
    });

    expect(transientResult.ok).toBe(true);
    expect(transientResult.attempts).toBe(2);
    expect(sleepTransient).toHaveBeenCalledWith(1_000);
    expect(logWarn.mock.calls[0]?.[0]).toContain('ETIMEDOUT');

    const nestedAuthErr = new Prisma.PrismaClientKnownRequestError('Driver adapter failure', {
      code: 'P2010',
      clientVersion: '7.10.1',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '28P01',
          },
        },
      },
    });
    const sleepPermanent = vi.fn<(ms: number) => Promise<void>>();
    const logError = vi.fn<(message: string) => void>();

    const permanentResult = await waitForDatabaseReady({
      probe: vi.fn<() => Promise<void>>().mockRejectedValue(nestedAuthErr),
      now: clock.now,
      sleep: sleepPermanent,
      logWarn: vi.fn<(message: string) => void>(),
      logError,
    });

    expect(permanentResult.ok).toBe(false);
    expect(permanentResult.attempts).toBe(1);
    expect(permanentResult.reason).toContain('28P01');
    expect(sleepPermanent).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('fails immediately without retry on permanent authentication/configuration and unknown errors', async () => {
    const permanentCases: Array<{ err: unknown; expectedReason: string }> = [
      {
        err: Object.assign(new Error('password authentication failed'), { code: '28P01' }),
        expectedReason: 'PG_28P01',
      },
      {
        err: Object.assign(new Error('database does not exist'), { code: '3D000' }),
        expectedReason: 'PG_3D000',
      },
      {
        err: new Prisma.PrismaClientInitializationError('Authentication failed', '7.10.1', 'P1000'),
        expectedReason: 'PRISMA_INIT_P1000',
      },
      {
        err: new TypeError('Unexpected configuration bug'),
        expectedReason: 'UNKNOWN_ERROR',
      },
    ];

    for (const testCase of permanentCases) {
      const clock = createFakeClock(0);
      const probe = vi.fn<() => Promise<void>>().mockRejectedValue(testCase.err);
      const sleep = vi.fn<(ms: number) => Promise<void>>();
      const logWarn = vi.fn<(message: string) => void>();
      const logError = vi.fn<(message: string) => void>();

      const result = await waitForDatabaseReady({
        probe,
        now: clock.now,
        sleep,
        logWarn,
        logError,
      });

      expect(result).toEqual({
        ok: false,
        attempts: 1,
        elapsedMs: 0,
        reason: testCase.expectedReason,
      });
      expect(probe).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
      expect(logWarn).not.toHaveBeenCalled();
      expect(logError).toHaveBeenCalledTimes(1);
    }
  });

  it('logs only sanitized metadata and never exposes database URLs, passwords, hostnames, raw messages, or stack traces for Prisma or unknown errors', async () => {
    const clock = createFakeClock(0);
    const sensitiveMessage =
      'connect failed for postgresql://neondb_owner:SuperSecretPass99@ep-cool-123.ap-southeast-1.aws.neon.tech:5432/neondb?sslmode=require password=SuperSecretPass99';
    const sensitivePrismaErr = new Prisma.PrismaClientKnownRequestError(sensitiveMessage, {
      code: 'P1001',
      clientVersion: '7.10.1',
      meta: {
        driverAdapterError: {
          cause: {
            connectionString:
              'postgresql://neondb_owner:SuperSecretPass99@ep-cool-123.ap-southeast-1.aws.neon.tech:5432/neondb',
          },
        },
      },
    });
    sensitivePrismaErr.stack = `Error: ${sensitiveMessage}\n    at Pool.connect (secret-internal-frame.ts:42:10)`;

    const sensitiveUnknownErr = new Error(sensitiveMessage);
    sensitiveUnknownErr.stack = `Error: ${sensitiveMessage}\n    at unknownStep (secret-unknown-frame.ts:99:1)`;

    const probe = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(sensitivePrismaErr)
      .mockRejectedValueOnce(sensitiveUnknownErr);
    const sleep = vi.fn<(ms: number) => Promise<void>>(async (ms) => {
      clock.advance(ms);
    });
    const logWarn = vi.fn<(message: string) => void>();
    const logError = vi.fn<(message: string) => void>();

    const result = await waitForDatabaseReady({
      probe,
      now: clock.now,
      sleep,
      logWarn,
      logError,
      maxDeadlineMs: 5_000,
    });

    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(2);
    expect(logWarn).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledTimes(1);

    const allLogs = [...logWarn.mock.calls.flat(), ...logError.mock.calls.flat()].join('\n');
    expect(allLogs).toContain('PRISMA_P1001');
    expect(allLogs).toContain('UNKNOWN_ERROR');
    expect(allLogs).not.toContain('postgresql://');
    expect(allLogs).not.toContain('SuperSecretPass99');
    expect(allLogs).not.toContain('ep-cool-123.ap-southeast-1.aws.neon.tech');
    expect(allLogs).not.toContain('password=');
    expect(allLogs).not.toContain('connect failed for');
    expect(allLogs).not.toContain('secret-internal-frame.ts');
    expect(allLogs).not.toContain('secret-unknown-frame.ts');
  });

  it('disconnects Prisma cleanly before exiting with code 1 and never calls listen on startup failure', async () => {
    const callOrder: string[] = [];
    const disconnect = vi.fn<() => Promise<void>>(async () => {
      callOrder.push('disconnect');
    });
    const exit = vi.fn<(code: number) => void>((code) => {
      callOrder.push(`exit:${String(code)}`);
    });
    const onReady = vi.fn<() => void>(() => {
      callOrder.push('listen');
    });
    const waitForDb = vi.fn().mockResolvedValue({
      ok: false,
      attempts: 4,
      elapsedMs: 30_000,
      reason: 'PG_CONNECTION_TIMEOUT',
    });

    const ok = await ensureDatabaseReadyOrExit({
      waitForDb,
      disconnect,
      exit,
      onReady,
    });

    expect(ok).toBe(false);
    expect(callOrder).toEqual(['disconnect', 'exit:1']);
    expect(onReady).not.toHaveBeenCalled();
  });

  it('still exits with code 1 even if disconnect rejects during failed startup cleanup', async () => {
    const callOrder: string[] = [];
    const disconnect = vi.fn<() => Promise<void>>(async () => {
      callOrder.push('disconnect');
      throw new Error('disconnect failed');
    });
    const exit = vi.fn<(code: number) => void>((code) => {
      callOrder.push(`exit:${String(code)}`);
    });
    const waitForDb = vi.fn().mockResolvedValue({
      ok: false,
      attempts: 1,
      elapsedMs: 0,
      reason: 'PG_28P01',
    });

    const ok = await ensureDatabaseReadyOrExit({
      waitForDb,
      disconnect,
      exit,
    });

    expect(ok).toBe(false);
    expect(callOrder).toEqual(['disconnect', 'exit:1']);
  });
});
