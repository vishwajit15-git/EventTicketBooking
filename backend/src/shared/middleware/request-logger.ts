import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface RequestLogEntry {
  level: 'info' | 'warn' | 'error';
  requestId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
}

export interface RequestLoggerOptions {
  log?: (serializedEntry: string) => void;
  generateId?: () => string;
}

function getLogLevel(statusCode: number): RequestLogEntry['level'] {
  if (statusCode >= 500) {
    return 'error';
  }
  if (statusCode >= 400) {
    return 'warn';
  }
  return 'info';
}

/**
 * Generates a server-controlled UUID request ID, sets X-Request-Id, and logs
 * one structured JSON summary per completed request without query strings,
 * bodies, or authorization headers.
 */
export function createRequestLogger(options: RequestLoggerOptions = {}): RequestHandler {
  const log = options.log ?? console.log;
  const generateId = options.generateId ?? randomUUID;

  return (req: Request, res: Response, next: NextFunction): void => {
    const requestId = generateId();
    const requestPath = req.path;
    const startNs = process.hrtime.bigint();
    let logged = false;

    (req as Request & { requestId?: string }).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const emitLog = (): void => {
      if (logged) {
        return;
      }
      logged = true;

      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const entry: RequestLogEntry = {
        level: getLogLevel(res.statusCode),
        requestId,
        method: req.method,
        path: requestPath,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      };

      log(JSON.stringify(entry));
    };

    res.on('finish', emitLog);
    res.on('close', emitLog);
    next();
  };
}
