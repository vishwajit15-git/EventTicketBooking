import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { ProtectedRoute } from '../src/auth/ProtectedRoute.js';
import { BookingConfirmationPage } from '../src/pages/BookingConfirmationPage.js';
import type { BookingDTO } from '../src/types/api.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const BOOKING_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

const AUTHORITATIVE_BOOKING: BookingDTO = {
  id: BOOKING_ID,
  userId: USER_ID,
  eventId: EVENT_ID,
  quantity: 3,
  ticketPriceAtBooking: 400,
  totalPrice: 1200,
  status: 'CONFIRMED',
  bookedAt: '2026-12-12T10:00:00.000Z',
  cancelledAt: null,
  updatedAt: '2026-12-12T10:00:00.000Z',
  canCancel: true,
  event: {
    id: EVENT_ID,
    eventCode: 'CHAMBER-01',
    name: 'Winter Chamber Concert',
    venue: 'Symphony Hall',
    category: 'Music',
    dateTime: '2026-12-20T19:30:00.000Z',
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

function renderConfirmation(entry: string | { pathname: string; state?: unknown }) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <Routes>
          <Route
            path="/bookings/:id/confirmation"
            element={
              <ProtectedRoute>
                <BookingConfirmationPage />
              </ProtectedRoute>
            }
          />
          <Route path="/my-bookings" element={<div data-testid="my-bookings">My Bookings</div>} />
          <Route path="/events" element={<div data-testid="events-page">Events</div>} />
          <Route path="/login" element={<div data-testid="login-page">Login</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('BookingConfirmationPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches authoritative booking from GET /bookings/:id even when navigation state is present', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: AUTHORITATIVE_BOOKING }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const staleStateBooking: BookingDTO = {
      ...AUTHORITATIVE_BOOKING,
      quantity: 99,
      totalPrice: 99999,
      status: 'CANCELLED',
    };

    renderConfirmation({
      pathname: `/bookings/${BOOKING_ID}/confirmation`,
      state: { booking: staleStateBooking },
    });

    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
    expect(screen.getByText('CHAMBER-01')).toBeInTheDocument();
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();
    expect(screen.getByText(/1,200/)).toBeInTheDocument();
    expect(screen.getByText(/400/)).toBeInTheDocument();
    expect(screen.queryByText(/99,999/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /my bookings/i })).toHaveAttribute(
      'href',
      '/my-bookings',
    );
    expect(screen.getByRole('link', { name: /browse events/i })).toHaveAttribute('href', '/events');
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith(`/bookings/${BOOKING_ID}`))).toBe(
      true,
    );
  });

  it('does not call API for invalid booking UUID', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderConfirmation('/bookings/not-a-uuid/confirmation');

    expect(await screen.findByText(/booking not found/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/bookings/'))).toBe(false);
  });

  it('handles 404 NOT_FOUND, 403 FORBIDDEN, 401 session expiry, and network retry', async () => {
    let bookingAttempt = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      bookingAttempt += 1;
      if (bookingAttempt === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Booking not found.' } }),
            { status: 404, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (bookingAttempt === 2) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: 'FORBIDDEN',
                message: 'You do not have permission to view this booking.',
              },
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (bookingAttempt === 3) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      if (bookingAttempt === 4) {
        return Promise.resolve(
          new Response(JSON.stringify({ data: AUTHORITATIVE_BOOKING }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderConfirmation(`/bookings/${BOOKING_ID}/confirmation`);
    expect(await screen.findByText(/booking not found/i)).toBeInTheDocument();
    cleanup();

    renderConfirmation(`/bookings/${BOOKING_ID}/confirmation`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not have permission/i);
    cleanup();

    renderConfirmation(`/bookings/${BOOKING_ID}/confirmation`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
    cleanup();

    renderConfirmation(`/bookings/${BOOKING_ID}/confirmation`);
    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument();
    });
  });

  it('displays HTTP 5xx server error and recovers on retry', async () => {
    let bookingAttempt = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      bookingAttempt += 1;
      if (bookingAttempt === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: 'SERVICE_UNAVAILABLE', message: 'Database unavailable.' },
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: AUTHORITATIVE_BOOKING }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderConfirmation(`/bookings/${BOOKING_ID}/confirmation`);

    expect(await screen.findByRole('alert')).toHaveTextContent(/unexpected server error/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
  });
});
