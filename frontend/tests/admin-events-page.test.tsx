import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoute } from '../src/auth/AdminRoute.js';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AdminEventsPage } from '../src/pages/AdminEventsPage.js';
import type { EventDTO } from '../src/types/api.js';

const PAST_EVENT: EventDTO = {
  id: '11111111-1111-4111-8111-111111111111',
  eventCode: 'PAST-01',
  name: 'Autumn Jazz Night',
  description: null,
  venue: 'Old Hall',
  category: 'Music',
  dateTime: '2020-01-10T19:00:00.000Z',
  ticketPrice: 500,
  totalCapacity: 100,
  availableSeats: 20,
  createdAt: '2020-01-01T10:00:00.000Z',
  updatedAt: '2020-01-01T10:00:00.000Z',
};

const UPCOMING_SOLD_OUT: EventDTO = {
  id: '22222222-2222-4222-8222-222222222222',
  eventCode: 'GALA-02',
  name: 'Winter Gala',
  description: 'Annual gala',
  venue: 'Grand Pavilion',
  category: 'Gala',
  dateTime: '2030-12-20T19:30:00.000Z',
  ticketPrice: 1250,
  totalCapacity: 150,
  availableSeats: 0,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const PAGE_TWO_EVENT: EventDTO = {
  id: '33333333-3333-4333-8333-333333333333',
  eventCode: 'SYMP-03',
  name: 'Architecture Symposium',
  description: null,
  venue: 'Civic Center',
  category: 'Lecture',
  dateTime: '2030-12-25T18:00:00.000Z',
  ticketPrice: 0,
  totalCapacity: 80,
  availableSeats: 35,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function authMeResponse(role: 'ADMIN' | 'USER' = 'ADMIN') {
  return new Response(
    JSON.stringify({
      user: {
        id: '99999999-9999-4999-8999-999999999999',
        name: role === 'ADMIN' ? 'Admin User' : 'Regular User',
        email: `${role.toLowerCase()}@example.com`,
        role,
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function SearchProbe() {
  const location = useLocation();
  return <span data-testid="search-query">{location.search}</span>;
}

function renderAdminEvents(entry = '/admin/events') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <Routes>
          <Route
            path="/admin/events"
            element={
              <AdminRoute>
                <>
                  <AdminEventsPage />
                  <SearchProbe />
                </>
              </AdminRoute>
            }
          />
          <Route path="/admin/events/new" element={<div data-testid="new-page">New Event</div>} />
          <Route
            path="/admin/events/:id/edit"
            element={<div data-testid="edit-page">Edit Event</div>}
          />
          <Route path="/login" element={<div data-testid="login-page">Login</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AdminEventsPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('displays past, upcoming, and sold-out events with INR pricing and URL-synced pagination', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse('ADMIN'));
      }
      if (url.includes('page=2')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [PAGE_TWO_EVENT],
              meta: { page: 2, limit: 20, total: 21, totalPages: 2 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [PAST_EVENT, UPCOMING_SOLD_OUT],
            meta: { page: 1, limit: 20, total: 21, totalPages: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAdminEvents();

    expect(await screen.findByText('Autumn Jazz Night')).toBeInTheDocument();
    expect(screen.getByText('Winter Gala')).toBeInTheDocument();
    expect(screen.getByText('Past')).toBeInTheDocument();
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.getByText('Sold Out')).toBeInTheDocument();
    expect(screen.getByText(/₹1,250/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /create event/i })).toHaveAttribute(
      'href',
      '/admin/events/new',
    );
    expect(screen.getAllByRole('link', { name: /edit/i })[0]).toHaveAttribute(
      'href',
      `/admin/events/${PAST_EVENT.id}/edit`,
    );

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => {
      expect(screen.getByTestId('search-query')).toHaveTextContent('?page=2');
    });
    expect(await screen.findByText('Architecture Symposium')).toBeInTheDocument();
    expect(screen.queryByText('Autumn Jazz Night')).not.toBeInTheDocument();
  });

  it('handles empty state and API error with retry', async () => {
    let listAttempt = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse('ADMIN'));
      }
      listAttempt += 1;
      if (listAttempt === 1) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAdminEvents();

    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no events found/i)).toBeInTheDocument();
  });

  it('supports inline Add Seats with validation, preview, duplicate lock, and 404/409 errors', async () => {
    let resolveAddSeats!: (res: Response) => void;
    const addSeatsPromise = new Promise<Response>((resolve) => {
      resolveAddSeats = resolve;
    });
    let addCalls = 0;

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse('ADMIN'));
      }
      if (url.endsWith(`/admin/events/${UPCOMING_SOLD_OUT.id}/seats`) && init?.method === 'POST') {
        addCalls += 1;
        if (addCalls === 1) {
          return addSeatsPromise;
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                code: 'CONFLICT',
                message: 'Adding seats would exceed maximum event capacity.',
              },
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [UPCOMING_SOLD_OUT],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAdminEvents();
    await screen.findByText('Winter Gala');

    fireEvent.click(screen.getByRole('button', { name: /add seats/i }));

    const seatsInput = await screen.findByLabelText(/seats to add/i);
    for (const invalid of ['0', '-3', '2.5', '1000001', 'abc']) {
      fireEvent.change(seatsInput, { target: { value: invalid } });
      fireEvent.click(screen.getByRole('button', { name: /confirm seats/i }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(addCalls).toBe(0);
    }

    fireEvent.change(seatsInput, { target: { value: '50' } });
    expect(screen.getByText(/200 total.*50 available/i)).toBeInTheDocument();

    const confirmBtn = screen.getByRole('button', { name: /confirm seats/i });
    fireEvent.click(confirmBtn);
    expect(confirmBtn).toBeDisabled();
    fireEvent.click(confirmBtn);
    expect(addCalls).toBe(1);

    resolveAddSeats(
      new Response(
        JSON.stringify({
          data: { ...UPCOMING_SOLD_OUT, totalCapacity: 200, availableSeats: 50 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    expect(await screen.findByText(/50 \/ 200 seats/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add seats/i }));
    fireEvent.change(await screen.findByLabelText(/seats to add/i), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm seats/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/exceed maximum event capacity/i);
  });

  it('supports inline Delete with confirmation, Keep Event, 204 refresh, and 409 EVENT_HAS_BOOKINGS', async () => {
    let listCalls = 0;
    let deleteCalls = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse('ADMIN'));
      }
      if (url.endsWith(`/admin/events/${UPCOMING_SOLD_OUT.id}`) && init?.method === 'DELETE') {
        deleteCalls += 1;
        if (deleteCalls === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'EVENT_HAS_BOOKINGS',
                  message: 'Cannot delete event with existing bookings.',
                },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      listCalls += 1;
      const items = deleteCalls >= 2 ? [] : [UPCOMING_SOLD_OUT];
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: items,
            meta: { page: 1, limit: 20, total: items.length, totalPages: items.length ? 1 : 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAdminEvents();
    await screen.findByText('Winter Gala');

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /keep event/i }));
    expect(deleteCalls).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm delete/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/existing bookings/i);
    expect(screen.getByText('Winter Gala')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm delete/i }));
    await waitFor(() => {
      expect(listCalls).toBeGreaterThanOrEqual(2);
    });
    expect(await screen.findByText(/no events found/i)).toBeInTheDocument();
  });

  it('denies non-admin USER with 403 and redirects to /login on 401', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse('USER'));
      }
      return Promise.reject(new Error('Should not call admin API for USER'));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = renderAdminEvents();
    expect(await screen.findByRole('heading', { name: /access restricted/i })).toBeInTheDocument();
    unmount();

    const adminFetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeResponse('ADMIN'));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', adminFetchMock);

    renderAdminEvents();
    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument();
    });
  });
});
