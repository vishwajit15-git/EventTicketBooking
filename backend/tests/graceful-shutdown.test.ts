import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGracefulShutdown,
  type ShutdownServerLike,
} from '../src/shared/http/graceful-shutdown.js';

describe('Graceful shutdown handler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes idle connections, disconnects DB after server.close completes, and exits once on repeated signals', async () => {
    let closeCallback: ((err?: Error) => void) | undefined;
    const server: ShutdownServerLike = {
      close: vi.fn((cb: (err?: Error) => void) => {
        closeCallback = cb;
      }),
      closeIdleConnections: vi.fn(),
      closeAllConnections: vi.fn(),
    };
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();

    const shutdown = createGracefulShutdown({
      server,
      disconnect,
      exit,
      timeoutMs: 10_000,
    });

    const first = shutdown('SIGINT');
    const second = shutdown('SIGTERM');

    expect(first).toBe(second);
    expect(server.close).toHaveBeenCalledTimes(1);
    expect(server.closeIdleConnections).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    closeCallback?.();
    await first;

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(server.closeAllConnections).not.toHaveBeenCalled();
  });

  it('forces connection closure, disconnects DB, and exits with code 1 when shutdown times out', async () => {
    vi.useFakeTimers();

    const server: ShutdownServerLike = {
      close: vi.fn(),
      closeIdleConnections: vi.fn(),
      closeAllConnections: vi.fn(),
    };
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();
    const logError = vi.fn();

    const shutdown = createGracefulShutdown({
      server,
      disconnect,
      exit,
      timeoutMs: 10_000,
      logError,
    });

    const promise = shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(10_000);
    await promise;

    expect(server.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it('catches disconnect failures without unhandled rejection and exits with code 1', async () => {
    const server: ShutdownServerLike = {
      close: vi.fn((cb: (err?: Error) => void) => {
        cb();
      }),
    };
    const disconnect = vi.fn().mockRejectedValue(new Error('Pool already closed'));
    const exit = vi.fn();
    const logError = vi.fn();

    const shutdown = createGracefulShutdown({
      server,
      disconnect,
      exit,
      logError,
    });

    await shutdown('SIGINT');

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('bounds a hanging disconnect with disconnectTimeoutMs and exits with code 1', async () => {
    vi.useFakeTimers();

    const server: ShutdownServerLike = {
      close: vi.fn((cb: (err?: Error) => void) => {
        cb();
      }),
    };
    const disconnect = vi.fn(() => new Promise<void>(() => {}));
    const exit = vi.fn();
    const logError = vi.fn();

    const shutdown = createGracefulShutdown({
      server,
      disconnect,
      exit,
      timeoutMs: 10_000,
      disconnectTimeoutMs: 2_000,
      logError,
    });

    const promise = shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(2_000);
    await promise;

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('keeps shutdown and disconnect deadline timers referenced so the event loop stays alive', async () => {
    vi.useFakeTimers();
    const unrefSpies: Array<ReturnType<typeof vi.spyOn>> = [];
    const originalSetTimeout = globalThis.setTimeout;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: (...args: unknown[]) => void,
      ms?: number,
    ) => {
      const handle = originalSetTimeout(fn, ms);
      unrefSpies.push(vi.spyOn(handle, 'unref'));
      return handle;
    }) as typeof setTimeout);

    try {
      const server: ShutdownServerLike = {
        close: vi.fn((cb: (err?: Error) => void) => {
          cb();
        }),
      };
      const disconnect = vi.fn(() => new Promise<void>(() => {}));
      const exit = vi.fn();
      const logError = vi.fn();

      const shutdown = createGracefulShutdown({
        server,
        disconnect,
        exit,
        timeoutMs: 10_000,
        disconnectTimeoutMs: 2_000,
        logError,
      });

      const promise = shutdown('SIGINT');
      await vi.advanceTimersByTimeAsync(2_000);
      await promise;

      expect(unrefSpies.length).toBeGreaterThanOrEqual(2);
      for (const spy of unrefSpies) {
        expect(spy).not.toHaveBeenCalled();
      }
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it('does not duplicate disconnect or exit when forced timeout races with server.close callback', async () => {
    vi.useFakeTimers();

    let closeCallback: ((err?: Error) => void) | undefined;
    let resolveDisconnect: (() => void) | undefined;

    const server: ShutdownServerLike = {
      close: vi.fn((cb: (err?: Error) => void) => {
        closeCallback = cb;
      }),
      closeAllConnections: vi.fn(() => {
        closeCallback?.();
      }),
    };
    const disconnect = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDisconnect = resolve;
        }),
    );
    const exit = vi.fn();
    const logError = vi.fn();

    const shutdown = createGracefulShutdown({
      server,
      disconnect,
      exit,
      timeoutMs: 10_000,
      disconnectTimeoutMs: 2_000,
      logError,
    });

    const promise = shutdown('SIGINT');
    await vi.advanceTimersByTimeAsync(10_000);

    expect(server.closeAllConnections).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalledTimes(1);

    resolveDisconnect?.();
    await promise;

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
