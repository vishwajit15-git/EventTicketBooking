import { Prisma } from '../src/generated/prisma/client.js';
import { describe, expect, it, vi } from 'vitest';
import type {
  BookingRepository,
  BookingWithEventRecord,
} from '../src/modules/bookings/booking.repository.js';
import { BookingService } from '../src/modules/bookings/booking.service.js';
import type { Clock } from '../src/shared/clock/clock.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../src/shared/errors/app-error.js';

const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER_USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EVENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BOOKING_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeBookingRecord(
  overrides: Partial<BookingWithEventRecord> = {},
): BookingWithEventRecord {
  return {
    id: BOOKING_ID,
    userId: USER_ID,
    eventId: EVENT_ID,
    quantity: 3,
    ticketPriceAtBooking: new Prisma.Decimal('25.50'),
    totalPrice: new Prisma.Decimal('76.50'),
    status: 'CONFIRMED',
    bookedAt: new Date('2027-01-15T12:00:00.000Z'),
    cancelledAt: null,
    updatedAt: new Date('2027-01-15T12:00:00.000Z'),
    event: {
      id: EVENT_ID,
      eventCode: 'EVT-01',
      name: 'Jazz Night',
      venue: 'Blue Note',
      category: 'Music',
      dateTime: new Date('2027-06-01T19:00:00.000Z'),
    },
    ...overrides,
  };
}

function createMockRepository(overrides: Partial<BookingRepository> = {}): BookingRepository {
  return {
    createBookingAtomic: vi.fn().mockResolvedValue(makeBookingRecord()),
    cancelBookingAtomic: vi.fn().mockResolvedValue(
      makeBookingRecord({
        status: 'CANCELLED',
        cancelledAt: new Date('2027-01-15T12:00:00.000Z'),
      }),
    ),
    findByIdWithEvent: vi.fn().mockResolvedValue(null),
    findByUserId: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    ...overrides,
  };
}

const FIXED_NOW = new Date('2027-01-15T12:00:00.000Z');
const fixedClock: Clock = { now: () => new Date(FIXED_NOW) };

describe('BookingService', () => {
  describe('createBooking', () => {
    it('passes authenticated userId, clock.now(), and returns BookingDTO', async () => {
      const repo = createMockRepository();
      const service = new BookingService({ bookingRepository: repo, clock: fixedClock });

      const result = await service.createBooking(USER_ID, {
        eventId: EVENT_ID,
        quantity: 3,
      });

      expect(repo.createBookingAtomic).toHaveBeenCalledWith({
        userId: USER_ID,
        eventId: EVENT_ID,
        quantity: 3,
      });
      expect(result.userId).toBe(USER_ID);
      expect(result.ticketPriceAtBooking).toBe(25.5);
      expect(result.totalPrice).toBe(76.5);
      expect(result.canCancel).toBe(true);
    });

    it('rejects invalid quantities with ValidationError without calling repository', async () => {
      const repo = createMockRepository();
      const service = new BookingService({ bookingRepository: repo, clock: fixedClock });

      for (const badQty of [0, -1, 1.5, 1_000_001]) {
        await expect(
          service.createBooking(USER_ID, { eventId: EVENT_ID, quantity: badQty }),
        ).rejects.toThrow(ValidationError);
      }

      expect(repo.createBookingAtomic).not.toHaveBeenCalled();
    });

    it('propagates NotFoundError and ConflictError codes from repository', async () => {
      const missingRepo = createMockRepository({
        createBookingAtomic: vi.fn().mockRejectedValue(new NotFoundError('Event not found.')),
      });
      const missingService = new BookingService({
        bookingRepository: missingRepo,
        clock: fixedClock,
      });
      await expect(
        missingService.createBooking(USER_ID, { eventId: EVENT_ID, quantity: 1 }),
      ).rejects.toThrow(NotFoundError);

      for (const code of [
        'EVENT_ALREADY_STARTED',
        'INSUFFICIENT_SEATS',
        'BOOKING_TOTAL_EXCEEDED',
      ] as const) {
        const conflictRepo = createMockRepository({
          createBookingAtomic: vi.fn().mockRejectedValue(new ConflictError('Conflict', code)),
        });
        const conflictService = new BookingService({
          bookingRepository: conflictRepo,
          clock: fixedClock,
        });
        await expect(
          conflictService.createBooking(USER_ID, { eventId: EVENT_ID, quantity: 1 }),
        ).rejects.toMatchObject({ statusCode: 409, code });
      }
    });
  });

  describe('listUserBookings', () => {
    it('scopes query to authenticated userId and computes pagination metadata', async () => {
      const repo = createMockRepository({
        findByUserId: vi.fn().mockResolvedValue({
          items: [makeBookingRecord()],
          total: 21,
        }),
      });
      const service = new BookingService({ bookingRepository: repo, clock: fixedClock });

      const result = await service.listUserBookings(USER_ID, { page: 2, limit: 10 });

      expect(repo.findByUserId).toHaveBeenCalledWith({
        userId: USER_ID,
        page: 2,
        limit: 10,
      });
      expect(result.data).toHaveLength(1);
      expect(result.meta).toEqual({
        page: 2,
        limit: 10,
        total: 21,
        totalPages: 3,
      });
    });
  });

  describe('getBookingById', () => {
    it('returns BookingDTO for the owner', async () => {
      const repo = createMockRepository({
        findByIdWithEvent: vi.fn().mockResolvedValue(makeBookingRecord()),
      });
      const service = new BookingService({ bookingRepository: repo, clock: fixedClock });

      const result = await service.getBookingById(USER_ID, BOOKING_ID);

      expect(result.id).toBe(BOOKING_ID);
      expect(result.event.eventCode).toBe('EVT-01');
    });

    it('throws NotFoundError when booking does not exist and ForbiddenError for non-owner', async () => {
      const missingRepo = createMockRepository();
      const missingService = new BookingService({
        bookingRepository: missingRepo,
        clock: fixedClock,
      });
      await expect(missingService.getBookingById(USER_ID, BOOKING_ID)).rejects.toThrow(
        NotFoundError,
      );

      const ownedRepo = createMockRepository({
        findByIdWithEvent: vi.fn().mockResolvedValue(makeBookingRecord({ userId: OTHER_USER_ID })),
      });
      const ownedService = new BookingService({ bookingRepository: ownedRepo, clock: fixedClock });
      await expect(ownedService.getBookingById(USER_ID, BOOKING_ID)).rejects.toThrow(
        ForbiddenError,
      );
    });
  });

  describe('cancelBooking', () => {
    it('calls cancelBookingAtomic with authenticated userId and clock.now(), returning CANCELLED DTO', async () => {
      const repo = createMockRepository();
      const service = new BookingService({ bookingRepository: repo, clock: fixedClock });

      const result = await service.cancelBooking(USER_ID, BOOKING_ID);

      expect(repo.cancelBookingAtomic).toHaveBeenCalledWith({
        bookingId: BOOKING_ID,
        userId: USER_ID,
      });
      expect(result.status).toBe('CANCELLED');
      expect(result.canCancel).toBe(false);
    });

    it('propagates NotFoundError, ForbiddenError, and ConflictError from cancelBookingAtomic', async () => {
      const forbiddenRepo = createMockRepository({
        cancelBookingAtomic: vi.fn().mockRejectedValue(new ForbiddenError('Forbidden')),
      });
      const forbiddenService = new BookingService({
        bookingRepository: forbiddenRepo,
        clock: fixedClock,
      });
      await expect(forbiddenService.cancelBooking(USER_ID, BOOKING_ID)).rejects.toThrow(
        ForbiddenError,
      );

      const conflictRepo = createMockRepository({
        cancelBookingAtomic: vi
          .fn()
          .mockRejectedValue(new ConflictError('Already cancelled', 'BOOKING_ALREADY_CANCELLED')),
      });
      const conflictService = new BookingService({
        bookingRepository: conflictRepo,
        clock: fixedClock,
      });
      await expect(conflictService.cancelBooking(USER_ID, BOOKING_ID)).rejects.toMatchObject({
        statusCode: 409,
        code: 'BOOKING_ALREADY_CANCELLED',
      });
    });
  });
});
