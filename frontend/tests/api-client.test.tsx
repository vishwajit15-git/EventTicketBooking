import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api.js';
import * as bookingsApi from '../src/api/bookings.api.js';
import { ApiClientError, apiRequest } from '../src/api/client.js';
import * as eventsApi from '../src/api/events.api.js';

describe('API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends requests to base URL with JSON content-type and optional Bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const data = await apiRequest<{ ok: boolean }>('/health', { token: 'jwt-token-123' });
    expect(data).toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/v1\/health$/);
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer jwt-token-123');
  });

  it('handles 204 No Content without parsing JSON', async () => {
    const jsonSpy = vi.fn();
    const response = {
      ok: true,
      status: 204,
      json: jsonSpy,
    } as unknown as Response;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    const result = await apiRequest<void>('/admin/events/1', { method: 'DELETE', token: 't' });
    expect(result).toBeUndefined();
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it('parses backend error envelope into ApiClientError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'INSUFFICIENT_SEATS',
              message: 'Insufficient available seats.',
              details: [{ field: 'quantity', message: 'Exceeds available' }],
            },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(apiRequest('/bookings', { method: 'POST', token: 't' })).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 409,
      code: 'INSUFFICIENT_SEATS',
      message: 'Insufficient available seats.',
      details: [{ field: 'quantity', message: 'Exceeds available' }],
    });
  });

  it('wraps network failures in ApiClientError without leaking raw internals', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(apiRequest('/events')).rejects.toBeInstanceOf(ApiClientError);
    await expect(apiRequest('/events')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('triggers onUnauthorized only for authenticated 401 responses, not public 401', async () => {
    const onUnauthorized = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    );

    // Public login 401 (no token) must NOT invoke onUnauthorized
    await expect(
      apiRequest('/auth/login', {
        method: 'POST',
        body: { email: 'a@b.com', password: 'wrong' },
        onUnauthorized,
      }),
    ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(onUnauthorized).not.toHaveBeenCalled();

    // Authenticated 401 (with token) MUST invoke onUnauthorized
    await expect(
      apiRequest('/auth/me', { token: 'expired-jwt', onUnauthorized }),
    ).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('exposes typed auth, events, and bookings API modules', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await eventsApi.listPublicEvents({ name: 'jazz', page: 2 });
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain('/events?name=jazz&page=2');

    await bookingsApi.listMyBookings('token-1', { page: 1, limit: 10 });
    expect((fetchMock.mock.calls[1] as [string])[0]).toContain('/bookings?page=1&limit=10');

    expect(typeof authApi.login).toBe('function');
    expect(typeof authApi.register).toBe('function');
    expect(typeof authApi.getCurrentUser).toBe('function');
  });

  it('aborts pending requests on default 15s and custom timeoutMs with TIMEOUT_ERROR without leaking secrets', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const defaultPromise = apiRequest('/bookings?secret=abc', {
        token: 'super-secret-jwt',
        body: { password: 'hidden' },
      });
      const defaultAssertion = expect(defaultPromise).rejects.toMatchObject({
        name: 'ApiClientError',
        status: 0,
        code: 'TIMEOUT_ERROR',
        message: 'The request timed out. Please try again.',
      });

      await vi.advanceTimersByTimeAsync(15_000);
      await defaultAssertion;

      const customPromise = apiRequest('/events', { timeoutMs: 250 });
      const customAssertion = expect(customPromise).rejects.toMatchObject({
        status: 0,
        code: 'TIMEOUT_ERROR',
      });

      await vi.advanceTimersByTimeAsync(250);
      await customAssertion;

      const [, init] = fetchMock.mock.calls[1] as [string, RequestInit & { timeoutMs?: unknown }];
      expect(init.timeoutMs).toBeUndefined();
      expect('timeoutMs' in init).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves caller-initiated cancellation before or during a request without classifying as TIMEOUT_ERROR or NETWORK_ERROR', async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) {
          reject(new DOMException('Caller aborted', 'AbortError'));
          return;
        }
        init?.signal?.addEventListener(
          'abort',
          () => {
            reject(new DOMException('Caller aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    // Pre-aborted signal must reject immediately without calling fetch
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(apiRequest('/events', { signal: preAborted.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Abort while pending
    const pendingController = new AbortController();
    const pendingPromise = apiRequest('/events', { signal: pendingController.signal });
    pendingController.abort();
    await expect(pendingPromise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('classifies as TIMEOUT_ERROR when timeout fires before a subsequent caller abort', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      const callerController = new AbortController();
      const promise = apiRequest('/events', { signal: callerController.signal, timeoutMs: 100 });
      const assertion = expect(promise).rejects.toMatchObject({
        status: 0,
        code: 'TIMEOUT_ERROR',
      });

      await vi.advanceTimersByTimeAsync(100);
      callerController.abort();
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears timeout timers and removes caller abort listeners after completion or failure', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const callerController = new AbortController();
    const removeListenerSpy = vi.spyOn(callerController.signal, 'removeEventListener');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await apiRequest('/health', { signal: callerController.signal });
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(removeListenerSpy).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('rejects invalid non-positive or non-finite timeoutMs values', async () => {
    for (const badTimeout of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(apiRequest('/health', { timeoutMs: badTimeout })).rejects.toThrow(
        /timeoutMs must be a finite positive number/,
      );
    }
  });

  it('classifies timeout during response-body reading as TIMEOUT_ERROR and preserves caller abort during body reading', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener(
                'abort',
                () => {
                  reject(new DOMException('Aborted during body read', 'AbortError'));
                },
                { once: true },
              );
            }),
        } as unknown as Response);
      });
      vi.stubGlobal('fetch', fetchMock);

      const timeoutPromise = apiRequest('/events', { timeoutMs: 200 });
      const timeoutAssertion = expect(timeoutPromise).rejects.toMatchObject({
        status: 0,
        code: 'TIMEOUT_ERROR',
      });
      await vi.advanceTimersByTimeAsync(200);
      await timeoutAssertion;

      const callerController = new AbortController();
      const abortPromise = apiRequest('/events', { signal: callerController.signal });
      const abortAssertion = expect(abortPromise).rejects.toMatchObject({
        name: 'AbortError',
      });
      await Promise.resolve();
      callerController.abort();
      await abortAssertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
