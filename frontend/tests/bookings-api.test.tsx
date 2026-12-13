import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelBooking,
  createBooking,
  getBookingById,
  listMyBookings,
} from '../src/api/bookings.api.js';
import { ApiClientError } from '../src/api/client.js';
import type { BookingDTO } from '../src/types/api.js';

const EVENT_ID = '11111111-1111-4111-8111-111111111111';
const BOOKING_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

const SAMPLE_BOOKING: BookingDTO = {
  id: BOOKING_ID,
  userId: USER_ID,
  eventId: EVENT_ID,
  quantity: 2,
  ticketPriceAtBooking: 750,
  totalPrice: 1500,
  status: 'CONFIRMED',
  bookedAt: '2026-12-10T10:00:00.000Z',
  cancelledAt: null,
  updatedAt: '2026-12-10T10:00:00.000Z',
  canCancel: true,
  event: {
    id: EVENT_ID,
    eventCode: 'CONCERT-01',
    name: 'Winter Chamber Concert',
    venue: 'Symphony Hall',
    category: 'Music',
    dateTime: '2026-12-20T19:30:00.000Z',
  },
};

describe('bookings.api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('createBooking sends POST /bookings with Bearer token and returns { data }', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: SAMPLE_BOOKING }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await createBooking('jwt-token', { eventId: EVENT_ID, quantity: 2 });

    expect(result).toEqual({ data: SAMPLE_BOOKING });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/api/v1/bookings');
    expect(init.method).toBe('POST');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer jwt-token');
    expect(JSON.parse(String(init.body))).toEqual({ eventId: EVENT_ID, quantity: 2 });
  });

  it('listMyBookings forwards pagination params, Bearer token, and AbortSignal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [SAMPLE_BOOKING],
          meta: { page: 2, limit: 10, total: 15, totalPages: 2 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const listFn = listMyBookings as (
      token: string,
      params?: { page?: number; limit?: number },
      onUnauthorized?: () => void,
      signal?: AbortSignal,
    ) => ReturnType<typeof listMyBookings>;

    const result = await listFn('jwt-token', { page: 2, limit: 10 }, undefined, controller.signal);

    expect(result.data).toEqual([SAMPLE_BOOKING]);
    expect(result.meta).toEqual({ page: 2, limit: 10, total: 15, totalPages: 2 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/api/v1/bookings?page=2&limit=10');
    expect(init.method).toBe('GET');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer jwt-token');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
  });

  it('getBookingById forwards Bearer token and AbortSignal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: SAMPLE_BOOKING }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const getFn = getBookingById as (
      token: string,
      id: string,
      onUnauthorized?: () => void,
      signal?: AbortSignal,
    ) => ReturnType<typeof getBookingById>;

    const result = await getFn('jwt-token', BOOKING_ID, undefined, controller.signal);

    expect(result).toEqual({ data: SAMPLE_BOOKING });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/bookings/${BOOKING_ID}`);
    expect(init.method).toBe('GET');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer jwt-token');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
  });

  it('cancelBooking sends POST /bookings/:id/cancel with Bearer token', async () => {
    const cancelledBooking: BookingDTO = {
      ...SAMPLE_BOOKING,
      status: 'CANCELLED',
      cancelledAt: '2026-12-11T10:00:00.000Z',
      canCancel: false,
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: cancelledBooking }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await cancelBooking('jwt-token', BOOKING_ID);

    expect(result).toEqual({ data: cancelledBooking });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/bookings/${BOOKING_ID}/cancel`);
    expect(init.method).toBe('POST');
    expect((init.headers as Headers).get('Authorization')).toBe('Bearer jwt-token');
  });

  it('invokes onUnauthorized on 401 and propagates ApiClientError details', async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(listMyBookings('expired-token', { page: 1 }, onUnauthorized)).rejects.toThrow(
      ApiClientError,
    );
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
