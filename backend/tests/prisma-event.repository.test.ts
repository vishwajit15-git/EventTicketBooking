import { Prisma, type PrismaClient } from '../src/generated/prisma/client.js';
import { describe, expect, it, vi } from 'vitest';
import { PrismaEventRepository } from '../src/modules/events/prisma-event.repository.js';
import { ConflictError, NotFoundError } from '../src/shared/errors/app-error.js';

function createP2002Error(target: string | string[]): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
    meta: { target },
  });
}

function createP2025Error(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Record not found', {
    code: 'P2025',
    clientVersion: 'test',
  });
}

function makeEventRow() {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    eventCode: 'EVT-01',
    name: 'Concert',
    description: null,
    venue: 'Arena',
    category: 'Music',
    dateTime: new Date('2027-07-01T18:00:00.000Z'),
    ticketPrice: new Prisma.Decimal('40.00'),
    totalCapacity: 100,
    availableSeats: 100,
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
    updatedAt: new Date('2027-01-01T00:00:00.000Z'),
  };
}

describe('PrismaEventRepository (unit)', () => {
  it('maps P2002 on idx_events_code_normalized to ConflictError on create', async () => {
    const prisma = {
      event: {
        create: vi.fn().mockRejectedValue(createP2002Error('idx_events_code_normalized')),
      },
    } as unknown as PrismaClient;

    const repo = new PrismaEventRepository(prisma);

    await expect(
      repo.create({
        eventCode: 'EVT-01',
        name: 'Concert',
        venue: 'Arena',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
        totalCapacity: 100,
        availableSeats: 100,
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('propagates unrelated P2002 errors unchanged', async () => {
    const unrelatedError = createP2002Error(['venue', 'date_time']);
    const prisma = {
      event: {
        create: vi.fn().mockRejectedValue(unrelatedError),
      },
    } as unknown as PrismaClient;

    const repo = new PrismaEventRepository(prisma);

    await expect(
      repo.create({
        eventCode: 'EVT-01',
        name: 'Concert',
        venue: 'Arena',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
        totalCapacity: 100,
        availableSeats: 100,
      }),
    ).rejects.toBe(unrelatedError);
  });

  it('maps P2002 on updateMetadata to ConflictError and P2025 to NotFoundError', async () => {
    const prismaConflict = {
      event: {
        update: vi.fn().mockRejectedValue(createP2002Error(['upper(btrim(event_code::text))'])),
      },
    } as unknown as PrismaClient;
    const repoConflict = new PrismaEventRepository(prismaConflict);

    await expect(
      repoConflict.updateMetadata('11111111-1111-4111-8111-111111111111', {
        eventCode: 'EVT-DUP',
        name: 'Concert',
        description: null,
        venue: 'Arena',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
      }),
    ).rejects.toThrow(ConflictError);

    const unrelatedUpdateError = createP2002Error(['venue', 'date_time']);
    const prismaUnrelated = {
      event: {
        update: vi.fn().mockRejectedValue(unrelatedUpdateError),
      },
    } as unknown as PrismaClient;
    const repoUnrelated = new PrismaEventRepository(prismaUnrelated);

    await expect(
      repoUnrelated.updateMetadata('11111111-1111-4111-8111-111111111111', {
        eventCode: 'EVT-01',
        name: 'Concert',
        description: null,
        venue: 'Arena',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
      }),
    ).rejects.toBe(unrelatedUpdateError);

    const prismaMissing = {
      event: {
        update: vi.fn().mockRejectedValue(createP2025Error()),
      },
    } as unknown as PrismaClient;
    const repoMissing = new PrismaEventRepository(prismaMissing);

    await expect(
      repoMissing.updateMetadata('11111111-1111-4111-8111-111111111111', {
        eventCode: 'EVT-01',
        name: 'Concert',
        description: null,
        venue: 'Arena',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('atomically increments totalCapacity and availableSeats in addSeats and returns null on P2025', async () => {
    const updatedRow = { ...makeEventRow(), totalCapacity: 150, availableSeats: 150 };
    const updateMock = vi.fn().mockResolvedValue(updatedRow);
    const prisma = {
      event: { update: updateMock },
    } as unknown as PrismaClient;

    const repo = new PrismaEventRepository(prisma);
    const result = await repo.addSeats(updatedRow.id, 50);

    expect(updateMock).toHaveBeenCalledWith({
      where: { id: updatedRow.id },
      data: {
        totalCapacity: { increment: 50 },
        availableSeats: { increment: 50 },
      },
    });
    expect(result).toEqual(updatedRow);

    const missingPrisma = {
      event: { update: vi.fn().mockRejectedValue(createP2025Error()) },
    } as unknown as PrismaClient;
    const missingRepo = new PrismaEventRepository(missingPrisma);

    await expect(missingRepo.addSeats(updatedRow.id, 10)).resolves.toBeNull();

    const overflowError = new Prisma.PrismaClientUnknownRequestError(
      'ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "22003", message: "integer out of range" }) })',
      { clientVersion: 'test' },
    );
    const overflowPrisma = {
      event: { update: vi.fn().mockRejectedValue(overflowError) },
    } as unknown as PrismaClient;
    const overflowRepo = new PrismaEventRepository(overflowPrisma);

    await expect(overflowRepo.addSeats(updatedRow.id, 100)).rejects.toThrow(ConflictError);

    const unrelatedUnknownError = new Prisma.PrismaClientUnknownRequestError(
      'ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "42P01", message: "relation does not exist" }) })',
      { clientVersion: 'test' },
    );
    const unrelatedPrisma = {
      event: { update: vi.fn().mockRejectedValue(unrelatedUnknownError) },
    } as unknown as PrismaClient;
    const unrelatedRepo = new PrismaEventRepository(unrelatedPrisma);

    await expect(unrelatedRepo.addSeats(updatedRow.id, 10)).rejects.toBe(unrelatedUnknownError);
  });

  it('maps Prisma 7 adapter-pg P2002 on idx_events_code_normalized to ConflictError and propagates unrelated indexes', async () => {
    const adapterP2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the constraint: `idx_events_code_normalized`',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: {
          modelName: 'Event',
          driverAdapterError: {
            name: 'DriverAdapterError',
            message: 'UniqueConstraintViolation',
            cause: {
              constraint: { index: 'idx_events_code_normalized' },
              kind: 'UniqueConstraintViolation',
              originalCode: '23505',
              table: 'events',
            },
          },
        },
      },
    );

    const createRepo = new PrismaEventRepository({
      event: { create: vi.fn().mockRejectedValue(adapterP2002) },
    } as unknown as PrismaClient);
    await expect(
      createRepo.create({
        eventCode: 'EVT-01',
        name: 'Jazz Night',
        venue: 'Hall',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
        totalCapacity: 100,
        availableSeats: 100,
      }),
    ).rejects.toThrow(ConflictError);

    const updateRepo = new PrismaEventRepository({
      event: { update: vi.fn().mockRejectedValue(adapterP2002) },
    } as unknown as PrismaClient);
    await expect(
      updateRepo.updateMetadata(makeEventRow().id, {
        eventCode: 'EVT-01',
        name: 'Jazz Night',
        description: null,
        venue: 'Hall',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
      }),
    ).rejects.toThrow(ConflictError);

    const unrelatedAdapterP2002 = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the constraint: `events_pkey`',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: {
          modelName: 'Event',
          driverAdapterError: {
            name: 'DriverAdapterError',
            message: 'UniqueConstraintViolation',
            cause: {
              constraint: { index: 'events_pkey' },
              kind: 'UniqueConstraintViolation',
              originalCode: '23505',
              table: 'events',
            },
          },
        },
      },
    );
    const unrelatedRepo = new PrismaEventRepository({
      event: { create: vi.fn().mockRejectedValue(unrelatedAdapterP2002) },
    } as unknown as PrismaClient);
    await expect(
      unrelatedRepo.create({
        eventCode: 'EVT-01',
        name: 'Jazz Night',
        venue: 'Hall',
        category: 'Music',
        dateTime: new Date('2027-07-01T18:00:00.000Z'),
        ticketPrice: 40,
        totalCapacity: 100,
        availableSeats: 100,
      }),
    ).rejects.toBe(unrelatedAdapterP2002);
  });

  it('maps Prisma 7 adapter-pg P2020 with SQLSTATE 22003 to ConflictError and propagates non-22003 P2020 errors', async () => {
    const rowId = makeEventRow().id;
    const p2020Overflow = new Prisma.PrismaClientKnownRequestError(
      'Value out of range for the type: integer out of range',
      {
        code: 'P2020',
        clientVersion: '7.10.1',
        meta: {
          modelName: 'Event',
          driverAdapterError: {
            name: 'DriverAdapterError',
            message: 'ValueOutOfRange',
            cause: {
              kind: 'ValueOutOfRange',
              originalCode: '22003',
              originalMessage: 'integer out of range',
            },
          },
        },
      },
    );
    const overflowRepo = new PrismaEventRepository({
      event: { update: vi.fn().mockRejectedValue(p2020Overflow) },
    } as unknown as PrismaClient);
    await expect(overflowRepo.addSeats(rowId, 100)).rejects.toThrow(ConflictError);

    const p2020Non22003 = new Prisma.PrismaClientKnownRequestError('Value out of range', {
      code: 'P2020',
      clientVersion: '7.10.1',
      meta: {
        modelName: 'Event',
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
    const nonOverflowRepo = new PrismaEventRepository({
      event: { update: vi.fn().mockRejectedValue(p2020Non22003) },
    } as unknown as PrismaClient);
    await expect(nonOverflowRepo.addSeats(rowId, 10)).rejects.toBe(p2020Non22003);
  });

  it('locks the event row with FOR UPDATE inside a transaction before checking bookings and deletes only when count is zero', async () => {
    const extractSqlText = (firstArg: unknown): string => {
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
    };

    const eventId = '11111111-1111-4111-8111-111111111111';

    const txWithBooking = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: eventId }]),
      booking: { count: vi.fn().mockResolvedValue(1) },
      event: { delete: vi.fn() },
    };
    const prismaWithBooking = {
      $transaction: vi.fn(async (cb: (tx: typeof txWithBooking) => Promise<void>) =>
        cb(txWithBooking),
      ),
    } as unknown as PrismaClient;

    const repoWithBooking = new PrismaEventRepository(prismaWithBooking);
    await expect(repoWithBooking.deleteIfNoBookings(eventId)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EVENT_HAS_BOOKINGS',
    });
    expect(prismaWithBooking.$transaction).toHaveBeenCalledTimes(1);
    expect(txWithBooking.$queryRaw).toHaveBeenCalledTimes(1);
    expect(extractSqlText(txWithBooking.$queryRaw.mock.calls[0]?.[0])).toMatch(
      /SELECT\b[\s\S]*\bFROM\s+events\b[\s\S]*\bFOR\s+UPDATE/i,
    );
    expect(txWithBooking.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      txWithBooking.booking.count.mock.invocationCallOrder[0],
    );
    expect(txWithBooking.event.delete).not.toHaveBeenCalled();

    const txZeroBookings = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: eventId }]),
      booking: { count: vi.fn().mockResolvedValue(0) },
      event: { delete: vi.fn().mockResolvedValue(makeEventRow()) },
    };
    const prismaZeroBookings = {
      $transaction: vi.fn(async (cb: (tx: typeof txZeroBookings) => Promise<void>) =>
        cb(txZeroBookings),
      ),
    } as unknown as PrismaClient;

    const repoZeroBookings = new PrismaEventRepository(prismaZeroBookings);
    await repoZeroBookings.deleteIfNoBookings(eventId);
    expect(prismaZeroBookings.$transaction).toHaveBeenCalledTimes(1);
    expect(txZeroBookings.$queryRaw).toHaveBeenCalledTimes(1);
    expect(txZeroBookings.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      txZeroBookings.booking.count.mock.invocationCallOrder[0],
    );
    expect(txZeroBookings.event.delete).toHaveBeenCalledWith({ where: { id: eventId } });

    const txMissing = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      booking: { count: vi.fn() },
      event: { delete: vi.fn() },
    };
    const prismaMissing = {
      $transaction: vi.fn(async (cb: (tx: typeof txMissing) => Promise<void>) => cb(txMissing)),
    } as unknown as PrismaClient;

    const repoMissing = new PrismaEventRepository(prismaMissing);
    await expect(repoMissing.deleteIfNoBookings(eventId)).rejects.toThrow(NotFoundError);
  });
});
