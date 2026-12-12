import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_TOKEN_KEY } from '../src/auth/auth-storage.js';
import { AuthProvider } from '../src/auth/AuthContext.js';
import { LoginPage } from '../src/pages/LoginPage.js';

function createLoginResponse() {
  return {
    token: 'jwt-token-123',
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Jane Doe',
      email: 'jane@example.com',
      role: 'USER',
    },
  };
}

function createSuccessResponse() {
  return new Response(JSON.stringify(createLoginResponse()), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function DestinationProbe() {
  const location = useLocation();

  return <div data-testid="dest">{`${location.pathname}${location.search}${location.hash}`}</div>;
}

function renderLogin(initialState?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state: initialState }]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/events" element={<DestinationProbe />} />
          <Route path="/events/:id" element={<DestinationProbe />} />
          <Route path="/my-bookings" element={<DestinationProbe />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function submitValidCredentials() {
  fireEvent.change(screen.getByLabelText(/email/i), {
    target: { value: 'jane@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: 'password123' },
  });
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
}

describe('LoginPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows registration success banner and pre-fills email from navigation state', () => {
    renderLogin({ registered: true, email: 'jane@example.com' });

    expect(screen.getByRole('status')).toHaveTextContent(/account created/i);
    expect(screen.getByLabelText(/email/i)).toHaveValue('jane@example.com');
  });

  it('validates email and password client-side before calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderLogin();

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'invalid' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('logs in, preserves password whitespace, stores token, and restores intended destination', async () => {
    const fetchMock = vi.fn().mockResolvedValue(createSuccessResponse());
    vi.stubGlobal('fetch', fetchMock);

    renderLogin({
      from: {
        pathname: '/events/22222222-2222-4222-8222-222222222222',
        search: '?ref=detail',
        hash: '#tickets',
      },
    });

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'Jane@Example.com' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: '  secret123  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByTestId('dest')).toHaveTextContent(
        '/events/22222222-2222-4222-8222-222222222222?ref=detail#tickets',
      );
    });

    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('jwt-token-123');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({
      email: 'jane@example.com',
      password: '  secret123  ',
    });
  });

  it.each([
    ['protocol-relative URL', '//evil.example'],
    ['absolute external URL', 'https://evil.example'],
    ['login route with query', '/login?next=events'],
    ['registration route with hash', '/register#form'],
    ['backslash path', '\\\\evil.example'],
  ])('rejects unsafe redirect destination: %s', async (_description, destination) => {
    const fetchMock = vi.fn().mockResolvedValue(createSuccessResponse());
    vi.stubGlobal('fetch', fetchMock);

    renderLogin({ from: destination });

    await submitValidCredentials();

    await waitFor(() => {
      expect(screen.getByTestId('dest')).toHaveTextContent('/events');
    });

    expect(sessionStorage.getItem(SESSION_TOKEN_KEY)).toBe('jwt-token-123');
  });

  it('displays invalid credentials, rate limit, server, network, and storage errors visibly', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'RATE_LIMIT_EXCEEDED',
              message: 'Too many requests. Please try again later.',
            },
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 'INTERNAL_SERVER_ERROR', message: 'boom' } }),
          { status: 500, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(createSuccessResponse());

    vi.stubGlobal('fetch', fetchMock);

    renderLogin();

    await submitValidCredentials();
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid email or password/i);

    await submitValidCredentials();
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many requests/i);

    await submitValidCredentials();
    expect(await screen.findByRole('alert')).toHaveTextContent(/unexpected server error/i);

    await submitValidCredentials();
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });

    await submitValidCredentials();
    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to persist/i);
  });
});
