export interface ShutdownServerLike {
  close: (callback: (err?: Error) => void) => void;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
}

export interface GracefulShutdownDeps {
  server: ShutdownServerLike;
  disconnect: () => Promise<void>;
  exit: (code: number) => void;
  timeoutMs?: number;
  disconnectTimeoutMs?: number;
  logError?: (message: string, err?: unknown) => void;
}

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;
export const DEFAULT_DISCONNECT_TIMEOUT_MS = 2_000;

/**
 * Creates an idempotent graceful shutdown handler that stops new connections,
 * closes idle keep-alive sockets, waits up to `timeoutMs` for in-flight requests,
 * and disconnects the database within `disconnectTimeoutMs` before exiting.
 */
export function createGracefulShutdown(
  deps: GracefulShutdownDeps,
): (signal?: string) => Promise<void> {
  let shutdownPromise: Promise<void> | null = null;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;
  const disconnectTimeoutMs = deps.disconnectTimeoutMs ?? DEFAULT_DISCONNECT_TIMEOUT_MS;
  const logError = deps.logError ?? console.error;

  return (signal?: string): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    shutdownPromise = new Promise<void>((resolve) => {
      let finalized = false;

      const finalize = async (initialExitCode: number): Promise<void> => {
        if (finalized) {
          return;
        }
        finalized = true;
        clearTimeout(forceTimer);

        let exitCode = initialExitCode;
        let disconnectTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            deps.disconnect(),
            new Promise<never>((_resolveRace, rejectRace) => {
              disconnectTimer = setTimeout(() => {
                rejectRace(
                  new Error(
                    `Database disconnect timed out after ${String(disconnectTimeoutMs)}ms.`,
                  ),
                );
              }, disconnectTimeoutMs);
            }),
          ]);
        } catch (err) {
          logError('Error disconnecting database during shutdown:', err);
          exitCode = 1;
        } finally {
          if (disconnectTimer) {
            clearTimeout(disconnectTimer);
          }
        }

        deps.exit(exitCode);
        resolve();
      };

      const forceTimer = setTimeout(() => {
        logError(
          `Graceful shutdown timed out after ${String(timeoutMs)}ms${signal ? ` (${signal})` : ''}; forcing exit.`,
        );
        // Mark finalized via finalize(1) before closeAllConnections() so a synchronous
        // server.close callback cannot win the race with exitCode 0.
        void finalize(1);
        deps.server.closeAllConnections?.();
      }, timeoutMs);

      deps.server.close((err) => {
        if (err) {
          logError('Error closing HTTP server during shutdown:', err);
          void finalize(1);
          return;
        }
        void finalize(0);
      });

      deps.server.closeIdleConnections?.();
    });

    return shutdownPromise;
  };
}
