import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { ProtectedRoute } from '../src/auth/ProtectedRoute.js';
import { MyBookingsPage } from '../src/pages/MyBookingsPage.js';
import type { BookingDTO } from '../src/types/api.js';

const USER_ID = '33333333-3333-4333-8333-333333333333';
const EVENT_1 = '11111111-1111-4111-8111-111111111111';
const EVENT_2 = '44444444-4444-4444-8444-444444444444';
const BOOKING_1 = '22222222-2222-4222-8222-222222222222';
const BOOKING_2 = '55555555-5555-4555-8555-555555555555';

const CONFIRMED_BOOKING: BookingDTO = {
  id: BOOKING_1,
  userId: USER_ID,
  eventId: EVENT_1,
  quantity: 2,
  ticketPriceAtBooking: 1250,
  totalPrice: 2500,
  status: 'CONFIRMED',
  bookedAt: '2026-12-10T10:00:00.000Z',
  cancelledAt: null,
  updatedAt: '2026-12-10T10:00:00.000Z',
  canCancel: true,
  event: {
    id: EVENT_1,
    eventCode: 'CHAMBER-01',
    name: 'Winter Chamber Concert',
    venue: 'Symphony Hall',
    category: 'Music',
    dateTime: '2026-12-20T19:30:00.000Z',
  },
};

const CANCELLED_BOOKING: BookingDTO = {
  id: BOOKING_2,
  userId: USER_ID,
  eventId: EVENT_2,
  quantity: 1,
  ticketPriceAtBooking: 500,
  totalPrice: 500,
  status: 'CANCELLED',
  bookedAt: '2026-12-09T10:00:00.000Z',
  cancelledAt: '2026-12-09T12:00:00.000Z',
  updatedAt: '2026-12-09T12:00:00.000Z',
  canCancel: false,
  event: {
    id: EVENT_2,
    eventCode: 'LECTURE-02',
    name: 'Architectural History Symposium',
    venue: 'Civic Auditorium',
    category: 'Lecture',
    dateTime: '2026-12-22T18:00:00.000Z',
  },
};

function authMeResponse() {
  return new Response(
    JSON.stringify({
      user: { id: USER_ID, name: 'Jane Doe', email: 'jane@example.com', role: 'USER' },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function SearchProbe() {
  const location = useLocation();
  return <span data-testid="search-query">{location.search}</span>;
}

function renderMyBookings(entry = '/my-bookings') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <Routes>
          <Route
            path="/my-bookings"
            element={
              <ProtectedRoute>
                <>
                  <MyBookingsPage />
                  <SearchProbe />
                </>
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<div data-testid="login-page">Login</div>} />
          <Route path="/events" element={<div data-testid="events-page">Events</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('MyBookingsPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads bookings, displays INR formatting, respects canCancel, and syncs pagination with URL', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.includes('page=2')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [CANCELLED_BOOKING],
              meta: { page: 2, limit: 20, total: 21, totalPages: 2 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [CONFIRMED_BOOKING],
            meta: { page: 1, limit: 20, total: 21, totalPages: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMyBookings();

    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
    expect(screen.queryByText('Architectural History Symposium')).not.toBeInTheDocument();
    expect(screen.getByText(/₹2,500/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /cancel booking/i })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => {
      expect(screen.getByTestId('search-query')).toHaveTextContent('?page=2');
    });
    expect(
      fetchMock.mock.calls.some(([u]) => {
        const raw = String(u);
        if (!raw.includes('/bookings')) return false;
        const parsed = new URL(raw);
        return parsed.searchParams.get('page') === '2' && parsed.searchParams.get('limit') === '20';
      }),
    ).toBe(true);
    expect(await screen.findByText('Architectural History Symposium')).toBeInTheDocument();
    expect(screen.queryByText('Winter Chamber Concert')).not.toBeInTheDocument();
  });

  it('handles empty state and API error with retry', async () => {
    let listCalls = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      listCalls += 1;
      if (listCalls === 1) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [],
            meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMyBookings();

    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no bookings yet/i)).toBeInTheDocument();
  });

  it('requires inline confirmation, supports Keep Booking, prevents duplicate cancel, and updates to CANCELLED', async () => {
    let resolveCancel!: (res: Response) => void;
    const cancelPromise = new Promise<Response>((resolve) => {
      resolveCancel = resolve;
    });

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.endsWith(`/bookings/${BOOKING_1}/cancel`) && init?.method === 'POST') {
        return cancelPromise;
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [CONFIRMED_BOOKING],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMyBookings();

    const cancelButton = await screen.findByRole('button', { name: /cancel booking/i });
    fireEvent.click(cancelButton);
    expect(
      await screen.findByRole('button', { name: /confirm cancellation/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /keep booking/i }));
    expect(screen.queryByRole('button', { name: /confirm cancellation/i })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/cancel'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    const confirmCancelButton = await screen.findByRole('button', {
      name: /confirm cancellation/i,
    });
    fireEvent.click(confirmCancelButton);
    expect(confirmCancelButton).toBeDisabled();
    fireEvent.click(confirmCancelButton);

    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/cancel'))).toHaveLength(1);

    resolveCancel(
      new Response(
        JSON.stringify({
          data: {
            ...CONFIRMED_BOOKING,
            status: 'CANCELLED',
            cancelledAt: '2026-12-12T12:00:00.000Z',
            canCancel: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByText('CANCELLED')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument();
  });

  it('refreshes bookings on 409 conflicts and handles 403/401 on cancellation', async () => {
    let cancelAttempts = 0;
    let listCalls = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.endsWith(`/bookings/${BOOKING_1}/cancel`) && init?.method === 'POST') {
        cancelAttempts += 1;
        if (cancelAttempts === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'BOOKING_ALREADY_CANCELLED',
                  message: 'Booking is already cancelled.',
                },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (cancelAttempts === 2) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'EVENT_ALREADY_STARTED',
                  message: 'Cannot cancel booking after event has started.',
                },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (cancelAttempts === 3) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'FORBIDDEN',
                  message: 'You do not have permission to cancel this booking.',
                },
              }),
              { status: 403, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      listCalls += 1;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [CONFIRMED_BOOKING],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMyBookings();
    await screen.findByText('Winter Chamber Concert');

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm cancellation/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already cancelled/i);
    expect(listCalls).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm cancellation/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already started/i);
    expect(listCalls).toBeGreaterThanOrEqual(3);

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm cancellation/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not have permission/i);

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm cancellation/i }));
    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument();
    });
    cleanup();
  });

  it('keeps booking confirmed on cancellation network failure and allows retry', async () => {
    let cancelAttempts = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.endsWith(`/bookings/${BOOKING_1}/cancel`) && init?.method === 'POST') {
        cancelAttempts += 1;
        if (cancelAttempts === 1) {
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: {
                ...CONFIRMED_BOOKING,
                status: 'CANCELLED',
                cancelledAt: '2026-12-12T12:00:00.000Z',
                canCancel: false,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [CONFIRMED_BOOKING],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMyBookings();
    await screen.findByText('Winter Chamber Concert');

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm cancellation/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
    expect(cancelAttempts).toBe(1);
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /confirm cancellation/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /confirm cancellation/i }));
    await waitFor(() => {
      expect(cancelAttempts).toBe(2);
      expect(screen.getByText('CANCELLED')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument();
  });
});
