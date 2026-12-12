import { describe, expect, it } from 'vitest';
import {
  bookingIdParamSchema,
  createBookingSchema,
  listBookingsQuerySchema,
} from '../src/modules/bookings/booking.schema.js';

const VALID_EVENT_ID = '11111111-1111-4111-8111-111111111111';

describe('booking.schema', () => {
  describe('createBookingSchema', () => {
    it('accepts valid UUID eventId and integer quantity from 1 through 1,000,000', () => {
      expect(createBookingSchema.parse({ eventId: VALID_EVENT_ID, quantity: 1 })).toEqual({
        eventId: VALID_EVENT_ID,
        quantity: 1,
      });
      expect(createBookingSchema.parse({ eventId: VALID_EVENT_ID, quantity: 1_000_000 })).toEqual({
        eventId: VALID_EVENT_ID,
        quantity: 1_000_000,
      });
    });

    it('rejects quantity 0, negative, fractional, over maximum, and non-numeric values', () => {
      expect(createBookingSchema.safeParse({ eventId: VALID_EVENT_ID, quantity: 0 }).success).toBe(
        false,
      );
      expect(createBookingSchema.safeParse({ eventId: VALID_EVENT_ID, quantity: -2 }).success).toBe(
        false,
      );
      expect(
        createBookingSchema.safeParse({ eventId: VALID_EVENT_ID, quantity: 1.5 }).success,
      ).toBe(false);
      expect(
        createBookingSchema.safeParse({ eventId: VALID_EVENT_ID, quantity: 1_000_001 }).success,
      ).toBe(false);
      expect(
        createBookingSchema.safeParse({ eventId: VALID_EVENT_ID, quantity: '2' }).success,
      ).toBe(false);
    });

    it('rejects invalid eventId UUIDs and unknown fields', () => {
      expect(createBookingSchema.safeParse({ eventId: 'not-a-uuid', quantity: 1 }).success).toBe(
        false,
      );
      expect(
        createBookingSchema.safeParse({
          eventId: VALID_EVENT_ID,
          quantity: 1,
          userId: '22222222-2222-4222-8222-222222222222',
        }).success,
      ).toBe(false);
      expect(
        createBookingSchema.safeParse({
          eventId: VALID_EVENT_ID,
          quantity: 1,
          totalPrice: 10,
        }).success,
      ).toBe(false);
    });
  });

  describe('bookingIdParamSchema', () => {
    it('accepts valid UUID and rejects invalid booking IDs', () => {
      expect(bookingIdParamSchema.safeParse({ id: VALID_EVENT_ID }).success).toBe(true);
      expect(bookingIdParamSchema.safeParse({ id: 'invalid-uuid' }).success).toBe(false);
    });

    it('accepts valid RFC-4122 UUIDs and rejects malformed or unhyphenated UUIDs', () => {
      expect(
        bookingIdParamSchema.safeParse({ id: '550e8400-e29b-41d4-a716-446655440000' }).success,
      ).toBe(true);
      expect(
        bookingIdParamSchema.safeParse({ id: '11111111-1111-4111-8111-11111111111' }).success,
      ).toBe(false);
      expect(
        bookingIdParamSchema.safeParse({ id: '11111111111141118111111111111111' }).success,
      ).toBe(false);
    });

    it('rejects non-RFC-4122 UUID version/variant (expected Zod 4 stricter UUID validation)', () => {
      expect(
        bookingIdParamSchema.safeParse({ id: '550e8400-e29b-01d4-a716-446655440000' }).success,
      ).toBe(false);
    });
  });

  describe('listBookingsQuerySchema', () => {
    it('applies pagination defaults page=1 and limit=20', () => {
      expect(listBookingsQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
      });
    });

    it('coerces valid page/limit and rejects out-of-bounds or unknown query params', () => {
      expect(listBookingsQuerySchema.parse({ page: '2', limit: '100' })).toEqual({
        page: 2,
        limit: 100,
      });
      expect(listBookingsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
      expect(listBookingsQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
      expect(listBookingsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
      expect(listBookingsQuerySchema.safeParse({ userId: VALID_EVENT_ID }).success).toBe(false);
    });
  });
});
