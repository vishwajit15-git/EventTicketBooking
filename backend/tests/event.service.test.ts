import { Prisma } from '../src/generated/prisma/client.js';
import { describe, expect, it, vi } from 'vitest';
import type { EventRecord, EventRepository } from '../src/modules/events/event.repository.js';
import { EventService } from '../src/modules/events/event.service.js';
import type { Clock } from '../src/shared/clock/clock.js';
import { ConflictError, NotFoundError, ValidationError } from '../src/shared/errors/app-error.js';

function makeEventRecord(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    eventCode: 'EVT-2027-01',
    name: 'Jazz Night',
    description: 'Live acoustic set',
    venue: 'Blue Note',
    category: 'Music',
    dateTime: new Date('2027-06-01T19:00:00.000Z'),
    ticketPrice: new Prisma.Decimal('50.00'),
    totalCapacity: 100,
    availableSeats: 100,
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
    updatedAt: new Date('2027-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function createMockRepository(overrides: Partial<EventRepository> = {}): EventRepository {
  return {
    findById: vi.fn().mockResolvedValue(null),
    findUpcoming: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    findAll: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    create: vi.fn().mockResolvedValue(makeEventRecord()),
    updateMetadata: vi.fn().mockResolvedValue(makeEventRecord()),
    addSeats: vi.fn().mockResolvedValue(makeEventRecord()),
    deleteIfNoBookings: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const FIXED_NOW = new Date('2027-01-15T12:00:00.000Z');
const fixedClock: Clock = { now: () => new Date(FIXED_NOW) };

describe('EventService', () => {
  describe('createEvent', () => {
    it('normalizes eventCode, initializes totalCapacity equal to availableSeats, and returns EventDTO', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.createEvent({
        eventCode: '  evt-2027-01 ',
        name: 'Jazz Night',
        description: 'Live acoustic set',
        venue: 'Blue Note',
        category: 'Music',
        dateTime: new Date('2027-06-01T19:00:00.000Z'),
        ticketPrice: 50,
        availableSeats: 100,
      });

      expect(repo.create).toHaveBeenCalledWith({
        eventCode: 'EVT-2027-01',
        name: 'Jazz Night',
        description: 'Live acoustic set',
        venue: 'Blue Note',
        category: 'Music',
        dateTime: new Date('2027-06-01T19:00:00.000Z'),
        ticketPrice: 50,
        totalCapacity: 100,
        availableSeats: 100,
      });
      expect(result.ticketPrice).toBe(50);
      expect(result.totalCapacity).toBe(100);
      expect(result.availableSeats).toBe(100);
    });

    it('rejects past or current dateTime relative to clock without calling repository', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(
        service.createEvent({
          eventCode: 'EVT-PAST',
          name: 'Past Event',
          venue: 'Hall',
          category: 'Music',
          dateTime: new Date('2027-01-15T12:00:00.000Z'),
          ticketPrice: 20,
          availableSeats: 10,
        }),
      ).rejects.toThrow(ValidationError);

      expect(repo.create).not.toHaveBeenCalled();
    });
  });

  describe('getEventById', () => {
    it('returns EventDTO when event exists', async () => {
      const record = makeEventRecord();
      const repo = createMockRepository({
        findById: vi.fn().mockResolvedValue(record),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.getEventById(record.id);

      expect(result.id).toBe(record.id);
      expect(result.eventCode).toBe('EVT-2027-01');
    });

    it('throws NotFoundError when event does not exist', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(service.getEventById('11111111-1111-4111-8111-111111111111')).rejects.toThrow(
        NotFoundError,
      );
    });
  });

  describe('listUpcomingEvents', () => {
    it('passes clock.now() and pagination/filters to findUpcoming and calculates totalPages', async () => {
      const record = makeEventRecord();
      const repo = createMockRepository({
        findUpcoming: vi.fn().mockResolvedValue({ items: [record], total: 21 }),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.listUpcomingEvents({
        name: 'Jazz',
        page: 2,
        limit: 10,
      });

      expect(repo.findUpcoming).toHaveBeenCalledWith(
        expect.objectContaining({
          now: FIXED_NOW,
          name: 'Jazz',
          page: 2,
          limit: 10,
        }),
      );
      expect(result.data).toHaveLength(1);
      expect(result.meta).toEqual({
        page: 2,
        limit: 10,
        total: 21,
        totalPages: 3,
      });
    });

    it('rejects inverted date or price ranges with ValidationError', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(
        service.listUpcomingEvents({
          startDate: new Date('2027-06-02T00:00:00.000Z'),
          endDate: new Date('2027-06-01T00:00:00.000Z'),
          page: 1,
          limit: 20,
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        service.listUpcomingEvents({
          minPrice: 100,
          maxPrice: 20,
          page: 1,
          limit: 20,
        }),
      ).rejects.toThrow(ValidationError);

      expect(repo.findUpcoming).not.toHaveBeenCalled();
    });
  });

  describe('listAllEvents', () => {
    it('delegates to findAll without an upcoming-only cutoff', async () => {
      const pastRecord = makeEventRecord({
        dateTime: new Date('2026-01-01T10:00:00.000Z'),
      });
      const repo = createMockRepository({
        findAll: vi.fn().mockResolvedValue({ items: [pastRecord], total: 1 }),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.listAllEvents({ page: 1, limit: 20 });

      expect(repo.findAll).toHaveBeenCalledWith({ page: 1, limit: 20 });
      expect(result.data).toHaveLength(1);
      expect(result.meta.totalPages).toBe(1);
    });

    it('rejects inverted date or price ranges with ValidationError', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(
        service.listAllEvents({
          startDate: new Date('2027-06-02T00:00:00.000Z'),
          endDate: new Date('2027-06-01T00:00:00.000Z'),
          page: 1,
          limit: 20,
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        service.listAllEvents({
          minPrice: 100,
          maxPrice: 20,
          page: 1,
          limit: 20,
        }),
      ).rejects.toThrow(ValidationError);

      expect(repo.findAll).not.toHaveBeenCalled();
    });
  });

  describe('updateEvent', () => {
    const validUpdateInput = {
      eventCode: '  evt-updated ',
      name: 'Updated Jazz Night',
      description: null,
      venue: 'Grand Hall',
      category: 'Music',
      dateTime: new Date('2027-08-01T20:00:00.000Z'),
      ticketPrice: 65,
    };

    it('throws NotFoundError when event does not exist', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(
        service.updateEvent('11111111-1111-4111-8111-111111111111', validUpdateInput),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws ConflictError EVENT_ALREADY_STARTED when existing event has already started', async () => {
      const startedEvent = makeEventRecord({
        dateTime: new Date('2027-01-15T12:00:00.000Z'),
      });
      const repo = createMockRepository({
        findById: vi.fn().mockResolvedValue(startedEvent),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(service.updateEvent(startedEvent.id, validUpdateInput)).rejects.toMatchObject({
        statusCode: 409,
        code: 'EVENT_ALREADY_STARTED',
      });
      expect(repo.updateMetadata).not.toHaveBeenCalled();
    });

    it('throws ValidationError when updating an upcoming event to a past dateTime', async () => {
      const upcomingEvent = makeEventRecord();
      const repo = createMockRepository({
        findById: vi.fn().mockResolvedValue(upcomingEvent),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(
        service.updateEvent(upcomingEvent.id, {
          ...validUpdateInput,
          dateTime: new Date('2027-01-01T00:00:00.000Z'),
        }),
      ).rejects.toThrow(ValidationError);
      expect(repo.updateMetadata).not.toHaveBeenCalled();
    });

    it('updates metadata with normalized eventCode and returns EventDTO', async () => {
      const upcomingEvent = makeEventRecord();
      const updatedRecord = makeEventRecord({
        eventCode: 'EVT-UPDATED',
        name: 'Updated Jazz Night',
        description: null,
        venue: 'Grand Hall',
        dateTime: new Date('2027-08-01T20:00:00.000Z'),
        ticketPrice: new Prisma.Decimal('65.00'),
      });
      const repo = createMockRepository({
        findById: vi.fn().mockResolvedValue(upcomingEvent),
        updateMetadata: vi.fn().mockResolvedValue(updatedRecord),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.updateEvent(upcomingEvent.id, validUpdateInput);

      expect(repo.updateMetadata).toHaveBeenCalledWith(upcomingEvent.id, {
        eventCode: 'EVT-UPDATED',
        name: 'Updated Jazz Night',
        description: null,
        venue: 'Grand Hall',
        category: 'Music',
        dateTime: new Date('2027-08-01T20:00:00.000Z'),
        ticketPrice: 65,
      });
      expect(result.eventCode).toBe('EVT-UPDATED');
      expect(result.ticketPrice).toBe(65);
    });
  });

  describe('addSeats', () => {
    it('throws ValidationError for non-positive, non-integer, or > 1,000,000 seatsToAdd', async () => {
      const repo = createMockRepository();
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(service.addSeats('11111111-1111-4111-8111-111111111111', 0)).rejects.toThrow(
        ValidationError,
      );
      await expect(service.addSeats('11111111-1111-4111-8111-111111111111', 1.5)).rejects.toThrow(
        ValidationError,
      );
      await expect(
        service.addSeats('11111111-1111-4111-8111-111111111111', 1_000_001),
      ).rejects.toThrow(ValidationError);
      expect(repo.addSeats).not.toHaveBeenCalled();
    });

    it('accepts maximum boundary 1,000,000 seatsToAdd', async () => {
      const updated = makeEventRecord({ totalCapacity: 1_000_100, availableSeats: 1_000_100 });
      const repo = createMockRepository({
        addSeats: vi.fn().mockResolvedValue(updated),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.addSeats(updated.id, 1_000_000);

      expect(repo.addSeats).toHaveBeenCalledWith(updated.id, 1_000_000);
      expect(result.totalCapacity).toBe(1_000_100);
    });

    it('throws NotFoundError when repository returns null', async () => {
      const repo = createMockRepository({
        addSeats: vi.fn().mockResolvedValue(null),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(service.addSeats('11111111-1111-4111-8111-111111111111', 25)).rejects.toThrow(
        NotFoundError,
      );
    });

    it('returns updated EventDTO when seats are added', async () => {
      const updated = makeEventRecord({ totalCapacity: 125, availableSeats: 125 });
      const repo = createMockRepository({
        addSeats: vi.fn().mockResolvedValue(updated),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      const result = await service.addSeats(updated.id, 25);

      expect(repo.addSeats).toHaveBeenCalledWith(updated.id, 25);
      expect(result.totalCapacity).toBe(125);
      expect(result.availableSeats).toBe(125);
    });
  });

  describe('deleteEvent', () => {
    it('delegates to repository.deleteIfNoBookings and propagates ConflictError', async () => {
      const conflict = new ConflictError(
        'Cannot delete event with existing bookings.',
        'EVENT_HAS_BOOKINGS',
      );
      const repo = createMockRepository({
        deleteIfNoBookings: vi.fn().mockRejectedValue(conflict),
      });
      const service = new EventService({ eventRepository: repo, clock: fixedClock });

      await expect(
        service.deleteEvent('11111111-1111-4111-8111-111111111111'),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'EVENT_HAS_BOOKINGS',
      });
    });
  });
});
