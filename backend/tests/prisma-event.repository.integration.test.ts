import { Prisma } from '../src/generated/prisma/client.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaEventRepository } from '../src/modules/events/prisma-event.repository.js';
import { ConflictError, NotFoundError } from '../src/shared/errors/app-error.js';
import { createTestPrismaClient, resetTestDatabase } from './helpers/test-db.js';

describe('PrismaEventRepository (PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  const repo = new PrismaEventRepository(prisma);

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates an event, retrieves it by id, and enforces normalized event_code uniqueness', async () => {
    const created = await repo.create({
      eventCode: 'EVT-INT-01',
      name: 'Rock Concert',
      description: 'Stadium show',
      venue: 'National Arena',
      category: 'Music',
      dateTime: new Date('2027-08-10T19:00:00.000Z'),
      ticketPrice: 99.95,
      totalCapacity: 500,
      availableSeats: 500,
    });

    const found = await repo.findById(created.id);
    expect(found).not.toBeNull();
    expect(found?.eventCode).toBe('EVT-INT-01');
    expect(found?.ticketPrice).toEqual(new Prisma.Decimal('99.95'));

    // Raw DB insert with mixed case/whitespace still hits idx_events_code_normalized,
    // and repo.create with same normalized code maps P2002 to ConflictError.
    await expect(
      repo.create({
        eventCode: 'EVT-INT-01',
        name: 'Duplicate Event',
        venue: 'Other Venue',
        category: 'Music',
        dateTime: new Date('2027-09-10T19:00:00.000Z'),
        ticketPrice: 50,
        totalCapacity: 100,
        availableSeats: 100,
      }),
    ).rejects.toThrow(ConflictError);

    await expect(
      prisma.$executeRaw`
        INSERT INTO events (event_code, name, venue, category, date_time, ticket_price, total_capacity, available_seats)
        VALUES ('  evt-int-01  ', 'Raw Dup', 'Venue', 'Music', '2027-09-10T19:00:00Z', 10.00, 10, 10)
      `,
    ).rejects.toThrow();
  });

  it('updates metadata without altering capacity and maps duplicate eventCode to ConflictError', async () => {
    const first = await repo.create({
      eventCode: 'EVT-A',
      name: 'First Event',
      venue: 'Hall A',
      category: 'Tech',
      dateTime: new Date('2027-08-01T10:00:00.000Z'),
      ticketPrice: 25,
      totalCapacity: 50,
      availableSeats: 30,
    });

    await repo.create({
      eventCode: 'EVT-B',
      name: 'Second Event',
      venue: 'Hall B',
      category: 'Tech',
      dateTime: new Date('2027-08-02T10:00:00.000Z'),
      ticketPrice: 35,
      totalCapacity: 60,
      availableSeats: 60,
    });

    const updated = await repo.updateMetadata(first.id, {
      eventCode: 'EVT-A-NEW',
      name: 'First Event Updated',
      description: null,
      venue: 'Hall A+',
      category: 'Conference',
      dateTime: new Date('2027-08-03T10:00:00.000Z'),
      ticketPrice: 45.5,
    });

    expect(updated.eventCode).toBe('EVT-A-NEW');
    expect(updated.totalCapacity).toBe(50);
    expect(updated.availableSeats).toBe(30);

    await expect(
      repo.updateMetadata(first.id, {
        eventCode: 'EVT-B',
        name: 'Conflict',
        description: null,
        venue: 'Hall A',
        category: 'Tech',
        dateTime: new Date('2027-08-03T10:00:00.000Z'),
        ticketPrice: 45.5,
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('atomically increments totalCapacity and availableSeats under concurrent addSeats calls', async () => {
    const created = await repo.create({
      eventCode: 'EVT-SEATS',
      name: 'Seat Test',
      venue: 'Hall',
      category: 'Sports',
      dateTime: new Date('2027-10-01T15:00:00.000Z'),
      ticketPrice: 30,
      totalCapacity: 100,
      availableSeats: 40,
    });

    await Promise.all([repo.addSeats(created.id, 15), repo.addSeats(created.id, 25)]);

    const reloaded = await repo.findById(created.id);
    expect(reloaded?.totalCapacity).toBe(140);
    expect(reloaded?.availableSeats).toBe(80);
  });

  it('maps PostgreSQL integer overflow in addSeats to ConflictError', async () => {
    const nearMax = await repo.create({
      eventCode: 'EVT-OVERFLOW',
      name: 'Near Max Capacity',
      venue: 'Mega Stadium',
      category: 'Sports',
      dateTime: new Date('2027-10-05T15:00:00.000Z'),
      ticketPrice: 30,
      totalCapacity: 2_147_483_640,
      availableSeats: 2_147_483_640,
    });

    await expect(repo.addSeats(nearMax.id, 100)).rejects.toThrow(ConflictError);
  });

  it('deletes event with no bookings and rejects deletion when confirmed or cancelled bookings exist', async () => {
    const emptyEvent = await repo.create({
      eventCode: 'EVT-DEL-OK',
      name: 'Deletable Event',
      venue: 'Hall',
      category: 'Arts',
      dateTime: new Date('2027-11-01T18:00:00.000Z'),
      ticketPrice: 20,
      totalCapacity: 50,
      availableSeats: 50,
    });

    await repo.deleteIfNoBookings(emptyEvent.id);
    await expect(repo.findById(emptyEvent.id)).resolves.toBeNull();
    await expect(repo.deleteIfNoBookings(emptyEvent.id)).rejects.toThrow(NotFoundError);

    const user = await prisma.user.create({
      data: {
        name: 'Booker',
        email: 'booker@example.com',
        passwordHash: 'hash',
        role: 'USER',
      },
    });

    const confirmedEvent = await repo.create({
      eventCode: 'EVT-DEL-CONFIRMED',
      name: 'Confirmed Booked Event',
      venue: 'Hall',
      category: 'Arts',
      dateTime: new Date('2027-11-02T18:00:00.000Z'),
      ticketPrice: 20,
      totalCapacity: 50,
      availableSeats: 49,
    });

    await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: confirmedEvent.id,
        quantity: 1,
        ticketPriceAtBooking: new Prisma.Decimal('20.00'),
        totalPrice: new Prisma.Decimal('20.00'),
        status: 'CONFIRMED',
      },
    });

    await expect(repo.deleteIfNoBookings(confirmedEvent.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EVENT_HAS_BOOKINGS',
    });
    await expect(repo.findById(confirmedEvent.id)).resolves.not.toBeNull();

    const cancelledEvent = await repo.create({
      eventCode: 'EVT-DEL-CANCELLED',
      name: 'Cancelled Booked Event',
      venue: 'Hall',
      category: 'Arts',
      dateTime: new Date('2027-11-03T18:00:00.000Z'),
      ticketPrice: 20,
      totalCapacity: 50,
      availableSeats: 50,
    });

    await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: cancelledEvent.id,
        quantity: 1,
        ticketPriceAtBooking: new Prisma.Decimal('20.00'),
        totalPrice: new Prisma.Decimal('20.00'),
        status: 'CANCELLED',
        cancelledAt: new Date('2027-01-01T00:00:00.000Z'),
      },
    });

    await expect(repo.deleteIfNoBookings(cancelledEvent.id)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EVENT_HAS_BOOKINGS',
    });
    await expect(repo.findById(cancelledEvent.id)).resolves.not.toBeNull();
  });

  it('blocks deleteIfNoBookings behind an active PostgreSQL FOR UPDATE row lock until the lock is released', async () => {
    const created = await repo.create({
      eventCode: 'EVT-LOCK-01',
      name: 'Locked Event',
      venue: 'Hall',
      category: 'Tech',
      dateTime: new Date('2027-11-10T18:00:00.000Z'),
      ticketPrice: 30,
      totalCapacity: 50,
      availableSeats: 50,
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
        await tx.$queryRaw`SELECT id FROM events WHERE id = ${created.id}::uuid FOR UPDATE`;
        signalLockAcquired();
        await lockReleased;
      },
      { timeout: 5000 },
    );

    try {
      await lockAcquired;

      let deleteSettled = false;
      const deletePromise = repo.deleteIfNoBookings(created.id).finally(() => {
        deleteSettled = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(deleteSettled).toBe(false);

      releaseLock();
      await Promise.all([lockTxPromise, deletePromise]);

      await expect(repo.findById(created.id)).resolves.toBeNull();
    } finally {
      releaseLock();
      await lockTxPromise.catch(() => undefined);
      await lockPrisma.$disconnect();
    }
  });

  it('filters upcoming vs all events with AND combination, inclusive bounds, and deterministic ordering', async () => {
    const now = new Date('2027-05-01T12:00:00.000Z');

    await repo.create({
      eventCode: 'EVT-PAST',
      name: 'Past Jazz',
      venue: 'Blue Note',
      category: 'Music',
      dateTime: new Date('2027-04-01T12:00:00.000Z'),
      ticketPrice: 50,
      totalCapacity: 100,
      availableSeats: 10,
    });

    await repo.create({
      eventCode: 'EVT-EXACT-NOW',
      name: 'Starting Right Now',
      venue: 'Blue Note',
      category: 'Music',
      dateTime: new Date('2027-05-01T12:00:00.000Z'),
      ticketPrice: 50,
      totalCapacity: 100,
      availableSeats: 10,
    });

    const soldOutUpcoming = await repo.create({
      eventCode: 'EVT-SOLDOUT',
      name: 'Sold Out Jazz',
      venue: 'Blue Note',
      category: 'Music',
      dateTime: new Date('2027-06-01T12:00:00.000Z'),
      ticketPrice: 50,
      totalCapacity: 100,
      availableSeats: 0,
    });

    const tieA = await repo.create({
      eventCode: 'EVT-TIE-A',
      name: 'Tech Conference',
      venue: 'City Hall',
      category: 'Tech',
      dateTime: new Date('2027-07-01T12:00:00.000Z'),
      ticketPrice: 100,
      totalCapacity: 200,
      availableSeats: 200,
    });

    const tieB = await repo.create({
      eventCode: 'EVT-TIE-B',
      name: 'Tech Workshop',
      venue: 'City Hall',
      category: 'Tech',
      dateTime: new Date('2027-07-01T12:00:00.000Z'),
      ticketPrice: 150,
      totalCapacity: 50,
      availableSeats: 50,
    });

    const upcoming = await repo.findUpcoming({
      now,
      page: 1,
      limit: 20,
    });
    expect(upcoming.total).toBe(3);
    expect(upcoming.items[0].id).toBe(soldOutUpcoming.id);
    const expectedTieOrder = [tieA.id, tieB.id].sort();
    expect([upcoming.items[1].id, upcoming.items[2].id]).toEqual(expectedTieOrder);

    const allEvents = await repo.findAll({ page: 1, limit: 20 });
    expect(allEvents.total).toBe(5);

    const filtered = await repo.findUpcoming({
      now,
      name: 'tech',
      venue: 'city',
      category: 'TECH',
      startDate: new Date('2027-07-01T12:00:00.000Z'),
      endDate: new Date('2027-07-01T12:00:00.000Z'),
      minPrice: 100,
      maxPrice: 100,
      page: 1,
      limit: 20,
    });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0].id).toBe(tieA.id);
  });
});
