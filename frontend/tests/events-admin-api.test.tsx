import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/api/client.js';
import {
  addAdminEventSeats,
  createAdminEvent,
  deleteAdminEvent,
  listAdminEvents,
  updateAdminEvent,
} from '../src/api/events.api.js';
import type { EventDTO } from '../src/types/api.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';

const SAMPLE_EVENT: EventDTO = {
  id: EVENT_ID,
  eventCode: 'CONCERT-01',
  name: 'Winter Chamber Concert',
  description: 'An evening of chamber music.',
  venue: 'Symphony Hall',
  category: 'Music',
  dateTime: '2027-03-15T19:30:00.000Z',
  ticketPrice: 750,
  totalCapacity: 200,
  availableSeats: 120,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('admin events.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('listAdminEvents forwards query params, Bearer token, and AbortSignal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [SAMPLE_EVENT],
          meta: { page: 2, limit: 20, total: 25, totalPages: 2 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const listFn = listAdminEvents as (
      token: string,
      filters?: { page?: number; limit?: number },
      onUnauthorized?: () => void,
      signal?: AbortSignal,
    ) => ReturnType<typeof listAdminEvents>;

    const result = await listFn('admin-jwt', { page: 2, limit: 20 }, undefined, controller.signal);

    expect(result.data).toEqual([SAMPLE_EVENT]);
    expect(result.meta).toEqual({ page: 2, limit: 20, total: 25, totalPages: 2 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/api/v1/admin/events?page=2&limit=20');
    expect(init.method).toBe('GET');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer admin-jwt');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
  });

  it('createAdminEvent sends POST /admin/events with Bearer token and returns { data }', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: SAMPLE_EVENT }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const payload = {
      eventCode: 'CONCERT-01',
      name: 'Winter Chamber Concert',
      description: 'An evening of chamber music.',
      venue: 'Symphony Hall',
      category: 'Music',
      dateTime: '2027-03-15T19:30:00.000Z',
      ticketPrice: 750,
      availableSeats: 200,
    };

    const result = await createAdminEvent('admin-jwt', payload);
    expect(result).toEqual({ data: SAMPLE_EVENT });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/api/v1/admin/events');
    expect(init.method).toBe('POST');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer admin-jwt');
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it('updateAdminEvent sends PUT /admin/events/:id with full replacement payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: SAMPLE_EVENT }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const payload = {
      eventCode: 'CONCERT-01',
      name: 'Winter Chamber Concert',
      description: null,
      venue: 'Symphony Hall',
      category: 'Music',
      dateTime: '2027-03-15T19:30:00.000Z',
      ticketPrice: 750,
    };

    const result = await updateAdminEvent('admin-jwt', EVENT_ID, payload);
    expect(result).toEqual({ data: SAMPLE_EVENT });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/admin/events/${EVENT_ID}`);
    expect(init.method).toBe('PUT');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer admin-jwt');
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it('addAdminEventSeats sends POST /admin/events/:id/seats', async () => {
    const updated = { ...SAMPLE_EVENT, totalCapacity: 250, availableSeats: 170 };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: updated }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await addAdminEventSeats('admin-jwt', EVENT_ID, 50);
    expect(result).toEqual({ data: updated });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/admin/events/${EVENT_ID}/seats`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ seatsToAdd: 50 });
  });

  it('deleteAdminEvent handles 204 No Content and invokes onUnauthorized on 401', async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(deleteAdminEvent('admin-jwt', EVENT_ID, onUnauthorized)).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/admin/events/${EVENT_ID}`);
    expect(init.method).toBe('DELETE');

    await expect(deleteAdminEvent('expired-jwt', EVENT_ID, onUnauthorized)).rejects.toThrow(
      ApiClientError,
    );
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
