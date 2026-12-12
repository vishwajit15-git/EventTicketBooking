import type { Prisma } from '../../generated/prisma/client.js';
import type { BookingStatus } from './booking.domain.js';

export interface BookingEventSummaryRecord {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: Date;
}

export interface BookingWithEventRecord {
  id: string;
  userId: string;
  eventId: string;
  quantity: number;
  ticketPriceAtBooking: Prisma.Decimal;
  totalPrice: Prisma.Decimal;
  status: BookingStatus;
  bookedAt: Date;
  cancelledAt: Date | null;
  updatedAt: Date;
  event: BookingEventSummaryRecord;
}

export interface CreateBookingAtomicInput {
  userId: string;
  eventId: string;
  quantity: number;
}

export interface CancelBookingAtomicInput {
  bookingId: string;
  userId: string;
}

export interface FindUserBookingsParams {
  userId: string;
  page: number;
  limit: number;
}

export interface PaginatedBookingsResult {
  items: BookingWithEventRecord[];
  total: number;
}

export interface BookingRepository {
  createBookingAtomic(input: CreateBookingAtomicInput): Promise<BookingWithEventRecord>;
  cancelBookingAtomic(input: CancelBookingAtomicInput): Promise<BookingWithEventRecord>;
  findByIdWithEvent(id: string): Promise<BookingWithEventRecord | null>;
  findByUserId(params: FindUserBookingsParams): Promise<PaginatedBookingsResult>;
}
