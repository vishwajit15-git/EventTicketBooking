import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { EventDetailPage } from '../src/pages/EventDetailPage.js';
import type { EventDTO } from '../src/types/api.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';

const AVAILABLE_EVENT: EventDTO = {
  id: EVENT_ID,
  eventCode: 'CHAMBER-01',
  name: 'Winter Chamber Concert',
  description: 'An evening of chamber music in the main hall.',
  venue: 'Symphony Hall',
  category: 'Music',
  dateTime: '2026-12-20T19:30:00.000Z',
  ticketPrice: 45,
  totalCapacity: 200,
  availableSeats: 42,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function LoginProbe() {
  const location = useLocation();
  const state = location.state as { from?: { pathname?: string } } | null;
  return (
    <div>
      <span data-testid="pathname">{location.pathname}</span>
      <span data-testid="from">{state?.from?.pathname ?? 'none'}</span>
    </div>
  );
}

function renderDetail(path = `/events/${EVENT_ID}`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/events" element={<div data-testid="events-list">Events</div>} />
          <Route path="/login" element={<LoginProbe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('EventDetailPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('displays event details and preserves return path when unauthenticated user clicks sign in to book', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: AVAILABLE_EVENT }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Winter Chamber Concert' }),
    ).toBeInTheDocument();
    expect(screen.getByText('CHAMBER-01')).toBeInTheDocument();
    expect(screen.getByText('An evening of chamber music in the main hall.')).toBeInTheDocument();
    expect(screen.getByText('Symphony Hall')).toBeInTheDocument();
    expect(screen.getByText('Music')).toBeInTheDocument();
    expect(screen.getByText(/42 \/ 200/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /sign in to book tickets/i }));

    await waitFor(() => {
      expect(screen.getByTestId('pathname')).toHaveTextContent('/login');
    });
    expect(screen.getByTestId('from')).toHaveTextContent(`/events/${EVENT_ID}`);
  });

  it('shows sold-out state when availableSeats is 0', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: { ...AVAILABLE_EVENT, availableSeats: 0, description: null },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderDetail();

    expect(await screen.findByText(/this event is currently sold out/i)).toBeInTheDocument();
    expect(screen.getByText(/no description provided/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sign in to book/i })).not.toBeInTheDocument();
  });

  it('shows Phase 7.4 booking entry point for authenticated users without calling POST /bookings', async () => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'valid-token');
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              user: {
                id: '33333333-3333-4333-8333-333333333333',
                name: 'Jane Doe',
                email: 'jane@example.com',
                role: 'USER',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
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

    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Winter Chamber Concert' }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText(/ticket quantity/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /review booking/i })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/bookings'))).toBe(false);
  });

  it('handles invalid event IDs, 404 missing events, and API errors with retry', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderDetail('/events/not-a-uuid');
    expect(await screen.findByText(/event not found/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    cleanup();
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Event not found.' } }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: AVAILABLE_EVENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    renderDetail(`/events/${EVENT_ID}`);
    expect(await screen.findByText(/event not found/i)).toBeInTheDocument();

    cleanup();
    renderDetail(`/events/${EVENT_ID}`);
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(
      await screen.findByRole('heading', { name: 'Winter Chamber Concert' }),
    ).toBeInTheDocument();
  });

  it('clears previous event state while loading a different event route', async () => {
    const secondEventId = '44444444-4444-4444-8444-444444444444';
    let resolveSecondEvent!: (res: Response) => void;
    const secondEventPromise = new Promise<Response>((resolve) => {
      resolveSecondEvent = resolve;
    });

    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith(`/events/${secondEventId}`)) {
        return secondEventPromise;
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: AVAILABLE_EVENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={[`/events/${EVENT_ID}`]}>
        <AuthProvider>
          <Link to={`/events/${secondEventId}`}>Next Event</Link>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Winter Chamber Concert' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Next Event' }));
    expect(screen.getByText(/loading event details/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Winter Chamber Concert' }),
    ).not.toBeInTheDocument();

    resolveSecondEvent(
      new Response(
        JSON.stringify({
          data: { ...AVAILABLE_EVENT, id: secondEventId, name: 'Spring Gala' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    expect(await screen.findByRole('heading', { name: 'Spring Gala' })).toBeInTheDocument();
  });
});
