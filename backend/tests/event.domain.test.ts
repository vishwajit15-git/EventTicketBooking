import { Prisma } from '../src/generated/prisma/client.js';
import { describe, expect, it } from 'vitest';
import {
  ensureFutureEventDate,
  normalizeEventCode,
  toEventDTO,
  validateEventFilterRanges,
} from '../src/modules/events/event.domain.js';
import type { Clock } from '../src/shared/clock/clock.js';
import { ValidationError } from '../src/shared/errors/app-error.js';

describe('event.domain', () => {
  describe('normalizeEventCode', () => {
    it('trims surrounding whitespace and converts to uppercase', () => {
      expect(normalizeEventCode('  evt-2027-rock  ')).toBe('EVT-2027-ROCK');
      expect(normalizeEventCode('\tConcert_01\n')).toBe('CONCERT_01');
    });
  });

  describe('toEventDTO', () => {
    it('maps Prisma Decimal ticketPrice to JSON number and serializes dates as ISO UTC strings', () => {
      const dto = toEventDTO({
        id: '11111111-1111-4111-8111-111111111111',
        eventCode: 'EVT-100',
        name: 'Tech Summit',
        description: 'Annual conference',
        venue: 'Convention Center',
        category: 'Conference',
        dateTime: new Date('2027-06-15T14:30:00.000Z'),
        ticketPrice: new Prisma.Decimal('49.95'),
        totalCapacity: 500,
        availableSeats: 420,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-02T12:00:00.000Z'),
      });

      expect(dto).toEqual({
        id: '11111111-1111-4111-8111-111111111111',
        eventCode: 'EVT-100',
        name: 'Tech Summit',
        description: 'Annual conference',
        venue: 'Convention Center',
        category: 'Conference',
        dateTime: '2027-06-15T14:30:00.000Z',
        ticketPrice: 49.95,
        totalCapacity: 500,
        availableSeats: 420,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-02T12:00:00.000Z',
      });
      expect(typeof dto.ticketPrice).toBe('number');
    });

    it('preserves null description', () => {
      const dto = toEventDTO({
        id: '22222222-2222-4222-8222-222222222222',
        eventCode: 'EVT-FREE',
        name: 'Community Meetup',
        description: null,
        venue: 'City Hall',
        category: 'Meetup',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: new Prisma.Decimal('0.00'),
        totalCapacity: 100,
        availableSeats: 100,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      });

      expect(dto.description).toBeNull();
      expect(dto.ticketPrice).toBe(0);
    });
  });

  describe('ensureFutureEventDate', () => {
    const fixedClock: Clock = {
      now: () => new Date('2027-01-01T12:00:00.000Z'),
    };

    it('accepts a date strictly in the future relative to the injected clock', () => {
      expect(() =>
        ensureFutureEventDate(new Date('2027-01-01T12:00:01.000Z'), fixedClock.now()),
      ).not.toThrow();
    });

    it('rejects a date equal to the current clock time with ValidationError', () => {
      expect(() =>
        ensureFutureEventDate(new Date('2027-01-01T12:00:00.000Z'), fixedClock.now()),
      ).toThrow(ValidationError);
    });

    it('rejects a date in the past relative to the injected clock with ValidationError', () => {
      expect(() =>
        ensureFutureEventDate(new Date('2027-01-01T11:59:59.000Z'), fixedClock.now()),
      ).toThrow(ValidationError);
    });
  });

  describe('validateEventFilterRanges', () => {
    it('accepts valid inclusive date and price ranges including equal boundaries', () => {
      expect(() =>
        validateEventFilterRanges({
          startDate: new Date('2027-05-01T00:00:00.000Z'),
          endDate: new Date('2027-05-01T00:00:00.000Z'),
          minPrice: 25,
          maxPrice: 25,
        }),
      ).not.toThrow();

      expect(() =>
        validateEventFilterRanges({
          startDate: new Date('2027-05-01T00:00:00.000Z'),
          endDate: new Date('2027-05-31T23:59:59.000Z'),
          minPrice: 10,
          maxPrice: 100,
        }),
      ).not.toThrow();
    });

    it('rejects inverted date range with ValidationError', () => {
      expect(() =>
        validateEventFilterRanges({
          startDate: new Date('2027-06-01T00:00:00.000Z'),
          endDate: new Date('2027-05-01T00:00:00.000Z'),
        }),
      ).toThrow(ValidationError);
    });

    it('rejects inverted price range with ValidationError', () => {
      expect(() =>
        validateEventFilterRanges({
          minPrice: 100,
          maxPrice: 50,
        }),
      ).toThrow(ValidationError);
    });
  });
});
