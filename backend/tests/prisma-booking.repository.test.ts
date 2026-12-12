import { Prisma, type PrismaClient } from '../src/generated/prisma/client.js';
import { describe, expect, it, vi } from 'vitest';
import { PrismaBookingRepository } from '../src/modules/bookings/prisma-booking.repository.js';
import type { Clock } from '../src/shared/clock/clock.js';
import { ForbiddenError, NotFoundError } from '../src/shared/errors/app-error.js';

const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER_USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EVENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const BOOKING_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2027-01-15T12:00:00.000Z');
const FUTURE_EVENT_DATE = new Date('2027-06-01T19:00:00.000Z');

function makeClockMock() {
  return {
    now: vi.fn(() => new Date(NOW)),
  } satisfies Clock;
}

function extractSqlText(firstArg: unknown): string {
  if (Array.isArray(firstArg)) {
    return firstArg.join(' ');
  }
  if (
    typeof firstArg === 'object' &&
    firstArg !== null &&
    'sql' in firstArg &&
    typeof (firstArg as { sql: unknown }).sql === 'string'
  ) {
    return (firstArg as { sql: string }).sql;
  }
  return String(firstArg);
}

function makeCreatedBookingRow() {
  return {
    id: BOOKING_ID,
    userId: USER_ID,
    eventId: EVENT_ID,
    quantity: 2,
    ticketPriceAtBooking: new Prisma.Decimal('45.50'),
    totalPrice: new Prisma.Decimal('91.00'),
    status: 'CONFIRMED' as const,
    bookedAt: NOW,
    cancelledAt: null,
    updatedAt: NOW,
    event: {
      id: EVENT_ID,
      eventCode: 'EVT-01',
      name: 'Concert',
      venue: 'Arena',
      category: 'Music',
      dateTime: FUTURE_EVENT_DATE,
    },
  };
}

describe('PrismaBookingRepository (unit)', () => {
  describe('createBookingAtomic', () => {
    it('locks the event row before decrementing seats and creating the booking with snapshot total', async () => {
      const createdRow = makeCreatedBookingRow();
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('45.50'),
            available_seats: 10,
          },
        ]),
        event: { update: vi.fn().mockResolvedValue({}) },
        booking: { create: vi.fn().mockResolvedValue(createdRow) },
      };
      const prisma = {
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      } as unknown as PrismaClient;

      const clock = makeClockMock();
      const repo = new PrismaBookingRepository(prisma, clock);
      const result = await repo.createBookingAtomic({
        userId: USER_ID,
        eventId: EVENT_ID,
        quantity: 2,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(extractSqlText(tx.$queryRaw.mock.calls[0]?.[0])).toMatch(
        /SELECT\b[\s\S]*\bFROM\s+events\b[\s\S]*\bFOR\s+UPDATE/i,
      );
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        clock.now.mock.invocationCallOrder[0],
      );
      expect(clock.now.mock.invocationCallOrder[0]).toBeLessThan(
        tx.event.update.mock.invocationCallOrder[0],
      );
      expect(tx.event.update).toHaveBeenCalledWith({
        where: { id: EVENT_ID },
        data: { availableSeats: { decrement: 2 } },
      });
      expect(tx.booking.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 2,
          ticketPriceAtBooking: new Prisma.Decimal('45.50'),
          totalPrice: new Prisma.Decimal('91.00'),
          status: 'CONFIRMED',
          bookedAt: NOW,
        },
        include: {
          event: {
            select: {
              id: true,
              eventCode: true,
              name: true,
              venue: true,
              category: true,
              dateTime: true,
            },
          },
        },
      });
      expect(result).toEqual(createdRow);
    });

    it('throws NotFoundError when event row is missing and performs no writes', async () => {
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        event: { update: vi.fn() },
        booking: { create: vi.fn() },
      };
      const prisma = {
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      } as unknown as PrismaClient;

      const clock = makeClockMock();
      const repo = new PrismaBookingRepository(prisma, clock);
      await expect(
        repo.createBookingAtomic({ userId: USER_ID, eventId: EVENT_ID, quantity: 1 }),
      ).rejects.toThrow(NotFoundError);
      expect(clock.now).not.toHaveBeenCalled();
      expect(tx.event.update).not.toHaveBeenCalled();
      expect(tx.booking.create).not.toHaveBeenCalled();
    });

    it('throws EVENT_ALREADY_STARTED, INSUFFICIENT_SEATS, and BOOKING_TOTAL_EXCEEDED after locking', async () => {
      const startedTx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: NOW,
            ticket_price: new Prisma.Decimal('20.00'),
            available_seats: 10,
          },
        ]),
        event: { update: vi.fn() },
        booking: { create: vi.fn() },
      };
      const startedPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof startedTx) => Promise<unknown>) =>
          cb(startedTx),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(startedPrisma, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 1,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'EVENT_ALREADY_STARTED' });
      expect(startedTx.event.update).not.toHaveBeenCalled();

      const lowSeatsTx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('20.00'),
            available_seats: 2,
          },
        ]),
        event: { update: vi.fn() },
        booking: { create: vi.fn() },
      };
      const lowSeatsPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof lowSeatsTx) => Promise<unknown>) =>
          cb(lowSeatsTx),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(lowSeatsPrisma, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 3,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_SEATS' });
      expect(lowSeatsTx.event.update).not.toHaveBeenCalled();

      const overflowTx = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('10000000.00'),
            available_seats: 50,
          },
        ]),
        event: { update: vi.fn() },
        booking: { create: vi.fn() },
      };
      const overflowPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof overflowTx) => Promise<unknown>) =>
          cb(overflowTx),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(overflowPrisma, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 10,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'BOOKING_TOTAL_EXCEEDED' });
      expect(overflowTx.event.update).not.toHaveBeenCalled();
    });

    it('maps SQLSTATE 22003 numeric overflow to BOOKING_TOTAL_EXCEEDED and propagates unrelated errors', async () => {
      const dbOverflow = new Prisma.PrismaClientUnknownRequestError(
        'ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "22003", message: "numeric field overflow" }) })',
        { clientVersion: 'test' },
      );
      const txOverflow = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('10.00'),
            available_seats: 50,
          },
        ]),
        event: { update: vi.fn().mockResolvedValue({}) },
        booking: { create: vi.fn().mockRejectedValue(dbOverflow) },
      };
      const prismaOverflow = {
        $transaction: vi.fn(async (cb: (client: typeof txOverflow) => Promise<unknown>) =>
          cb(txOverflow),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(prismaOverflow, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 1,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'BOOKING_TOTAL_EXCEEDED' });

      const adapterP2020Overflow = new Prisma.PrismaClientKnownRequestError(
        'Value out of range for the type: numeric field overflow',
        {
          code: 'P2020',
          clientVersion: '7.10.1',
          meta: {
            modelName: 'Booking',
            driverAdapterError: {
              name: 'DriverAdapterError',
              message: 'ValueOutOfRange',
              cause: {
                kind: 'ValueOutOfRange',
                originalCode: '22003',
                originalMessage: 'numeric field overflow',
              },
            },
          },
        },
      );
      const txAdapterOverflow = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('10.00'),
            available_seats: 50,
          },
        ]),
        event: { update: vi.fn().mockResolvedValue({}) },
        booking: { create: vi.fn().mockRejectedValue(adapterP2020Overflow) },
      };
      const prismaAdapterOverflow = {
        $transaction: vi.fn(async (cb: (client: typeof txAdapterOverflow) => Promise<unknown>) =>
          cb(txAdapterOverflow),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(prismaAdapterOverflow, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 1,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'BOOKING_TOTAL_EXCEEDED' });

      const adapterP2020Non22003 = new Prisma.PrismaClientKnownRequestError('Value out of range', {
        code: 'P2020',
        clientVersion: '7.10.1',
        meta: {
          modelName: 'Booking',
          driverAdapterError: {
            name: 'DriverAdapterError',
            message: 'ValueOutOfRange',
            cause: {
              kind: 'ValueOutOfRange',
              originalCode: '22001',
              originalMessage: 'value too long',
            },
          },
        },
      });
      const txNon22003 = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('10.00'),
            available_seats: 50,
          },
        ]),
        event: { update: vi.fn().mockResolvedValue({}) },
        booking: { create: vi.fn().mockRejectedValue(adapterP2020Non22003) },
      };
      const prismaNon22003 = {
        $transaction: vi.fn(async (cb: (client: typeof txNon22003) => Promise<unknown>) =>
          cb(txNon22003),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(prismaNon22003, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 1,
        }),
      ).rejects.toBe(adapterP2020Non22003);

      const unrelatedUnknown = new Prisma.PrismaClientUnknownRequestError(
        'ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "42P01", message: "relation does not exist" }) })',
        { clientVersion: 'test' },
      );
      const txUnrelated = {
        $queryRaw: vi.fn().mockResolvedValue([
          {
            id: EVENT_ID,
            date_time: FUTURE_EVENT_DATE,
            ticket_price: new Prisma.Decimal('10.00'),
            available_seats: 50,
          },
        ]),
        event: { update: vi.fn().mockResolvedValue({}) },
        booking: { create: vi.fn().mockRejectedValue(unrelatedUnknown) },
      };
      const prismaUnrelated = {
        $transaction: vi.fn(async (cb: (client: typeof txUnrelated) => Promise<unknown>) =>
          cb(txUnrelated),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(prismaUnrelated, makeClockMock()).createBookingAtomic({
          userId: USER_ID,
          eventId: EVENT_ID,
          quantity: 1,
        }),
      ).rejects.toBe(unrelatedUnknown);
    });
  });

  describe('cancelBookingAtomic', () => {
    it('locks booking first, checks ownership/status before locking event, then updates booking and restores seats', async () => {
      const cancelledRow = {
        ...makeCreatedBookingRow(),
        status: 'CANCELLED' as const,
        cancelledAt: NOW,
      };
      const tx = {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: BOOKING_ID,
              user_id: USER_ID,
              event_id: EVENT_ID,
              quantity: 2,
              status: 'CONFIRMED',
            },
          ])
          .mockResolvedValueOnce([
            {
              id: EVENT_ID,
              date_time: FUTURE_EVENT_DATE,
            },
          ]),
        booking: { update: vi.fn().mockResolvedValue(cancelledRow) },
        event: { update: vi.fn().mockResolvedValue({}) },
      };
      const prisma = {
        $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      } as unknown as PrismaClient;

      const clock = makeClockMock();
      const result = await new PrismaBookingRepository(prisma, clock).cancelBookingAtomic({
        bookingId: BOOKING_ID,
        userId: USER_ID,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
      expect(extractSqlText(tx.$queryRaw.mock.calls[0]?.[0])).toMatch(
        /SELECT\b[\s\S]*\bFROM\s+bookings\b[\s\S]*\bFOR\s+UPDATE/i,
      );
      expect(extractSqlText(tx.$queryRaw.mock.calls[1]?.[0])).toMatch(
        /SELECT\b[\s\S]*\bFROM\s+events\b[\s\S]*\bFOR\s+UPDATE/i,
      );
      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.$queryRaw.mock.invocationCallOrder[1],
      );
      expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
        clock.now.mock.invocationCallOrder[0],
      );
      expect(clock.now.mock.invocationCallOrder[0]).toBeLessThan(
        tx.booking.update.mock.invocationCallOrder[0],
      );
      expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
        tx.event.update.mock.invocationCallOrder[0],
      );
      expect(tx.booking.update).toHaveBeenCalledWith({
        where: { id: BOOKING_ID },
        data: { status: 'CANCELLED', cancelledAt: NOW },
        include: {
          event: {
            select: {
              id: true,
              eventCode: true,
              name: true,
              venue: true,
              category: true,
              dateTime: true,
            },
          },
        },
      });
      expect(tx.event.update).toHaveBeenCalledWith({
        where: { id: EVENT_ID },
        data: { availableSeats: { increment: 2 } },
      });
      expect(result).toEqual(cancelledRow);
    });

    it('throws NotFoundError when booking row is missing on lock and performs no writes', async () => {
      const missingTx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        booking: { update: vi.fn() },
        event: { update: vi.fn() },
      };
      const missingPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof missingTx) => Promise<unknown>) =>
          cb(missingTx),
        ),
      } as unknown as PrismaClient;

      const missingClock = makeClockMock();
      await expect(
        new PrismaBookingRepository(missingPrisma, missingClock).cancelBookingAtomic({
          bookingId: BOOKING_ID,
          userId: USER_ID,
        }),
      ).rejects.toThrow(NotFoundError);
      expect(missingClock.now).not.toHaveBeenCalled();
      expect(missingTx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(missingTx.booking.update).not.toHaveBeenCalled();
      expect(missingTx.event.update).not.toHaveBeenCalled();
    });

    it('rejects non-owner and already-cancelled bookings BEFORE acquiring the event lock', async () => {
      const nonOwnerTx = {
        $queryRaw: vi.fn().mockResolvedValueOnce([
          {
            id: BOOKING_ID,
            user_id: OTHER_USER_ID,
            event_id: EVENT_ID,
            quantity: 2,
            status: 'CONFIRMED',
          },
        ]),
        booking: { update: vi.fn() },
        event: { update: vi.fn() },
      };
      const nonOwnerPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof nonOwnerTx) => Promise<unknown>) =>
          cb(nonOwnerTx),
        ),
      } as unknown as PrismaClient;

      const nonOwnerClock = makeClockMock();
      await expect(
        new PrismaBookingRepository(nonOwnerPrisma, nonOwnerClock).cancelBookingAtomic({
          bookingId: BOOKING_ID,
          userId: USER_ID,
        }),
      ).rejects.toThrow(ForbiddenError);
      expect(nonOwnerClock.now).not.toHaveBeenCalled();
      expect(nonOwnerTx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(nonOwnerTx.booking.update).not.toHaveBeenCalled();

      const alreadyCancelledTx = {
        $queryRaw: vi.fn().mockResolvedValueOnce([
          {
            id: BOOKING_ID,
            user_id: USER_ID,
            event_id: EVENT_ID,
            quantity: 2,
            status: 'CANCELLED',
          },
        ]),
        booking: { update: vi.fn() },
        event: { update: vi.fn() },
      };
      const alreadyCancelledPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof alreadyCancelledTx) => Promise<unknown>) =>
          cb(alreadyCancelledTx),
        ),
      } as unknown as PrismaClient;

      const cancelledClock = makeClockMock();
      await expect(
        new PrismaBookingRepository(alreadyCancelledPrisma, cancelledClock).cancelBookingAtomic({
          bookingId: BOOKING_ID,
          userId: USER_ID,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'BOOKING_ALREADY_CANCELLED' });
      expect(cancelledClock.now).not.toHaveBeenCalled();
      expect(alreadyCancelledTx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(alreadyCancelledTx.booking.update).not.toHaveBeenCalled();
    });

    it('rejects EVENT_ALREADY_STARTED after locking event and maps P2025 to NotFoundError', async () => {
      const startedTx = {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: BOOKING_ID,
              user_id: USER_ID,
              event_id: EVENT_ID,
              quantity: 2,
              status: 'CONFIRMED',
            },
          ])
          .mockResolvedValueOnce([
            {
              id: EVENT_ID,
              date_time: NOW,
            },
          ]),
        booking: { update: vi.fn() },
        event: { update: vi.fn() },
      };
      const startedPrisma = {
        $transaction: vi.fn(async (cb: (client: typeof startedTx) => Promise<unknown>) =>
          cb(startedTx),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(startedPrisma, makeClockMock()).cancelBookingAtomic({
          bookingId: BOOKING_ID,
          userId: USER_ID,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'EVENT_ALREADY_STARTED' });
      expect(startedTx.booking.update).not.toHaveBeenCalled();
      expect(startedTx.event.update).not.toHaveBeenCalled();

      const p2025Error = new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: 'test',
      });
      const p2025Tx = {
        $queryRaw: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: BOOKING_ID,
              user_id: USER_ID,
              event_id: EVENT_ID,
              quantity: 2,
              status: 'CONFIRMED',
            },
          ])
          .mockResolvedValueOnce([
            {
              id: EVENT_ID,
              date_time: FUTURE_EVENT_DATE,
            },
          ]),
        booking: { update: vi.fn().mockRejectedValue(p2025Error) },
        event: { update: vi.fn() },
      };
      const p2025Prisma = {
        $transaction: vi.fn(async (cb: (client: typeof p2025Tx) => Promise<unknown>) =>
          cb(p2025Tx),
        ),
      } as unknown as PrismaClient;

      await expect(
        new PrismaBookingRepository(p2025Prisma, makeClockMock()).cancelBookingAtomic({
          bookingId: BOOKING_ID,
          userId: USER_ID,
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });
});
