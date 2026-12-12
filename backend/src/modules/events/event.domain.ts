import { ValidationError } from '../../shared/errors/app-error.js';
import type { EventRecord } from './event.repository.js';

export const MAX_SEATS_TO_ADD = 1_000_000;

export interface EventDTO {
  id: string;
  eventCode: string;
  name: string;
  description: string | null;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  totalCapacity: number;
  availableSeats: number;
  createdAt: string;
  updatedAt: string;
}

export function normalizeEventCode(eventCode: string): string {
  return eventCode.trim().toUpperCase();
}

export function toEventDTO(event: EventRecord): EventDTO {
  return {
    id: event.id,
    eventCode: event.eventCode,
    name: event.name,
    description: event.description,
    venue: event.venue,
    category: event.category,
    dateTime: event.dateTime.toISOString(),
    ticketPrice: event.ticketPrice.toNumber(),
    totalCapacity: event.totalCapacity,
    availableSeats: event.availableSeats,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export function ensureFutureEventDate(dateTime: Date, now: Date): void {
  if (dateTime.getTime() <= now.getTime()) {
    throw new ValidationError('Event dateTime must be in the future.');
  }
}

export function validateEventFilterRanges(filters: {
  startDate?: Date;
  endDate?: Date;
  minPrice?: number;
  maxPrice?: number;
}): void {
  if (
    filters.startDate &&
    filters.endDate &&
    filters.startDate.getTime() > filters.endDate.getTime()
  ) {
    throw new ValidationError('startDate must be less than or equal to endDate.');
  }

  if (
    filters.minPrice !== undefined &&
    filters.maxPrice !== undefined &&
    filters.minPrice > filters.maxPrice
  ) {
    throw new ValidationError('minPrice must be less than or equal to maxPrice.');
  }
}
