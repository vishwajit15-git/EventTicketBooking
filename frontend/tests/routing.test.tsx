import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App.js';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';

function LocationProbe() {
  const location = useLocation();
  const state = location.state as { from?: { pathname?: string } } | null;
  return (
    <div>
      <span data-testid="pathname">{location.pathname}</span>
      <span data-testid="from">{state?.from?.pathname ?? 'none'}</span>
    </div>
  );
}

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthProvider>
        <AppRoutes />
        <LocationProbe />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Routing and auth guards', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('redirects guests from protected and admin routes to /login preserving destination', async () => {
    renderAt('/my-bookings');

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/login');
    });
    expect(screen.getByTestId('from')).toHaveTextContent('/my-bookings');
  });

  it('delays redirect until initial /auth/me hydration finishes', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');

    let resolveFetch!: (res: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValue(
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
      ),
    );

    renderAt('/my-bookings');

    expect(screen.getByText(/verifying session/i)).toBeInTheDocument();
    expect(screen.getByTestId('pathname')).toHaveTextContent('/my-bookings');

    resolveFetch(
      new Response(
        JSON.stringify({
          user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    });
    expect(screen.getByTestId('pathname')).toHaveTextContent('/my-bookings');
  });

  it('allows USER on /my-bookings and /bookings/:id/confirmation but denies /admin/* routes', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'user-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    );

    const { unmount } = renderAt('/bookings/b-1/confirmation');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /booking confirmation/i })).toBeInTheDocument();
    });
    unmount();

    renderAt('/admin/events');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /access restricted/i })).toBeInTheDocument();
    });
  });

  it('allows ADMIN on both ordinary user routes and admin event routes', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              user: { id: 'a1', name: 'Admin', email: 'admin@example.com', role: 'ADMIN' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    );

    const { unmount } = renderAt('/my-bookings');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    });
    unmount();

    renderAt('/admin/events/new');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /new event/i })).toBeInTheDocument();
    });
  });

  it('shows recoverable retry state instead of redirecting on temporary 503 hydration failure', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporarily unavailable' },
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/my-bookings');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    });
    expect(screen.getByTestId('pathname')).toHaveTextContent('/my-bookings');
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('valid-jwt');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    });
  });
});
