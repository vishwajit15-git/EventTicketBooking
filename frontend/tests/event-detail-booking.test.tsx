import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { EventDetailPage } from '../src/pages/EventDetailPage.js';
import type { BookingDTO, EventDTO } from '../src/types/api.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const BOOKING_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

const AVAILABLE_EVENT: EventDTO = {
  id: EVENT_ID,
  eventCode: 'CHAMBER-01',
  name: 'Winter Chamber Concert',
  description: 'An evening of chamber music in the main hall.',
  venue: 'Symphony Hall',
  category: 'Music',
  dateTime: '2026-12-20T19:30:00.000Z',
  ticketPrice: 500,
  totalCapacity: 200,
  availableSeats: 5,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const CREATED_BOOKING: BookingDTO = {
  id: BOOKING_ID,
  userId: USER_ID,
  eventId: EVENT_ID,
  quantity: 2,
  ticketPriceAtBooking: 500,
  totalPrice: 1000,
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

function ConfirmationProbe() {
  const location = useLocation();
  return <div data-testid="confirmation-path">{location.pathname}</div>;
}

function LoginProbe() {
  const location = useLocation();
  return <div data-testid="login-path">{location.pathname}</div>;
}

function authMeResponse() {
  return new Response(
    JSON.stringify({
      user: { id: USER_ID, name: 'Jane Doe', email: 'jane@example.com', role: 'USER' },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function renderAuthenticatedDetail() {
  sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-jwt');
  return render(
    <MemoryRouter initialEntries={[`/events/${EVENT_ID}`]}>
      <AuthProvider>
        <Routes>
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/bookings/:id/confirmation" element={<ConfirmationProbe />} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('EventDetailPage booking flow', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates quantity bounds (min 1, integer, max availableSeats) before review step', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: AVAILABLE_EVENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAuthenticatedDetail();

    const qtyInput = await screen.findByLabelText(/ticket quantity/i);
    expect(qtyInput).toHaveValue(1);

    for (const invalidValue of ['0', '-2', '1.5', '6', 'abc']) {
      fireEvent.change(qtyInput, { target: { value: invalidValue } });
      fireEvent.click(screen.getByRole('button', { name: /review booking/i }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /confirm booking/i })).not.toBeInTheDocument();
    }
  });

  it('supports review step, back preserving quantity, duplicate submission lock, and confirmation redirect', async () => {
    let resolveBooking!: (res: Response) => void;
    const bookingPromise = new Promise<Response>((resolve) => {
      resolveBooking = resolve;
    });

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.endsWith('/bookings') && init?.method === 'POST') {
        return bookingPromise;
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: AVAILABLE_EVENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAuthenticatedDetail();

    const qtyInput = await screen.findByLabelText(/ticket quantity/i);
    fireEvent.change(qtyInput, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));

    expect(await screen.findByRole('button', { name: /confirm booking/i })).toBeInTheDocument();
    expect(screen.getByText(/1,000/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^back$/i }));
    expect(await screen.findByLabelText(/ticket quantity/i)).toHaveValue(2);

    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));
    const confirmButton = await screen.findByRole('button', { name: /confirm booking/i });
    fireEvent.click(confirmButton);
    expect(confirmButton).toBeDisabled();
    fireEvent.click(confirmButton);

    const bookingCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/bookings'));
    expect(bookingCalls).toHaveLength(1);
    const [, bookingInit] = bookingCalls[0] as [string, RequestInit];
    expect(JSON.parse(String(bookingInit.body))).toEqual({ eventId: EVENT_ID, quantity: 2 });

    resolveBooking(
      new Response(JSON.stringify({ data: CREATED_BOOKING }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('confirmation-path')).toHaveTextContent(
        `/bookings/${BOOKING_ID}/confirmation`,
      );
    });
  });

  it('handles 409 INSUFFICIENT_SEATS and EVENT_ALREADY_STARTED by showing error and refreshing event', async () => {
    let eventFetchCount = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.endsWith('/bookings') && init?.method === 'POST') {
        const callIndex = fetchMock.mock.calls.filter(([u]) =>
          String(u).endsWith('/bookings'),
        ).length;
        if (callIndex === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: { code: 'INSUFFICIENT_SEATS', message: 'Insufficient available seats.' },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: { code: 'EVENT_ALREADY_STARTED', message: 'Event has already started.' },
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      eventFetchCount += 1;
      const seats = eventFetchCount === 1 ? 5 : 1;
      return Promise.resolve(
        new Response(JSON.stringify({ data: { ...AVAILABLE_EVENT, availableSeats: seats } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAuthenticatedDetail();

    const qtyInput = await screen.findByLabelText(/ticket quantity/i);
    fireEvent.change(qtyInput, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/insufficient available seats/i);
    expect(await screen.findByText(/1 \/ 200 seats available/i)).toBeInTheDocument();

    fireEvent.change(await screen.findByLabelText(/ticket quantity/i), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already started/i);
    expect(eventFetchCount).toBeGreaterThanOrEqual(3);
  });

  it('handles 409 BOOKING_TOTAL_EXCEEDED, network failures, and 401 session cleanup', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse());
      }
      if (url.endsWith('/bookings') && init?.method === 'POST') {
        const count = fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/bookings')).length;
        if (count === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'BOOKING_TOTAL_EXCEEDED',
                  message: 'Booking total exceeds maximum supported amount.',
                },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (count === 2) {
          return Promise.reject(new TypeError('Failed to fetch'));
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
      return Promise.resolve(
        new Response(JSON.stringify({ data: AVAILABLE_EVENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAuthenticatedDetail();

    await screen.findByLabelText(/ticket quantity/i);
    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));

    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/exceeds maximum/i);

    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);

    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));
    await waitFor(() => {
      expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull();
      expect(screen.getByTestId('login-path')).toHaveTextContent('/login');
    });
  });
});
