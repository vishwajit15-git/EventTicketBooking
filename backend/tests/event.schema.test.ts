import { describe, expect, it } from 'vitest';
import {
  addSeatsSchema,
  adminListEventsQuerySchema,
  createEventSchema,
  eventIdParamSchema,
  listEventsQuerySchema,
  updateEventSchema,
} from '../src/modules/events/event.schema.js';

const VALID_CREATE_PAYLOAD = {
  eventCode: '  evt-2027-01  ',
  name: '  Jazz Night  ',
  description: '  Live acoustic jazz  ',
  venue: '  Blue Note Hall  ',
  category: '  Music  ',
  dateTime: '2027-08-20T19:30:00Z',
  ticketPrice: 75.5,
  availableSeats: 200,
};

describe('event.schema', () => {
  describe('createEventSchema', () => {
    it('accepts valid payload, trims strings, and normalizes eventCode to uppercase', () => {
      const parsed = createEventSchema.parse(VALID_CREATE_PAYLOAD);

      expect(parsed.eventCode).toBe('EVT-2027-01');
      expect(parsed.name).toBe('Jazz Night');
      expect(parsed.description).toBe('Live acoustic jazz');
      expect(parsed.venue).toBe('Blue Note Hall');
      expect(parsed.category).toBe('Music');
      expect(parsed.dateTime).toBeInstanceOf(Date);
      expect(parsed.ticketPrice).toBe(75.5);
      expect(parsed.availableSeats).toBe(200);
    });

    it('accepts optional or null description and zero price/capacity', () => {
      const withoutDescription = createEventSchema.parse({
        eventCode: 'FREE-01',
        name: 'Open House',
        venue: 'Main Lobby',
        category: 'Community',
        dateTime: '2027-09-01T10:00:00+05:30',
        ticketPrice: 0,
        availableSeats: 0,
      });
      expect(withoutDescription.description).toBeUndefined();
      expect(withoutDescription.ticketPrice).toBe(0);
      expect(withoutDescription.availableSeats).toBe(0);

      const withNullDescription = createEventSchema.parse({
        ...VALID_CREATE_PAYLOAD,
        description: null,
      });
      expect(withNullDescription.description).toBeNull();
    });

    it('enforces max length limits for eventCode (50), name (200), venue (200), and category (100)', () => {
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, eventCode: 'A'.repeat(50) }).success,
      ).toBe(true);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, eventCode: 'A'.repeat(51) }).success,
      ).toBe(false);

      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, name: 'N'.repeat(200) }).success,
      ).toBe(true);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, name: 'N'.repeat(201) }).success,
      ).toBe(false);

      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, venue: 'V'.repeat(200) }).success,
      ).toBe(true);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, venue: 'V'.repeat(201) }).success,
      ).toBe(false);

      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, category: 'C'.repeat(100) }).success,
      ).toBe(true);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, category: 'C'.repeat(101) }).success,
      ).toBe(false);
    });

    it('rejects blank and whitespace-only required string fields', () => {
      for (const field of ['eventCode', 'name', 'venue', 'category'] as const) {
        expect(
          createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, [field]: '   ' }).success,
        ).toBe(false);
      }
    });

    it('requires an explicit timezone in dateTime', () => {
      expect(
        createEventSchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          dateTime: '2027-08-20T19:30:00',
        }).success,
      ).toBe(false);

      expect(
        createEventSchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          dateTime: '2027-08-20T19:30:00-04:00',
        }).success,
      ).toBe(true);
    });

    it('rejects negative ticketPrice and more than two decimal places', () => {
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, ticketPrice: -0.01 }).success,
      ).toBe(false);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, ticketPrice: 12.345 }).success,
      ).toBe(false);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, ticketPrice: 12.34 }).success,
      ).toBe(true);
    });

    it('rejects string, NaN, and Infinity ticketPrice with distinct finite-number error from negative and decimal errors', () => {
      for (const invalidTypePrice of [
        '75.50',
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        const result = createEventSchema.safeParse({
          ...VALID_CREATE_PAYLOAD,
          ticketPrice: invalidTypePrice,
        });
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0]?.code).toBe('invalid_type');
          expect(result.error.issues[0]?.message).toBe('ticketPrice must be a finite number');
        }
      }

      const negativeResult = createEventSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        ticketPrice: -0.01,
      });
      expect(negativeResult.success).toBe(false);
      if (!negativeResult.success) {
        expect(negativeResult.error.issues[0]?.code).toBe('too_small');
        expect(negativeResult.error.issues[0]?.message).toBe('ticketPrice must be non-negative');
      }

      const precisionResult = createEventSchema.safeParse({
        ...VALID_CREATE_PAYLOAD,
        ticketPrice: 12.345,
      });
      expect(precisionResult.success).toBe(false);
      if (!precisionResult.success) {
        expect(precisionResult.error.issues[0]?.code).toBe('custom');
        expect(precisionResult.error.issues[0]?.message).toBe(
          'ticketPrice must have at most 2 decimal places',
        );
      }
    });

    it('rejects invalid or fractional availableSeats', () => {
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, availableSeats: -1 }).success,
      ).toBe(false);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, availableSeats: 10.5 }).success,
      ).toBe(false);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, availableSeats: '10' }).success,
      ).toBe(false);
    });

    it('rejects unknown fields including totalCapacity', () => {
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, totalCapacity: 200 }).success,
      ).toBe(false);
      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, extraField: 'nope' }).success,
      ).toBe(false);
    });

    it('accepts explicit timezone offsets and preserves omitted vs null description', () => {
      const payloadWithoutDesc = {
        ...VALID_CREATE_PAYLOAD,
        dateTime: '2027-09-01T19:30:00+05:30',
      } as Record<string, unknown>;
      delete payloadWithoutDesc.description;

      const withOffset = createEventSchema.parse(payloadWithoutDesc);
      expect(withOffset.dateTime.toISOString()).toBe('2027-09-01T14:00:00.000Z');
      expect(withOffset.description).toBeUndefined();

      const withNullDesc = createEventSchema.parse({
        ...VALID_CREATE_PAYLOAD,
        description: null,
      });
      expect(withNullDesc.description).toBeNull();

      expect(
        createEventSchema.safeParse({ ...VALID_CREATE_PAYLOAD, dateTime: '2027-09-01T19:30:00' })
          .success,
      ).toBe(false);
    });
  });

  describe('updateEventSchema', () => {
    const validUpdate = {
      eventCode: 'evt-updated',
      name: 'Updated Name',
      description: null,
      venue: 'Updated Venue',
      category: 'Theater',
      dateTime: '2027-10-01T20:00:00Z',
      ticketPrice: 120,
    };

    it('accepts valid metadata update including null description', () => {
      const parsed = updateEventSchema.parse(validUpdate);
      expect(parsed.eventCode).toBe('EVT-UPDATED');
      expect(parsed.description).toBeNull();
    });

    it('requires every mutable field including description (rejecting omitted fields)', () => {
      for (const field of [
        'eventCode',
        'name',
        'description',
        'venue',
        'category',
        'dateTime',
        'ticketPrice',
      ] as const) {
        const payload = { ...validUpdate } as Record<string, unknown>;
        delete payload[field];
        expect(updateEventSchema.safeParse(payload).success).toBe(false);
      }
    });

    it('rejects blank required strings, missing timezone, negative or >2-decimal price', () => {
      for (const field of ['eventCode', 'name', 'venue', 'category'] as const) {
        expect(updateEventSchema.safeParse({ ...validUpdate, [field]: '   ' }).success).toBe(false);
      }

      expect(
        updateEventSchema.safeParse({ ...validUpdate, dateTime: '2027-10-01T20:00:00' }).success,
      ).toBe(false);
      expect(updateEventSchema.safeParse({ ...validUpdate, ticketPrice: -1 }).success).toBe(false);
      expect(updateEventSchema.safeParse({ ...validUpdate, ticketPrice: 10.123 }).success).toBe(
        false,
      );
    });

    it('rejects totalCapacity, availableSeats, and unknown fields', () => {
      expect(updateEventSchema.safeParse({ ...validUpdate, totalCapacity: 300 }).success).toBe(
        false,
      );
      expect(updateEventSchema.safeParse({ ...validUpdate, availableSeats: 300 }).success).toBe(
        false,
      );
      expect(updateEventSchema.safeParse({ ...validUpdate, unknown: true }).success).toBe(false);
    });
  });

  describe('addSeatsSchema', () => {
    it('accepts positive integer seatsToAdd within bounds', () => {
      expect(addSeatsSchema.parse({ seatsToAdd: 1 }).seatsToAdd).toBe(1);
      expect(addSeatsSchema.parse({ seatsToAdd: 1_000_000 }).seatsToAdd).toBe(1_000_000);
    });

    it('rejects zero, negative, fractional, oversized, and unknown fields', () => {
      expect(addSeatsSchema.safeParse({ seatsToAdd: 0 }).success).toBe(false);
      expect(addSeatsSchema.safeParse({ seatsToAdd: -5 }).success).toBe(false);
      expect(addSeatsSchema.safeParse({ seatsToAdd: 2.5 }).success).toBe(false);
      expect(addSeatsSchema.safeParse({ seatsToAdd: 1_000_001 }).success).toBe(false);
      expect(addSeatsSchema.safeParse({ seatsToAdd: 5, extra: 1 }).success).toBe(false);
    });
  });

  describe('listEventsQuerySchema & adminListEventsQuerySchema', () => {
    it('applies default pagination page=1 and limit=20', () => {
      const publicParsed = listEventsQuerySchema.parse({});
      expect(publicParsed.page).toBe(1);
      expect(publicParsed.limit).toBe(20);

      const adminParsed = adminListEventsQuerySchema.parse({});
      expect(adminParsed.page).toBe(1);
      expect(adminParsed.limit).toBe(20);
    });

    it('coerces valid query params and enforces limit<=100 and page>=1', () => {
      const parsed = listEventsQuerySchema.parse({
        name: '  jazz ',
        venue: ' hall ',
        category: ' music ',
        startDate: '2027-01-01T00:00:00Z',
        endDate: '2027-12-31T23:59:59Z',
        minPrice: '10.50',
        maxPrice: '100',
        page: '2',
        limit: '100',
      });

      expect(parsed.name).toBe('jazz');
      expect(parsed.venue).toBe('hall');
      expect(parsed.category).toBe('music');
      expect(parsed.minPrice).toBe(10.5);
      expect(parsed.maxPrice).toBe(100);
      expect(parsed.page).toBe(2);
      expect(parsed.limit).toBe(100);

      expect(listEventsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
      expect(listEventsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    });

    it('rejects inverted date and price ranges and unknown query parameters', () => {
      expect(
        listEventsQuerySchema.safeParse({
          startDate: '2027-06-01T00:00:00Z',
          endDate: '2027-05-01T00:00:00Z',
        }).success,
      ).toBe(false);

      expect(
        listEventsQuerySchema.safeParse({
          minPrice: '50',
          maxPrice: '10',
        }).success,
      ).toBe(false);

      expect(listEventsQuerySchema.safeParse({ unknownParam: 'x' }).success).toBe(false);
    });
  });

  describe('eventIdParamSchema', () => {
    it('accepts valid UUIDs and rejects invalid IDs', () => {
      expect(
        eventIdParamSchema.safeParse({ id: '11111111-1111-4111-8111-111111111111' }).success,
      ).toBe(true);
      expect(eventIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
    });
  });
});
