import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoute } from '../src/auth/AdminRoute.js';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AdminEditEventPage } from '../src/pages/AdminEditEventPage.js';
import type { EventDTO } from '../src/types/api.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';

const UPCOMING_EVENT: EventDTO = {
  id: EVENT_ID,
  eventCode: 'CHAMBER-01',
  name: 'Winter Chamber Concert',
  description: null,
  venue: 'Symphony Hall',
  category: 'Music',
  dateTime: '2030-12-20T19:30:00.000Z',
  ticketPrice: 750,
  totalCapacity: 200,
  availableSeats: 120,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const STARTED_EVENT: EventDTO = {
  ...UPCOMING_EVENT,
  dateTime: '2020-01-01T10:00:00.000Z',
};

function authMeAdmin() {
  return new Response(
    JSON.stringify({
      user: {
        id: '99999999-9999-4999-8999-999999999999',
        name: 'Admin',
        email: 'admin@example.com',
        role: 'ADMIN',
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function DestinationProbe() {
  const location = useLocation();
  return <div data-testid="dest-path">{location.pathname}</div>;
}

function renderEditEvent(entry = `/admin/events/${EVENT_ID}/edit`) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <Routes>
          <Route
            path="/admin/events/:id/edit"
            element={
              <AdminRoute>
                <AdminEditEventPage />
              </AdminRoute>
            }
          />
          <Route path="/admin/events" element={<DestinationProbe />} />
          <Route path="/login" element={<div data-testid="login-page">Login</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AdminEditEventPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('does not call API for invalid event UUID', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditEvent('/admin/events/not-a-uuid/edit');

    expect(await screen.findByText(/event not found/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/events/'))).toBe(false);
  });

  it('pre-fills all editable fields (null description as empty), submits PUT full replacement without capacity fields, and redirects', async () => {
    let resolveUpdate!: (res: Response) => void;
    const updatePromise = new Promise<Response>((resolve) => {
      resolveUpdate = resolve;
    });

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      if (url.endsWith(`/events/${EVENT_ID}`) && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(JSON.stringify({ data: UPCOMING_EVENT }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'PUT') {
        return updatePromise;
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditEvent();

    expect(await screen.findByLabelText(/event code/i)).toHaveValue('CHAMBER-01');
    expect(screen.getByLabelText(/event name/i)).toHaveValue('Winter Chamber Concert');
    expect(screen.getByLabelText(/description/i)).toHaveValue('');
    expect(screen.getByLabelText(/venue/i)).toHaveValue('Symphony Hall');
    expect(screen.getByLabelText(/category/i)).toHaveValue('Music');
    expect(screen.getByLabelText(/ticket price/i)).toHaveValue(750);

    fireEvent.change(screen.getByLabelText(/event name/i), {
      target: { value: 'Winter Chamber Concert II' },
    });
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: '   ' } });

    const submitBtn = screen.getByRole('button', { name: /save changes/i });
    fireEvent.click(submitBtn);
    expect(submitBtn).toBeDisabled();
    fireEvent.click(submitBtn);

    const putCalls = fetchMock.mock.calls.filter(
      ([u, init]) => String(u).endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'PUT',
    );
    expect(putCalls).toHaveLength(1);
    const body = JSON.parse(String((putCalls[0] as [string, RequestInit])[1].body)) as Record<
      string,
      unknown
    >;
    expect(body).toEqual({
      eventCode: 'CHAMBER-01',
      name: 'Winter Chamber Concert II',
      description: null,
      venue: 'Symphony Hall',
      category: 'Music',
      dateTime: UPCOMING_EVENT.dateTime,
      ticketPrice: 750,
    });
    expect(body).not.toHaveProperty('availableSeats');
    expect(body).not.toHaveProperty('totalCapacity');

    resolveUpdate(
      new Response(
        JSON.stringify({ data: { ...UPCOMING_EVENT, name: 'Winter Chamber Concert II' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId('dest-path')).toHaveTextContent('/admin/events');
    });
  });

  it('blocks editing when fetched event has already started and handles 404/network retry', async () => {
    let getAttempt = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      getAttempt += 1;
      if (getAttempt === 1) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      if (getAttempt === 2) {
        return Promise.resolve(
          new Response(JSON.stringify({ data: STARTED_EVENT }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Event not found.' } }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditEvent();
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already started/i);
    expect(screen.getByRole('button', { name: /save changes/i })).toBeDisabled();
    cleanup();

    renderEditEvent();
    expect(await screen.findByText(/event not found/i)).toBeInTheDocument();
  });

  it('handles 409 EVENT_ALREADY_STARTED, 409 duplicate code, and 401 session cleanup on submit', async () => {
    let putAttempts = 0;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      if (url.endsWith(`/events/${EVENT_ID}`) && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(JSON.stringify({ data: UPCOMING_EVENT }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      if (url.endsWith(`/admin/events/${EVENT_ID}`) && init?.method === 'PUT') {
        putAttempts += 1;
        if (putAttempts === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'EVENT_ALREADY_STARTED',
                  message: 'Cannot update an event that has already started.',
                },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (putAttempts === 2) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: { code: 'CONFLICT', message: 'Event code already exists.' },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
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
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderEditEvent();
    const saveBtn = await screen.findByRole('button', { name: /save changes/i });

    fireEvent.click(saveBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/already started/i);

    fireEvent.click(saveBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/event code already exists/i);

    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument();
    });
  });
});
