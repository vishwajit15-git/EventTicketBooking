import type { Prisma } from '../../generated/prisma/client.js';

export interface EventRecord {
  id: string;
  eventCode: string;
  name: string;
  description: string | null;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: Prisma.Decimal;
  totalCapacity: number;
  availableSeats: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateEventRecordInput {
  eventCode: string;
  name: string;
  description?: string | null;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
  totalCapacity: number;
  availableSeats: number;
}

export interface UpdateEventMetadataInput {
  eventCode: string;
  name: string;
  description: string | null;
  venue: string;
  category: string;
  dateTime: Date;
  ticketPrice: number;
}

export interface EventFilterParams {
  name?: string;
  venue?: string;
  category?: string;
  startDate?: Date;
  endDate?: Date;
  minPrice?: number;
  maxPrice?: number;
  page: number;
  limit: number;
}

export interface UpcomingEventFilterParams extends EventFilterParams {
  now: Date;
}

export interface PaginatedEventsResult {
  items: EventRecord[];
  total: number;
}

export interface EventRepository {
  findById(id: string): Promise<EventRecord | null>;
  findUpcoming(params: UpcomingEventFilterParams): Promise<PaginatedEventsResult>;
  findAll(params: EventFilterParams): Promise<PaginatedEventsResult>;
  create(input: CreateEventRecordInput): Promise<EventRecord>;
  updateMetadata(id: string, input: UpdateEventMetadataInput): Promise<EventRecord>;
  addSeats(id: string, seatsToAdd: number): Promise<EventRecord | null>;
  deleteIfNoBookings(id: string): Promise<void>;
}
