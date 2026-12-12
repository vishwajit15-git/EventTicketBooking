import { Prisma } from '../../generated/prisma/client.js';
import { ConflictError } from '../../shared/errors/app-error.js';
import type { BookingWithEventRecord } from './booking.repository.js';

export const MAX_BOOKING_QUANTITY = 1_000_000;
export const MAX_BOOKING_TOTAL = new Prisma.Decimal('99999999.99');

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export interface BookingEventSummaryDTO {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
}

export interface BookingDTO {
  id: string;
  userId: string;
  eventId: string;
  quantity: number;
  ticketPriceAtBooking: number;
  totalPrice: number;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
  updatedAt: string;
  canCancel: boolean;
  event: BookingEventSummaryDTO;
}

export function calculateBookingTotal(unitPrice: Prisma.Decimal, quantity: number): Prisma.Decimal {
  const total = unitPrice.mul(quantity);
  if (total.gt(MAX_BOOKING_TOTAL)) {
    throw new ConflictError(
      'Booking total exceeds maximum supported amount.',
      'BOOKING_TOTAL_EXCEEDED',
    );
  }
  return total;
}

export function toBookingDTO(record: BookingWithEventRecord, now: Date): BookingDTO {
  const canCancel =
    record.status === 'CONFIRMED' && record.event.dateTime.getTime() > now.getTime();

  return {
    id: record.id,
    userId: record.userId,
    eventId: record.eventId,
    quantity: record.quantity,
    ticketPriceAtBooking: record.ticketPriceAtBooking.toNumber(),
    totalPrice: record.totalPrice.toNumber(),
    status: record.status,
    bookedAt: record.bookedAt.toISOString(),
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
    updatedAt: record.updatedAt.toISOString(),
    canCancel,
    event: {
      id: record.event.id,
      eventCode: record.event.eventCode,
      name: record.event.name,
      venue: record.event.venue,
      category: record.event.category,
      dateTime: record.event.dateTime.toISOString(),
    },
  };
}
