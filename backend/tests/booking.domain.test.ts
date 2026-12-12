import { Prisma } from '../src/generated/prisma/client.js';
import { describe, expect, it } from 'vitest';
import {
  calculateBookingTotal,
  MAX_BOOKING_QUANTITY,
  MAX_BOOKING_TOTAL,
  toBookingDTO,
} from '../src/modules/bookings/booking.domain.js';
import type { BookingWithEventRecord } from '../src/modules/bookings/booking.repository.js';

function makeBookingRecord(
  overrides: Partial<BookingWithEventRecord> = {},
): BookingWithEventRecord {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    eventId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    quantity: 2,
    ticketPriceAtBooking: new Prisma.Decimal('49.95'),
    totalPrice: new Prisma.Decimal('99.90'),
    status: 'CONFIRMED',
    bookedAt: new Date('2027-01-10T10:00:00.000Z'),
    cancelledAt: null,
    updatedAt: new Date('2027-01-10T10:00:00.000Z'),
    event: {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      eventCode: 'EVT-100',
      name: 'Tech Summit',
      venue: 'Convention Center',
      category: 'Conference',
      dateTime: new Date('2027-06-15T14:30:00.000Z'),
    },
    ...overrides,
  };
}

describe('booking.domain', () => {
  it('exposes approved MAX_BOOKING_QUANTITY and MAX_BOOKING_TOTAL constants', () => {
    expect(MAX_BOOKING_QUANTITY).toBe(1_000_000);
    expect(MAX_BOOKING_TOTAL.toFixed(2)).toBe('99999999.99');
  });

  describe('calculateBookingTotal', () => {
    it('computes exact Prisma.Decimal multiplication up to 99,999,999.99', () => {
      const total = calculateBookingTotal(new Prisma.Decimal('49.95'), 2);
      expect(total.toFixed(2)).toBe('99.90');

      const exactMax = calculateBookingTotal(new Prisma.Decimal('99999999.99'), 1);
      expect(exactMax.toFixed(2)).toBe('99999999.99');
    });

    it('throws ConflictError BOOKING_TOTAL_EXCEEDED when total exceeds 99,999,999.99', () => {
      expect(() => calculateBookingTotal(new Prisma.Decimal('10000000.00'), 10)).toThrowError(
        expect.objectContaining({
          statusCode: 409,
          code: 'BOOKING_TOTAL_EXCEEDED',
        }),
      );
    });
  });

  describe('toBookingDTO', () => {
    it('converts Prisma.Decimal prices to JSON numbers, serializes UTC ISO dates, and keeps null cancelledAt', () => {
      const now = new Date('2027-06-15T14:29:59.000Z');
      const dto = toBookingDTO(makeBookingRecord(), now);

      expect(dto).toEqual({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        eventId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        quantity: 2,
        ticketPriceAtBooking: 49.95,
        totalPrice: 99.9,
        status: 'CONFIRMED',
        bookedAt: '2027-01-10T10:00:00.000Z',
        cancelledAt: null,
        updatedAt: '2027-01-10T10:00:00.000Z',
        canCancel: true,
        event: {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          eventCode: 'EVT-100',
          name: 'Tech Summit',
          venue: 'Convention Center',
          category: 'Conference',
          dateTime: '2027-06-15T14:30:00.000Z',
        },
      });
      expect(typeof dto.ticketPriceAtBooking).toBe('number');
      expect(typeof dto.totalPrice).toBe('number');
    });

    it('sets canCancel to false for cancelled bookings and when event dateTime <= now', () => {
      const cancelled = toBookingDTO(
        makeBookingRecord({
          status: 'CANCELLED',
          cancelledAt: new Date('2027-02-01T08:00:00.000Z'),
        }),
        new Date('2027-03-01T00:00:00.000Z'),
      );
      expect(cancelled.status).toBe('CANCELLED');
      expect(cancelled.cancelledAt).toBe('2027-02-01T08:00:00.000Z');
      expect(cancelled.canCancel).toBe(false);

      const atEventStart = toBookingDTO(makeBookingRecord(), new Date('2027-06-15T14:30:00.000Z'));
      expect(atEventStart.canCancel).toBe(false);

      const afterEventStart = toBookingDTO(
        makeBookingRecord(),
        new Date('2027-06-15T14:30:01.000Z'),
      );
      expect(afterEventStart.canCancel).toBe(false);
    });
  });
});
