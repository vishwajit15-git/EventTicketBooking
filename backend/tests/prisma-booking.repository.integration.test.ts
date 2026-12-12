import { Prisma } from '../src/generated/prisma/client.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaBookingRepository } from '../src/modules/bookings/prisma-booking.repository.js';
import { PrismaEventRepository } from '../src/modules/events/prisma-event.repository.js';
import type { Clock } from '../src/shared/clock/clock.js';
import { ConflictError, NotFoundError } from '../src/shared/errors/app-error.js';
import { createTestPrismaClient, resetTestDatabase } from './helpers/test-db.js';

describe('PrismaBookingRepository (PostgreSQL Integration)', () => {
  const NOW = new Date('2027-01-15T12:00:00.000Z');
  const FUTURE_DATE = new Date('2027-08-01T19:00:00.000Z');
  let currentTime = new Date(NOW);
  const clock: Clock = { now: () => new Date(currentTime) };

  const prisma = createTestPrismaClient();
  const bookingRepo = new PrismaBookingRepository(prisma, clock);
  const eventRepo = new PrismaEventRepository(prisma);

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    currentTime = new Date(NOW);
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedUser(email: string) {
    return prisma.user.create({
      data: {
        name: email.split('@')[0],
        email,
        passwordHash: 'hash',
        role: 'USER',
      },
    });
  }

  async function seedEvent(overrides: Partial<Prisma.EventCreateInput> = {}) {
    return prisma.event.create({
      data: {
        eventCode: `EVT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        name: 'Test Event',
        venue: 'Main Hall',
        category: 'Music',
        dateTime: FUTURE_DATE,
        ticketPrice: new Prisma.Decimal('40.00'),
        totalCapacity: 10,
        availableSeats: 10,
        ...overrides,
      },
    });
  }

  describe('Booking creation & price snapshot', () => {
    it('creates booking, decrements seats, preserves price snapshot after event price update, and leaves DB unchanged on failure', async () => {
      const user = await seedUser('alice@example.com');
      const event = await seedEvent({
        ticketPrice: new Prisma.Decimal('45.50'),
        totalCapacity: 10,
        availableSeats: 10,
      });

      const created = await bookingRepo.createBookingAtomic({
        userId: user.id,
        eventId: event.id,
        quantity: 3,
      });

      expect(created.userId).toBe(user.id);
      expect(created.eventId).toBe(event.id);
      expect(created.quantity).toBe(3);
      expect(created.ticketPriceAtBooking).toEqual(new Prisma.Decimal('45.50'));
      expect(created.totalPrice).toEqual(new Prisma.Decimal('136.50'));
      expect(created.status).toBe('CONFIRMED');
      expect(created.cancelledAt).toBeNull();

      const afterBook = await eventRepo.findById(event.id);
      expect(afterBook?.availableSeats).toBe(7);

      // Subsequent event price update must not alter existing booking snapshot
      await eventRepo.updateMetadata(event.id, {
        eventCode: event.eventCode,
        name: event.name,
        description: null,
        venue: event.venue,
        category: event.category,
        dateTime: FUTURE_DATE,
        ticketPrice: 99.0,
      });

      const reloadedBooking = await bookingRepo.findByIdWithEvent(created.id);
      expect(reloadedBooking?.ticketPriceAtBooking).toEqual(new Prisma.Decimal('45.50'));
      expect(reloadedBooking?.totalPrice).toEqual(new Prisma.Decimal('136.50'));

      // Failed booking leaves seats and booking count unchanged
      await expect(
        bookingRepo.createBookingAtomic({
          userId: user.id,
          eventId: event.id,
          quantity: 8,
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_SEATS' });

      const afterFailed = await eventRepo.findById(event.id);
      expect(afterFailed?.availableSeats).toBe(7);
      await expect(prisma.booking.count({ where: { eventId: event.id } })).resolves.toBe(1);
    });
  });

  describe('Concurrent booking', () => {
    it('allows only one user to book the last remaining seat', async () => {
      const userA = await seedUser('a@example.com');
      const userB = await seedUser('b@example.com');
      const event = await seedEvent({ totalCapacity: 1, availableSeats: 1 });

      const results = await Promise.allSettled([
        bookingRepo.createBookingAtomic({
          userId: userA.id,
          eventId: event.id,
          quantity: 1,
        }),
        bookingRepo.createBookingAtomic({
          userId: userB.id,
          eventId: event.id,
          quantity: 1,
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        statusCode: 409,
        code: 'INSUFFICIENT_SEATS',
      });

      const reloadedEvent = await eventRepo.findById(event.id);
      expect(reloadedEvent?.availableSeats).toBe(0);
      await expect(prisma.booking.count({ where: { eventId: event.id } })).resolves.toBe(1);
    });

    it('serializes competing requests of different quantities without overselling', async () => {
      const userA = await seedUser('q1@example.com');
      const userB = await seedUser('q2@example.com');
      const userC = await seedUser('q3@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });

      const results = await Promise.allSettled([
        bookingRepo.createBookingAtomic({
          userId: userA.id,
          eventId: event.id,
          quantity: 3,
        }),
        bookingRepo.createBookingAtomic({
          userId: userB.id,
          eventId: event.id,
          quantity: 3,
        }),
        bookingRepo.createBookingAtomic({
          userId: userC.id,
          eventId: event.id,
          quantity: 2,
        }),
      ]);

      for (const r of results) {
        if (r.status === 'rejected') {
          expect(r.reason).toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_SEATS' });
        }
      }

      const persistedBookings = await prisma.booking.findMany({ where: { eventId: event.id } });
      const totalBooked = persistedBookings.reduce((sum, b) => sum + b.quantity, 0);
      const reloadedEvent = await eventRepo.findById(event.id);

      expect(totalBooked).toBeLessThanOrEqual(5);
      expect(reloadedEvent?.availableSeats).toBe(5 - totalBooked);
      expect(reloadedEvent?.availableSeats).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Concurrent cancellation', () => {
    it('allows only one concurrent cancellation and restores seats exactly once', async () => {
      const user = await seedUser('cancel@example.com');
      const event = await seedEvent({ totalCapacity: 10, availableSeats: 10 });
      const booking = await bookingRepo.createBookingAtomic({
        userId: user.id,
        eventId: event.id,
        quantity: 3,
      });

      const results = await Promise.allSettled([
        bookingRepo.cancelBookingAtomic({ bookingId: booking.id, userId: user.id }),
        bookingRepo.cancelBookingAtomic({ bookingId: booking.id, userId: user.id }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
        statusCode: 409,
        code: 'BOOKING_ALREADY_CANCELLED',
      });

      const reloadedEvent = await eventRepo.findById(event.id);
      expect(reloadedEvent?.availableSeats).toBe(10);

      const reloadedBooking = await bookingRepo.findByIdWithEvent(booking.id);
      expect(reloadedBooking?.status).toBe('CANCELLED');
      expect(reloadedBooking?.cancelledAt).not.toBeNull();
    });
  });

  describe('Cross-operation concurrency', () => {
    it('maintains seat invariant under concurrent booking and cancellation on the same event', async () => {
      const userA = await seedUser('cross-a@example.com');
      const userB = await seedUser('cross-b@example.com');
      const event = await seedEvent({ totalCapacity: 4, availableSeats: 4 });
      const existing = await bookingRepo.createBookingAtomic({
        userId: userA.id,
        eventId: event.id,
        quantity: 2,
      });

      await Promise.allSettled([
        bookingRepo.cancelBookingAtomic({ bookingId: existing.id, userId: userA.id }),
        bookingRepo.createBookingAtomic({
          userId: userB.id,
          eventId: event.id,
          quantity: 3,
        }),
      ]);

      const confirmed = await prisma.booking.findMany({
        where: { eventId: event.id, status: 'CONFIRMED' },
      });
      const confirmedSeats = confirmed.reduce((sum, b) => sum + b.quantity, 0);
      const reloadedEvent = await eventRepo.findById(event.id);

      expect((reloadedEvent?.availableSeats ?? 0) + confirmedSeats).toBe(4);
    });

    it('serializes booking and event deletion so neither orphan bookings nor deleted booked events occur', async () => {
      const user = await seedUser('del-book@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });

      const [bookResult, deleteResult] = await Promise.allSettled([
        bookingRepo.createBookingAtomic({
          userId: user.id,
          eventId: event.id,
          quantity: 1,
        }),
        eventRepo.deleteIfNoBookings(event.id),
      ]);

      const reloadedEvent = await eventRepo.findById(event.id);
      const bookingCount = await prisma.booking.count({ where: { eventId: event.id } });

      if (bookResult.status === 'fulfilled') {
        expect(deleteResult.status).toBe('rejected');
        expect((deleteResult as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
        expect(reloadedEvent).not.toBeNull();
        expect(bookingCount).toBe(1);
      } else {
        expect(bookResult.reason).toBeInstanceOf(NotFoundError);
        expect(deleteResult.status).toBe('fulfilled');
        expect(reloadedEvent).toBeNull();
        expect(bookingCount).toBe(0);
      }
    });

    it('prevents event deletion when concurrent cancellation occurs on a booked event', async () => {
      const user = await seedUser('del-canc@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });
      const booking = await bookingRepo.createBookingAtomic({
        userId: user.id,
        eventId: event.id,
        quantity: 2,
      });

      const [cancelResult, deleteResult] = await Promise.allSettled([
        bookingRepo.cancelBookingAtomic({ bookingId: booking.id, userId: user.id }),
        eventRepo.deleteIfNoBookings(event.id),
      ]);

      expect(cancelResult.status).toBe('fulfilled');
      expect(deleteResult.status).toBe('rejected');
      expect((deleteResult as PromiseRejectedResult).reason).toMatchObject({
        statusCode: 409,
        code: 'EVENT_HAS_BOOKINGS',
      });

      const reloadedEvent = await eventRepo.findById(event.id);
      expect(reloadedEvent?.availableSeats).toBe(5);
    });

    it('preserves exact capacity and availableSeats under concurrent addSeats and booking', async () => {
      const user = await seedUser('add-book@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });

      const [addResult, bookResult] = await Promise.allSettled([
        eventRepo.addSeats(event.id, 4),
        bookingRepo.createBookingAtomic({
          userId: user.id,
          eventId: event.id,
          quantity: 2,
        }),
      ]);

      expect(addResult.status).toBe('fulfilled');
      expect(bookResult.status).toBe('fulfilled');

      const reloadedEvent = await eventRepo.findById(event.id);
      expect(reloadedEvent?.totalCapacity).toBe(9);
      expect(reloadedEvent?.availableSeats).toBe(7);
    });
  });

  describe('Deterministic PostgreSQL lock-wait barriers', () => {
    it('blocks createBookingAtomic behind an active event FOR UPDATE row lock until released', async () => {
      const user = await seedUser('lock-book@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });

      const lockPrisma = createTestPrismaClient();
      await lockPrisma.$connect();

      let signalLockAcquired!: () => void;
      const lockAcquired = new Promise<void>((resolve) => {
        signalLockAcquired = resolve;
      });

      let releaseLock!: () => void;
      const lockReleased = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      const lockTxPromise = lockPrisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE`;
          signalLockAcquired();
          await lockReleased;
        },
        { timeout: 5000 },
      );

      try {
        await lockAcquired;

        let bookingSettled = false;
        const bookingPromise = bookingRepo
          .createBookingAtomic({
            userId: user.id,
            eventId: event.id,
            quantity: 2,
          })
          .finally(() => {
            bookingSettled = true;
          });

        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(bookingSettled).toBe(false);

        releaseLock();
        const [, created] = await Promise.all([lockTxPromise, bookingPromise]);

        expect(created.quantity).toBe(2);
        const reloadedEvent = await eventRepo.findById(event.id);
        expect(reloadedEvent?.availableSeats).toBe(3);
      } finally {
        releaseLock();
        await lockTxPromise.catch(() => undefined);
        await lockPrisma.$disconnect();
      }
    });

    it('blocks cancelBookingAtomic behind an active booking FOR UPDATE row lock until released', async () => {
      const user = await seedUser('lock-cancel@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });
      const booking = await bookingRepo.createBookingAtomic({
        userId: user.id,
        eventId: event.id,
        quantity: 2,
      });

      const lockPrisma = createTestPrismaClient();
      await lockPrisma.$connect();

      let signalLockAcquired!: () => void;
      const lockAcquired = new Promise<void>((resolve) => {
        signalLockAcquired = resolve;
      });

      let releaseLock!: () => void;
      const lockReleased = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      const lockTxPromise = lockPrisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${booking.id}::uuid FOR UPDATE`;
          signalLockAcquired();
          await lockReleased;
        },
        { timeout: 5000 },
      );

      try {
        await lockAcquired;

        let cancelSettled = false;
        const cancelPromise = bookingRepo
          .cancelBookingAtomic({
            bookingId: booking.id,
            userId: user.id,
          })
          .finally(() => {
            cancelSettled = true;
          });

        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(cancelSettled).toBe(false);

        releaseLock();
        const [, cancelled] = await Promise.all([lockTxPromise, cancelPromise]);

        expect(cancelled.status).toBe('CANCELLED');
        expect(cancelled.cancelledAt).not.toBeNull();
        const reloadedEvent = await eventRepo.findById(event.id);
        expect(reloadedEvent?.availableSeats).toBe(5);
      } finally {
        releaseLock();
        await lockTxPromise.catch(() => undefined);
        await lockPrisma.$disconnect();
      }
    });

    it('samples Clock after acquiring the event lock so an event starting during lock wait is rejected', async () => {
      const user = await seedUser('lock-clock@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });

      const lockPrisma = createTestPrismaClient();
      await lockPrisma.$connect();

      let signalLockAcquired!: () => void;
      const lockAcquired = new Promise<void>((resolve) => {
        signalLockAcquired = resolve;
      });

      let releaseLock!: () => void;
      const lockReleased = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      const lockTxPromise = lockPrisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE`;
          signalLockAcquired();
          await lockReleased;
        },
        { timeout: 5000 },
      );

      try {
        await lockAcquired;

        const bookingPromise = bookingRepo.createBookingAtomic({
          userId: user.id,
          eventId: event.id,
          quantity: 1,
        });

        // Advance clock past event start while transaction is blocked on the row lock
        currentTime = new Date(FUTURE_DATE);
        releaseLock();

        await expect(Promise.all([lockTxPromise, bookingPromise])).rejects.toMatchObject({
          statusCode: 409,
          code: 'EVENT_ALREADY_STARTED',
        });

        const reloadedEvent = await eventRepo.findById(event.id);
        expect(reloadedEvent?.availableSeats).toBe(5);
      } finally {
        releaseLock();
        await lockTxPromise.catch(() => undefined);
        await lockPrisma.$disconnect();
      }
    });

    it('samples Clock after acquiring the event lock on cancel so an event starting during lock wait is rejected', async () => {
      const user = await seedUser('lock-cancel-clock@example.com');
      const event = await seedEvent({ totalCapacity: 5, availableSeats: 5 });
      const booking = await bookingRepo.createBookingAtomic({
        userId: user.id,
        eventId: event.id,
        quantity: 2,
      });

      const lockPrisma = createTestPrismaClient();
      await lockPrisma.$connect();

      let signalEventLockAcquired!: () => void;
      const eventLockAcquired = new Promise<void>((resolve) => {
        signalEventLockAcquired = resolve;
      });

      let releaseEventLock!: () => void;
      const eventLockReleased = new Promise<void>((resolve) => {
        releaseEventLock = resolve;
      });

      const lockTxPromise = lockPrisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE`;
          signalEventLockAcquired();
          await eventLockReleased;
        },
        { timeout: 5000 },
      );

      try {
        await eventLockAcquired;

        let cancelSettled = false;
        const cancelPromise = bookingRepo
          .cancelBookingAtomic({
            bookingId: booking.id,
            userId: user.id,
          })
          .finally(() => {
            cancelSettled = true;
          });

        // Deterministically wait until cancelBookingAtomic holds the booking FOR UPDATE lock
        let bookingLockObserved = false;
        const deadline = Date.now() + 2000;
        while (Date.now() < deadline) {
          try {
            await prisma.$queryRaw`SELECT id FROM bookings WHERE id = ${booking.id}::uuid FOR UPDATE NOWAIT`;
          } catch (err) {
            if (err instanceof Error && err.message.includes('55P03')) {
              bookingLockObserved = true;
              break;
            }
            throw err;
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
        }

        expect(bookingLockObserved).toBe(true);
        expect(cancelSettled).toBe(false);

        currentTime = new Date(FUTURE_DATE);
        releaseEventLock();

        await expect(Promise.all([lockTxPromise, cancelPromise])).rejects.toMatchObject({
          statusCode: 409,
          code: 'EVENT_ALREADY_STARTED',
        });

        const reloadedBooking = await bookingRepo.findByIdWithEvent(booking.id);
        expect(reloadedBooking?.status).toBe('CONFIRMED');
        expect(reloadedBooking?.cancelledAt).toBeNull();

        const reloadedEvent = await eventRepo.findById(event.id);
        expect(reloadedEvent?.availableSeats).toBe(3);
      } finally {
        releaseEventLock();
        await lockTxPromise.catch(() => undefined);
        await lockPrisma.$disconnect();
      }
    });
  });
});
