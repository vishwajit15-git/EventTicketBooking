import { Prisma, type PrismaClient } from '@prisma/client';
import { ConflictError, NotFoundError } from '../../shared/errors/app-error.js';
import type {
  CreateEventRecordInput,
  EventFilterParams,
  EventRecord,
  EventRepository,
  PaginatedEventsResult,
  UpcomingEventFilterParams,
  UpdateEventMetadataInput,
} from './event.repository.js';

const EVENT_CODE_UNIQUE_TARGETS = new Set([
  'upper(btrim(event_code::text))',
  'idx_events_code_normalized',
]);

function isEventCodeUniqueViolation(err: Prisma.PrismaClientKnownRequestError): boolean {
  if (err.code !== 'P2002') {
    return false;
  }

  const target = err.meta?.['target'];
  if (Array.isArray(target)) {
    return (
      target.length === 1 &&
      typeof target[0] === 'string' &&
      EVENT_CODE_UNIQUE_TARGETS.has(target[0].toLowerCase())
    );
  }
  if (typeof target === 'string') {
    return EVENT_CODE_UNIQUE_TARGETS.has(target.toLowerCase());
  }

  return false;
}

function isRecordNotFoundError(err: Prisma.PrismaClientKnownRequestError): boolean {
  return err.code === 'P2025';
}

function isIntegerOverflowError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientUnknownRequestError &&
    err.message.includes('code: "22003"') &&
    err.message.includes('integer out of range')
  );
}

function buildWhereClause(filters: EventFilterParams, now?: Date): Prisma.EventWhereInput {
  const dateTimeFilter: Prisma.DateTimeFilter = {};
  if (now) {
    dateTimeFilter.gt = now;
  }
  if (filters.startDate) {
    dateTimeFilter.gte = filters.startDate;
  }
  if (filters.endDate) {
    dateTimeFilter.lte = filters.endDate;
  }

  const ticketPriceFilter: Prisma.DecimalFilter = {};
  if (filters.minPrice !== undefined) {
    ticketPriceFilter.gte = filters.minPrice;
  }
  if (filters.maxPrice !== undefined) {
    ticketPriceFilter.lte = filters.maxPrice;
  }

  return {
    ...(filters.name ? { name: { contains: filters.name, mode: 'insensitive' } } : {}),
    ...(filters.venue ? { venue: { contains: filters.venue, mode: 'insensitive' } } : {}),
    ...(filters.category ? { category: { contains: filters.category, mode: 'insensitive' } } : {}),
    ...(Object.keys(dateTimeFilter).length > 0 ? { dateTime: dateTimeFilter } : {}),
    ...(Object.keys(ticketPriceFilter).length > 0 ? { ticketPrice: ticketPriceFilter } : {}),
  };
}

export class PrismaEventRepository implements EventRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findById(id: string): Promise<EventRecord | null> {
    return this.prisma.event.findUnique({ where: { id } });
  }

  async findUpcoming(params: UpcomingEventFilterParams): Promise<PaginatedEventsResult> {
    return this.findPaginated(buildWhereClause(params, params.now), params.page, params.limit);
  }

  async findAll(params: EventFilterParams): Promise<PaginatedEventsResult> {
    return this.findPaginated(buildWhereClause(params), params.page, params.limit);
  }

  async create(input: CreateEventRecordInput): Promise<EventRecord> {
    try {
      return await this.prisma.event.create({
        data: {
          eventCode: input.eventCode,
          name: input.name,
          description: input.description ?? null,
          venue: input.venue,
          category: input.category,
          dateTime: input.dateTime,
          ticketPrice: input.ticketPrice,
          totalCapacity: input.totalCapacity,
          availableSeats: input.availableSeats,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && isEventCodeUniqueViolation(err)) {
        throw new ConflictError('Event code already exists.', 'CONFLICT');
      }
      throw err;
    }
  }

  async updateMetadata(id: string, input: UpdateEventMetadataInput): Promise<EventRecord> {
    try {
      return await this.prisma.event.update({
        where: { id },
        data: {
          eventCode: input.eventCode,
          name: input.name,
          description: input.description,
          venue: input.venue,
          category: input.category,
          dateTime: input.dateTime,
          ticketPrice: input.ticketPrice,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (isEventCodeUniqueViolation(err)) {
          throw new ConflictError('Event code already exists.', 'CONFLICT');
        }
        if (isRecordNotFoundError(err)) {
          throw new NotFoundError('Event not found.');
        }
      }
      throw err;
    }
  }

  async addSeats(id: string, seatsToAdd: number): Promise<EventRecord | null> {
    try {
      return await this.prisma.event.update({
        where: { id },
        data: {
          totalCapacity: { increment: seatsToAdd },
          availableSeats: { increment: seatsToAdd },
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && isRecordNotFoundError(err)) {
        return null;
      }
      if (isIntegerOverflowError(err)) {
        throw new ConflictError('Adding seats would exceed maximum event capacity.', 'CONFLICT');
      }
      throw err;
    }
  }

  async deleteIfNoBookings(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM events WHERE id = ${id}::uuid FOR UPDATE
      `;
      if (lockedRows.length === 0) {
        throw new NotFoundError('Event not found.');
      }

      const bookingCount = await tx.booking.count({ where: { eventId: id } });
      if (bookingCount > 0) {
        throw new ConflictError(
          'Cannot delete event with existing bookings.',
          'EVENT_HAS_BOOKINGS',
        );
      }

      await tx.event.delete({ where: { id } });
    });
  }

  private async findPaginated(
    where: Prisma.EventWhereInput,
    page: number,
    limit: number,
  ): Promise<PaginatedEventsResult> {
    const orderBy: Prisma.EventOrderByWithRelationInput[] = [{ dateTime: 'asc' }, { id: 'asc' }];
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.prisma.event.findMany({ where, orderBy, skip, take: limit }),
      this.prisma.event.count({ where }),
    ]);

    return { items, total };
  }
}
