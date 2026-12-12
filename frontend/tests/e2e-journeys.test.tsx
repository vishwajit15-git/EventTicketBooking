import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App.js';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import type { BookingDTO, EventDTO } from '../src/types/api.js';

const USER_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_ID = '99999999-9999-4999-8999-999999999999';
const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const EVENT_2_ID = '44444444-4444-4444-8444-444444444444';
const BOOKING_ID = '22222222-2222-4222-8222-222222222222';

const BASE_EVENT: EventDTO = {
  id: EVENT_ID,
  eventCode: 'CHAMBER-01',
  name: 'Winter Chamber Concert',
  description: 'Chamber music evening.',
  venue: 'Symphony Hall',
  category: 'Music',
  dateTime: '2030-12-20T19:30:00.000Z',
  ticketPrice: 500,
  totalCapacity: 100,
  availableSeats: 10,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="current-location">{`${location.pathname}${location.search}`}</span>;
}

function renderAppAt(initialEntry: string | { pathname: string; state?: unknown }) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthProvider>
        <AppRoutes />
        <LocationProbe />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 7.6 Frontend E2E Journeys', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('Scenario A: guest registers, logs in, and returns to the original event detail route', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith(`/events/${EVENT_ID}`) && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse({ data: BASE_EVENT }));
      }
      if (url.endsWith('/auth/register') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              user: { id: USER_ID, name: 'Jane Doe', email: 'jane@example.com', role: 'USER' },
            },
            201,
          ),
        );
      }
      if (url.endsWith('/auth/login') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({
            token: 'user-jwt',
            user: { id: USER_ID, name: 'Jane Doe', email: 'jane@example.com', role: 'USER' },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt(`/events/${EVENT_ID}`);

    const signInBtn = await screen.findByRole('button', { name: /sign in to book tickets/i });
    fireEvent.click(signInBtn);

    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: /register/i }));

    expect(await screen.findByRole('heading', { name: /create account/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('status')).toHaveTextContent(/account created/i);
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBeNull();
    expect(screen.getByLabelText(/email/i)).toHaveValue('jane@example.com');

    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByLabelText(/ticket quantity/i)).toBeInTheDocument();
    expect(screen.getByTestId('current-location')).toHaveTextContent(`/events/${EVENT_ID}`);
    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('user-jwt');
  });

  it('Scenario A (security): unsafe protocol-relative redirect is not followed after login', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/login') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({
            token: 'user-jwt',
            user: { id: USER_ID, name: 'Jane Doe', email: 'jane@example.com', role: 'USER' },
          }),
        );
      }
      if (url.includes('/events')) {
        return Promise.resolve(
          jsonResponse({
            data: [BASE_EVENT],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt({ pathname: '/login', state: { from: '//evil.com' } });

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/events');
    });
    expect(screen.getByTestId('current-location')).not.toHaveTextContent('//evil.com');
  });

  it('Scenario B: authenticated user handles seat conflict, books tickets, views confirmation, and cancels in My Bookings', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'user-jwt');
    let eventSeats = 10;
    let bookingAttempt = 0;
    let currentBooking: BookingDTO = {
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
        eventCode: BASE_EVENT.eventCode,
        name: BASE_EVENT.name,
        venue: BASE_EVENT.venue,
        category: BASE_EVENT.category,
        dateTime: BASE_EVENT.dateTime,
      },
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          jsonResponse({
            user: { id: USER_ID, name: 'Jane Doe', email: 'jane@example.com', role: 'USER' },
          }),
        );
      }
      if (url.endsWith(`/events/${EVENT_ID}`)) {
        return Promise.resolve(
          jsonResponse({ data: { ...BASE_EVENT, availableSeats: eventSeats } }),
        );
      }
      if (url.endsWith('/bookings') && init?.method === 'POST') {
        bookingAttempt += 1;
        if (bookingAttempt === 1) {
          eventSeats = 3;
          return Promise.resolve(
            jsonResponse(
              { error: { code: 'INSUFFICIENT_SEATS', message: 'Insufficient available seats.' } },
              409,
            ),
          );
        }
        return Promise.resolve(jsonResponse({ data: currentBooking }, 201));
      }
      if (url.endsWith(`/bookings/${BOOKING_ID}/cancel`) && init?.method === 'POST') {
        currentBooking = {
          ...currentBooking,
          status: 'CANCELLED',
          cancelledAt: '2026-12-12T12:00:00.000Z',
          canCancel: false,
        };
        return Promise.resolve(jsonResponse({ data: currentBooking }));
      }
      if (url.endsWith(`/bookings/${BOOKING_ID}`)) {
        return Promise.resolve(jsonResponse({ data: currentBooking }));
      }
      if (url.includes('/bookings')) {
        return Promise.resolve(
          jsonResponse({
            data: [currentBooking],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt(`/events/${EVENT_ID}`);

    const qtyInput = await screen.findByLabelText(/ticket quantity/i);
    fireEvent.change(qtyInput, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/insufficient available seats/i);
    expect(await screen.findByText(/3 \/ 100 seats available/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /review booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        `/bookings/${BOOKING_ID}/confirmation`,
      );
    });
    expect(await screen.findByText('CONFIRMED')).toBeInTheDocument();
    expect(screen.getByText(/₹1,000\.00/)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([u, init]) =>
          String(u).endsWith(`/bookings/${BOOKING_ID}`) && (!init?.method || init.method === 'GET'),
      ),
    ).toBe(true);

    fireEvent.click(within(screen.getByRole('main')).getByRole('link', { name: /^my bookings$/i }));
    expect(await screen.findByRole('heading', { name: /^my bookings$/i })).toBeInTheDocument();
    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm cancellation/i }));

    expect(await screen.findByText('CANCELLED')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancel booking/i })).not.toBeInTheDocument();
  });

  it('Scenario C: admin creates, edits, adds seats, and deletes an event end-to-end', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
    let storedEvents: EventDTO[] = [];

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          jsonResponse({
            user: { id: ADMIN_ID, name: 'Admin', email: 'admin@example.com', role: 'ADMIN' },
          }),
        );
      }
      if (url.includes('/admin/events') && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          jsonResponse({
            data: storedEvents,
            meta: {
              page: 1,
              limit: 20,
              total: storedEvents.length,
              totalPages: storedEvents.length ? 1 : 0,
            },
          }),
        );
      }
      if (url.endsWith('/admin/events') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          eventCode: string;
          name: string;
          description: string | null;
          venue: string;
          category: string;
          dateTime: string;
          ticketPrice: number;
          availableSeats: number;
        };
        const created: EventDTO = {
          id: EVENT_ID,
          ...body,
          totalCapacity: body.availableSeats,
          createdAt: '2026-12-12T10:00:00.000Z',
          updatedAt: '2026-12-12T10:00:00.000Z',
        };
        storedEvents = [created];
        return Promise.resolve(jsonResponse({ data: created }, 201));
      }
      if (url.endsWith(`/events/${EVENT_ID}`) && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse({ data: storedEvents[0] }));
      }
      if (url.endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as Partial<EventDTO>;
        storedEvents = storedEvents.map((ev) => (ev.id === EVENT_ID ? { ...ev, ...body } : ev));
        return Promise.resolve(jsonResponse({ data: storedEvents[0] }));
      }
      if (url.endsWith(`/admin/events/${EVENT_ID}/seats`) && init?.method === 'POST') {
        const { seatsToAdd } = JSON.parse(String(init.body)) as { seatsToAdd: number };
        storedEvents = storedEvents.map((ev) =>
          ev.id === EVENT_ID
            ? {
                ...ev,
                totalCapacity: ev.totalCapacity + seatsToAdd,
                availableSeats: ev.availableSeats + seatsToAdd,
              }
            : ev,
        );
        return Promise.resolve(jsonResponse({ data: storedEvents[0] }));
      }
      if (url.endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'DELETE') {
        storedEvents = [];
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt('/admin/events');

    expect(await screen.findByText(/no events found/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /create event/i }));

    fireEvent.change(await screen.findByLabelText(/event code/i), {
      target: { value: 'spring-01' },
    });
    fireEvent.change(screen.getByLabelText(/event name/i), {
      target: { value: 'Spring Symphony' },
    });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Grand Hall' } });
    fireEvent.change(screen.getByLabelText(/category/i), { target: { value: 'Music' } });
    fireEvent.change(screen.getByLabelText(/date & time/i), {
      target: { value: '2030-05-10T18:00' },
    });
    fireEvent.change(screen.getByLabelText(/ticket price/i), { target: { value: '800' } });
    fireEvent.change(screen.getByLabelText(/available seats/i), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /create event/i }));

    expect(await screen.findByText('Spring Symphony')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /edit/i }));
    fireEvent.change(await screen.findByLabelText(/event name/i), {
      target: { value: 'Spring Symphony Revised' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Spring Symphony Revised')).toBeInTheDocument();
    const putCall = fetchMock.mock.calls.find(
      ([u, init]) => String(u).endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'PUT',
    ) as [string, RequestInit] | undefined;
    expect(putCall).toBeDefined();
    const putBody = JSON.parse(String(putCall?.[1].body)) as Record<string, unknown>;
    expect(putBody).not.toHaveProperty('totalCapacity');
    expect(putBody).not.toHaveProperty('availableSeats');

    fireEvent.click(screen.getByRole('button', { name: /add seats/i }));
    fireEvent.change(await screen.findByLabelText(/seats to add/i), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm seats/i }));

    expect(await screen.findByText(/125 \/ 125 seats/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm delete/i }));

    expect(await screen.findByText(/no events found/i)).toBeInTheDocument();
  });

  it('Scenario D: renders a meaningful not-found view for unknown routes with link to /events', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes('/events')) {
        return Promise.resolve(
          jsonResponse({
            data: [BASE_EVENT],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt('/non-existent-route');

    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /browse events/i }));

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent('/events');
    });
    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
  });

  it('Scenario E: deleting the last event on page 2 returns to page 1 and reloads remaining events', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
    let deletedPageTwo = false;
    const requestedPages: number[] = [];
    const pageOneEvent: EventDTO = {
      ...BASE_EVENT,
      id: EVENT_2_ID,
      eventCode: 'PAGE1-01',
      name: 'First Page Event',
    };
    const pageTwoEvent: EventDTO = {
      ...BASE_EVENT,
      id: EVENT_ID,
      eventCode: 'PAGE2-01',
      name: 'Second Page Last Event',
    };

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          jsonResponse({
            user: { id: ADMIN_ID, name: 'Admin', email: 'admin@example.com', role: 'ADMIN' },
          }),
        );
      }
      if (url.endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'DELETE') {
        deletedPageTwo = true;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url.includes('/admin/events')) {
        const parsed = new URL(url);
        const page = Number(parsed.searchParams.get('page') ?? '1');
        requestedPages.push(page);
        if (!deletedPageTwo && page === 2) {
          return Promise.resolve(
            jsonResponse({
              data: [pageTwoEvent],
              meta: { page: 2, limit: 20, total: 21, totalPages: 2 },
            }),
          );
        }
        if (deletedPageTwo && page === 2) {
          return Promise.resolve(
            jsonResponse({
              data: [],
              meta: { page: 2, limit: 20, total: 1, totalPages: 1 },
            }),
          );
        }
        return Promise.resolve(
          jsonResponse({
            data: [pageOneEvent],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAppAt('/admin/events?page=2');

    expect(await screen.findByText('Second Page Last Event')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm delete/i }));

    expect(await screen.findByText('First Page Event')).toBeInTheDocument();
    expect(screen.getByTestId('current-location')).toHaveTextContent('/admin/events?page=1');
    expect(requestedPages).toEqual([2, 2, 1]);
  });
});
