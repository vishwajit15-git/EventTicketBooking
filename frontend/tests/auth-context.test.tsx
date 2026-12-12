import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { useAuth } from '../src/auth/useAuth.js';

function AuthProbe() {
  const { user, token, isLoading, isAuthenticated, hydrationError, retryHydration, login, logout } =
    useAuth();
  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="auth">{String(isAuthenticated)}</span>
      <span data-testid="token">{token ?? 'none'}</span>
      <span data-testid="user">{user ? `${user.email}:${user.role}` : 'none'}</span>
      <span data-testid="hydration-error">{hydrationError ?? 'none'}</span>
      <button type="button" onClick={retryHydration}>
        Retry Hydration
      </button>
      <button
        type="button"
        onClick={() => {
          login('new-jwt', { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' });
        }}
      >
        Do Login
      </button>
      <button type="button" onClick={logout}>
        Do Logout
      </button>
    </div>
  );
}

describe('AuthContext', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('starts unauthenticated with isLoading=false when sessionStorage has no token', () => {
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('loading')).toHaveTextContent('false');
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(screen.getByTestId('hydration-error')).toHaveTextContent('none');
  });

  it('restores token from sessionStorage and hydrates user from /api/v1/auth/me', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'stored-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            user: { id: 'u-admin', name: 'Admin', email: 'admin@example.com', role: 'ADMIN' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('loading')).toHaveTextContent('true');

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('auth')).toHaveTextContent('true');
    expect(screen.getByTestId('user')).toHaveTextContent('admin@example.com:ADMIN');
    expect(screen.getByTestId('hydration-error')).toHaveTextContent('none');
  });

  it('clears invalid session when /api/v1/auth/me returns 401', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'bad-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    expect(screen.getByTestId('hydration-error')).toHaveTextContent('none');
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull();
  });

  it('preserves token and exposes hydrationError on network failure, then recovers on retry', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('token')).toHaveTextContent('valid-jwt');
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(screen.getByTestId('hydration-error')).not.toHaveTextContent('none');
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('valid-jwt');

    await act(async () => {
      screen.getByRole('button', { name: 'Retry Hydration' }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('auth')).toHaveTextContent('true');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('alice@example.com:USER');
    expect(screen.getByTestId('hydration-error')).toHaveTextContent('none');
  });

  it('preserves token and exposes hydrationError on 5xx server failure', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'SERVICE_UNAVAILABLE', message: 'Database down' },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('token')).toHaveTextContent('valid-jwt');
    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(screen.getByTestId('hydration-error')).not.toHaveTextContent('none');
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('valid-jwt');
  });

  it('does not clear session or update state when hydration is aborted on unmount', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
    let rejectFetch!: (reason?: unknown) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValue(
        new Promise<Response>((_resolve, reject) => {
          rejectFetch = reject;
        }),
      ),
    );

    const { unmount } = render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    unmount();
    await act(async () => {
      rejectFetch(new DOMException('Aborted', 'AbortError'));
    });

    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('valid-jwt');
  });

  it('updates sessionStorage and state on login and logout', async () => {
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await act(async () => {
      screen.getByRole('button', { name: 'Do Login' }).click();
    });

    expect(screen.getByTestId('auth')).toHaveTextContent('true');
    expect(screen.getByTestId('user')).toHaveTextContent('alice@example.com:USER');
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('new-jwt');

    await act(async () => {
      screen.getByRole('button', { name: 'Do Logout' }).click();
    });

    expect(screen.getByTestId('auth')).toHaveTextContent('false');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull();
  });
});
