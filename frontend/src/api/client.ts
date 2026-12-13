import type { ApiErrorDetail, ApiErrorEnvelope } from '../types/api.js';

const DEFAULT_API_BASE_URL = 'http://localhost:3000/api/v1';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  return (configured && configured.trim().length > 0 ? configured : DEFAULT_API_BASE_URL).replace(
    /\/+$/,
    '',
  );
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  onUnauthorized?: () => void;
}

function isErrorEnvelope(payload: unknown): payload is ApiErrorEnvelope {
  if (typeof payload !== 'object' || payload === null || !('error' in payload)) {
    return false;
  }
  return typeof payload.error === 'object' && payload.error !== null;
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('timeoutMs must be a finite positive number.');
  }

  if (options.signal?.aborted) {
    throw options.signal.reason instanceof Error
      ? options.signal.reason
      : new DOMException('The operation was aborted.', 'AbortError');
  }

  const url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
  const headers = new Headers();

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }

  const controller = new AbortController();
  let timedOut = false as boolean;
  let callerAborted = false as boolean;
  let onCallerAbort: (() => void) | undefined;

  if (options.signal) {
    onCallerAbort = () => {
      if (!timedOut) {
        callerAborted = true;
      }
      controller.abort(options.signal?.reason);
    };
    options.signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  const timer = setTimeout(() => {
    if (!callerAborted) {
      timedOut = true;
    }
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new ApiClientError(0, 'TIMEOUT_ERROR', 'The request timed out. Please try again.');
      }
      if (callerAborted || options.signal?.aborted) {
        throw err instanceof Error
          ? err
          : new DOMException('The operation was aborted.', 'AbortError');
      }
      throw new ApiClientError(
        0,
        'NETWORK_ERROR',
        'Unable to reach the server. Please check your connection and try again.',
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    let parsedBody: unknown = null;
    try {
      parsedBody = await response.json();
    } catch (err) {
      if (timedOut) {
        throw new ApiClientError(0, 'TIMEOUT_ERROR', 'The request timed out. Please try again.');
      }
      if (callerAborted || options.signal?.aborted) {
        throw err instanceof Error
          ? err
          : new DOMException('The operation was aborted.', 'AbortError');
      }
      parsedBody = null;
    }

    if (!response.ok) {
      if (response.status === 401 && options.token && options.onUnauthorized) {
        options.onUnauthorized();
      }

      if (isErrorEnvelope(parsedBody)) {
        const { code, message, details } = parsedBody.error;
        const safeMessage =
          response.status >= 500
            ? 'An unexpected server error occurred. Please try again later.'
            : message || 'Request failed.';
        throw new ApiClientError(response.status, code || 'API_ERROR', safeMessage, details);
      }

      throw new ApiClientError(
        response.status,
        response.status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'API_ERROR',
        response.status >= 500
          ? 'An unexpected server error occurred. Please try again later.'
          : 'Request failed.',
      );
    }

    return parsedBody as T;
  } finally {
    clearTimeout(timer);
    if (onCallerAbort && options.signal) {
      options.signal.removeEventListener('abort', onCallerAbort);
    }
  }
}
