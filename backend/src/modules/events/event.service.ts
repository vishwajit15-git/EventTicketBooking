import type { Clock } from '../../shared/clock/clock.js';
import { ConflictError, NotFoundError, ValidationError } from '../../shared/errors/app-error.js';
import {
  ensureFutureEventDate,
  MAX_SEATS_TO_ADD,
  normalizeEventCode,
  toEventDTO,
  validateEventFilterRanges,
  type EventDTO,
} from './event.domain.js';
import type { EventRecord, EventRepository } from './event.repository.js';
import type { ListEventsQuery } from './event.schema.js';

export interface EventServiceDeps {
  eventRepository: EventRepository;
  clock: Clock;
}

export interface CreateEventServiceInput {
  eventCode: string;
  name: string;
  description?: string | null;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
  availableSeats: number;
}

export interface UpdateEventServiceInput {
  eventCode: string;
  name: string;
  description: string | null;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
}

export interface PaginatedEventsDTO {
  data: EventDTO[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function toPaginatedEventsDTO(
  items: EventRecord[],
  total: number,
  page: number,
  limit: number,
): PaginatedEventsDTO {
  return {
    data: items.map(toEventDTO),
    meta: {
      page,
      limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    },
  };
}

export class EventService {
  constructor(private readonly deps: EventServiceDeps) {}

  async createEvent(input: CreateEventServiceInput): Promise<EventDTO> {
    ensureFutureEventDate(input.dateTime, this.deps.clock.now());

    const created = await this.deps.eventRepository.create({
      eventCode: normalizeEventCode(input.eventCode),
      name: input.name,
      description: input.description,
      venue: input.venue,
      category: input.category,
      dateTime: input.dateTime,
      ticketPrice: input.ticketPrice,
      totalCapacity: input.availableSeats,
      availableSeats: input.availableSeats,
    });

    return toEventDTO(created);
  }

  async getEventById(id: string): Promise<EventDTO> {
    const event = await this.deps.eventRepository.findById(id);
    if (!event) {
      throw new NotFoundError('Event not found.');
    }

    return toEventDTO(event);
  }

  async listUpcomingEvents(query: ListEventsQuery): Promise<PaginatedEventsDTO> {
    validateEventFilterRanges(query);

    const { items, total } = await this.deps.eventRepository.findUpcoming({
      ...query,
      now: this.deps.clock.now(),
    });

    return toPaginatedEventsDTO(items, total, query.page, query.limit);
  }

  async listAllEvents(query: ListEventsQuery): Promise<PaginatedEventsDTO> {
    validateEventFilterRanges(query);

    const { items, total } = await this.deps.eventRepository.findAll(query);

    return toPaginatedEventsDTO(items, total, query.page, query.limit);
  }

  async updateEvent(id: string, input: UpdateEventServiceInput): Promise<EventDTO> {
    const existing = await this.deps.eventRepository.findById(id);
    if (!existing) {
      throw new NotFoundError('Event not found.');
    }

    const now = this.deps.clock.now();
    if (existing.dateTime.getTime() <= now.getTime()) {
      throw new ConflictError(
        'Cannot update an event that has already started.',
        'EVENT_ALREADY_STARTED',
      );
    }

    ensureFutureEventDate(input.dateTime, now);

    const updated = await this.deps.eventRepository.updateMetadata(id, {
      eventCode: normalizeEventCode(input.eventCode),
      name: input.name,
      description: input.description,
      venue: input.venue,
      category: input.category,
      dateTime: input.dateTime,
      ticketPrice: input.ticketPrice,
    });

    return toEventDTO(updated);
  }

  async addSeats(id: string, seatsToAdd: number): Promise<EventDTO> {
    if (!Number.isInteger(seatsToAdd) || seatsToAdd < 1 || seatsToAdd > MAX_SEATS_TO_ADD) {
      throw new ValidationError(
        `seatsToAdd must be an integer between 1 and ${String(MAX_SEATS_TO_ADD)}.`,
      );
    }

    const updated = await this.deps.eventRepository.addSeats(id, seatsToAdd);
    if (!updated) {
      throw new NotFoundError('Event not found.');
    }

    return toEventDTO(updated);
  }

  async deleteEvent(id: string): Promise<void> {
    await this.deps.eventRepository.deleteIfNoBookings(id);
  }
}
