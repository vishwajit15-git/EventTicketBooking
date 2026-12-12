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
    const bookingId = '22222222-2222-4222-8222-222222222222';
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'user-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith(`/bookings/${bookingId}`)) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: {
                  id: bookingId,
                  userId: 'u1',
                  eventId: '11111111-1111-4111-8111-111111111111',
                  quantity: 1,
                  ticketPriceAtBooking: 500,
                  totalPrice: 500,
                  status: 'CONFIRMED',
                  bookedAt: '2026-12-10T10:00:00.000Z',
                  cancelledAt: null,
                  updatedAt: '2026-12-10T10:00:00.000Z',
                  canCancel: true,
                  event: {
                    id: '11111111-1111-4111-8111-111111111111',
                    eventCode: 'CONCERT-01',
                    name: 'Winter Chamber Concert',
                    venue: 'Symphony Hall',
                    category: 'Music',
                    dateTime: '2026-12-20T19:30:00.000Z',
                  },
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/bookings')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [],
                meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }),
    );

    const { unmount: unmountBookings } = renderAt('/my-bookings');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    });
    unmountBookings();

    const { unmount: unmountConfirmation } = renderAt(`/bookings/${bookingId}/confirmation`);
    await waitFor(() => {
      expect(screen.getByText(/booking confirmation/i)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /winter chamber concert/i })).toBeInTheDocument();
    });
    unmountConfirmation();

    renderAt('/admin/events');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /access restricted/i })).toBeInTheDocument();
    });
  });

  it('allows ADMIN on both ordinary user routes and all three admin event routes', async () => {
    const eventId = '11111111-1111-4111-8111-111111111111';
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/admin/events')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [],
                meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.endsWith(`/events/${eventId}`)) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: {
                  id: eventId,
                  eventCode: 'CONCERT-01',
                  name: 'Winter Chamber Concert',
                  description: null,
                  venue: 'Symphony Hall',
                  category: 'Music',
                  dateTime: '2030-12-20T19:30:00.000Z',
                  ticketPrice: 500,
                  totalCapacity: 100,
                  availableSeats: 50,
                  createdAt: '2026-12-01T10:00:00.000Z',
                  updatedAt: '2026-12-01T10:00:00.000Z',
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/bookings')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                data: [],
                meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              user: { id: 'a1', name: 'Admin', email: 'admin@example.com', role: 'ADMIN' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }),
    );

    const { unmount: unmountBookings } = renderAt('/my-bookings');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    });
    unmountBookings();

    const { unmount: unmountAdminList } = renderAt('/admin/events');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /admin events/i })).toBeInTheDocument();
    });
    unmountAdminList();

    const { unmount: unmountAdminNew } = renderAt('/admin/events/new');
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /create event/i })).toBeInTheDocument();
    });
    unmountAdminNew();

    renderAt(`/admin/events/${eventId}/edit`);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /edit event/i })).toBeInTheDocument();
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
