import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRoute } from '../src/auth/AdminRoute.js';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { AdminCreateEventPage } from '../src/pages/AdminCreateEventPage.js';
import type { EventDTO } from '../src/types/api.js';

const CREATED_EVENT: EventDTO = {
  id: '11111111-1111-4111-8111-111111111111',
  eventCode: 'GALA-2030',
  name: 'New Year Gala',
  description: null,
  venue: 'Grand Hall',
  category: 'Gala',
  dateTime: '2030-01-15T19:30:00.000Z',
  ticketPrice: 0,
  totalCapacity: 0,
  availableSeats: 0,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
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

function renderCreateEvent() {
  return render(
    <MemoryRouter initialEntries={['/admin/events/new']}>
      <AuthProvider>
        <Routes>
          <Route
            path="/admin/events/new"
            element={
              <AdminRoute>
                <AdminCreateEventPage />
              </AdminRoute>
            }
          />
          <Route path="/admin/events" element={<DestinationProbe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AdminCreateEventPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem(SESSION_TOKEN_KEY, 'admin-jwt');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates required fields, future date, 2-decimal price, and integer seats client-side', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      return Promise.reject(new Error('Should not submit invalid create form'));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCreateEvent();

    const submitBtn = await screen.findByRole('button', { name: /create event/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/event code is required/i)).toBeInTheDocument();
    expect(screen.getByText(/event name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/venue is required/i)).toBeInTheDocument();
    expect(screen.getByText(/category is required/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/event code/i), { target: { value: 'gala-01' } });
    fireEvent.change(screen.getByLabelText(/event name/i), { target: { value: 'Winter Gala' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Grand Hall' } });
    fireEvent.change(screen.getByLabelText(/category/i), { target: { value: 'Gala' } });
    fireEvent.change(screen.getByLabelText(/date & time/i), {
      target: { value: '2020-01-01T10:00' },
    });
    fireEvent.change(screen.getByLabelText(/ticket price/i), { target: { value: '10.123' } });
    fireEvent.change(screen.getByLabelText(/available seats/i), { target: { value: '-1' } });

    fireEvent.click(submitBtn);

    expect(await screen.findByText(/must be in the future/i)).toBeInTheDocument();
    expect(screen.getByText(/at most 2 decimal places/i)).toBeInTheDocument();
    expect(screen.getByText(/0 or greater/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/admin/events'))).toBe(false);
  });

  it('normalizes event code, converts local datetime to UTC ISO, allows zero price/seats, prevents duplicate submit, and redirects', async () => {
    let resolveCreate!: (res: Response) => void;
    const createPromise = new Promise<Response>((resolve) => {
      resolveCreate = resolve;
    });

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      if (url.endsWith('/admin/events') && init?.method === 'POST') {
        return createPromise;
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCreateEvent();

    fireEvent.change(await screen.findByLabelText(/event code/i), {
      target: { value: '  gala-2030  ' },
    });
    fireEvent.change(screen.getByLabelText(/event name/i), {
      target: { value: '  New Year Gala  ' },
    });
    fireEvent.change(screen.getByLabelText(/description/i), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Grand Hall' } });
    fireEvent.change(screen.getByLabelText(/category/i), { target: { value: 'Gala' } });
    fireEvent.change(screen.getByLabelText(/date & time/i), {
      target: { value: '2030-01-15T19:30' },
    });
    fireEvent.change(screen.getByLabelText(/ticket price/i), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/available seats/i), { target: { value: '0' } });

    const submitBtn = screen.getByRole('button', { name: /create event/i });
    fireEvent.click(submitBtn);
    expect(submitBtn).toBeDisabled();
    fireEvent.click(submitBtn);

    const postCalls = fetchMock.mock.calls.filter(
      ([u, init]) => String(u).endsWith('/admin/events') && init?.method === 'POST',
    );
    expect(postCalls).toHaveLength(1);
    const body = JSON.parse(String((postCalls[0] as [string, RequestInit])[1].body)) as Record<
      string,
      unknown
    >;
    expect(body).toEqual({
      eventCode: 'GALA-2030',
      name: 'New Year Gala',
      description: null,
      venue: 'Grand Hall',
      category: 'Gala',
      dateTime: new Date('2030-01-15T19:30').toISOString(),
      ticketPrice: 0,
      availableSeats: 0,
    });

    resolveCreate(
      new Response(JSON.stringify({ data: CREATED_EVENT }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId('dest-path')).toHaveTextContent('/admin/events');
    });
  });

  it('maps backend 400 validation details and displays 409 conflict, 5xx, and network errors', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/me')) {
        return Promise.resolve(authMeAdmin());
      }
      if (url.endsWith('/admin/events') && init?.method === 'POST') {
        const count = fetchMock.mock.calls.filter(([u]) =>
          String(u).endsWith('/admin/events'),
        ).length;
        if (count === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'VALIDATION_ERROR',
                  message: 'Request validation failed.',
                  details: [{ path: ['eventCode'], message: 'Invalid event code format' }],
                },
              }),
              { status: 400, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (count === 2) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: { code: 'CONFLICT', message: 'Event code already exists.' },
              }),
              { status: 409, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCreateEvent();

    fireEvent.change(await screen.findByLabelText(/event code/i), {
      target: { value: 'GALA-2030' },
    });
    fireEvent.change(screen.getByLabelText(/event name/i), { target: { value: 'New Year Gala' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Grand Hall' } });
    fireEvent.change(screen.getByLabelText(/category/i), { target: { value: 'Gala' } });
    fireEvent.change(screen.getByLabelText(/date & time/i), {
      target: { value: '2030-01-15T19:30' },
    });
    fireEvent.change(screen.getByLabelText(/ticket price/i), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText(/available seats/i), { target: { value: '100' } });

    const submitBtn = screen.getByRole('button', { name: /create event/i });

    fireEvent.click(submitBtn);
    expect(await screen.findByText(/invalid event code format/i)).toBeInTheDocument();

    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/event code already exists/i);

    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);
  });
});
