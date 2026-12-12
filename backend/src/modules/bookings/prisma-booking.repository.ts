import { Prisma, type PrismaClient } from '@prisma/client';
import type { Clock } from '../../shared/clock/clock.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../shared/errors/app-error.js';
import { calculateBookingTotal, type BookingStatus } from './booking.domain.js';
import type {
  BookingRepository,
  BookingWithEventRecord,
  CancelBookingAtomicInput,
  CreateBookingAtomicInput,
  FindUserBookingsParams,
  PaginatedBookingsResult,
} from './booking.repository.js';

const EVENT_SUMMARY_SELECT = {
  id: true,
  eventCode: true,
  name: true,
  venue: true,
  category: true,
  dateTime: true,
} as const;

interface LockedEventRow {
  id: string;
  date_time: Date;
  ticket_price: Prisma.Decimal | string | number;
  available_seats: number;
}

interface LockedBookingRow {
  id: string;
  user_id: string;
  event_id: string;
  quantity: number;
  status: BookingStatus;
}

interface LockedEventDateRow {
  id: string;
  date_time: Date;
}

function isRecordNotFoundError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}

function isNumericOverflowError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientUnknownRequestError &&
    err.message.includes('code: "22003"') &&
    (err.message.includes('numeric field overflow') || err.message.includes('integer out of range'))
  );
}

export class PrismaBookingRepository implements BookingRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly clock: Clock,
  ) {}

  async createBookingAtomic(input: CreateBookingAtomicInput): Promise<BookingWithEventRecord> {
    return this.prisma.$transaction(async (tx) => {
      const lockedEvents = await tx.$queryRaw<LockedEventRow[]>`
        SELECT id, date_time, ticket_price, available_seats
        FROM events
        WHERE id = ${input.eventId}::uuid
        FOR UPDATE
      `;
      const eventRow = lockedEvents[0];
      if (!eventRow) {
        throw new NotFoundError('Event not found.');
      }

      const now = this.clock.now();
      if (eventRow.date_time.getTime() <= now.getTime()) {
        throw new ConflictError('Event has already started.', 'EVENT_ALREADY_STARTED');
      }

      if (eventRow.available_seats < input.quantity) {
        throw new ConflictError('Insufficient available seats.', 'INSUFFICIENT_SEATS');
      }

      const ticketPrice = new Prisma.Decimal(eventRow.ticket_price);
      const totalPrice = calculateBookingTotal(ticketPrice, input.quantity);

      await tx.event.update({
        where: { id: input.eventId },
        data: { availableSeats: { decrement: input.quantity } },
      });

      try {
        return await tx.booking.create({
          data: {
            userId: input.userId,
            eventId: input.eventId,
            quantity: input.quantity,
            ticketPriceAtBooking: ticketPrice,
            totalPrice,
            status: 'CONFIRMED',
            bookedAt: now,
          },
          include: { event: { select: EVENT_SUMMARY_SELECT } },
        });
      } catch (err) {
        if (isNumericOverflowError(err)) {
          throw new ConflictError(
            'Booking total exceeds maximum supported amount.',
            'BOOKING_TOTAL_EXCEEDED',
          );
        }
        throw err;
      }
    });
  }

  async cancelBookingAtomic(input: CancelBookingAtomicInput): Promise<BookingWithEventRecord> {
    return this.prisma.$transaction(async (tx) => {
      const lockedBookings = await tx.$queryRaw<LockedBookingRow[]>`
        SELECT id, user_id, event_id, quantity, status
        FROM bookings
        WHERE id = ${input.bookingId}::uuid
        FOR UPDATE
      `;
      const bookingRow = lockedBookings[0];
      if (!bookingRow) {
        throw new NotFoundError('Booking not found.');
      }

      if (bookingRow.user_id !== input.userId) {
        throw new ForbiddenError('You do not have permission to cancel this booking.');
      }

      if (bookingRow.status !== 'CONFIRMED') {
        throw new ConflictError('Booking is already cancelled.', 'BOOKING_ALREADY_CANCELLED');
      }

      const lockedEvents = await tx.$queryRaw<LockedEventDateRow[]>`
        SELECT id, date_time
        FROM events
        WHERE id = ${bookingRow.event_id}::uuid
        FOR UPDATE
      `;
      const eventRow = lockedEvents[0];
      if (!eventRow) {
        throw new NotFoundError('Event not found.');
      }

      const now = this.clock.now();
      if (eventRow.date_time.getTime() <= now.getTime()) {
        throw new ConflictError(
          'Cannot cancel booking after event has started.',
          'EVENT_ALREADY_STARTED',
        );
      }

      let updatedBooking: BookingWithEventRecord;
      try {
        updatedBooking = await tx.booking.update({
          where: { id: input.bookingId },
          data: { status: 'CANCELLED', cancelledAt: now },
          include: { event: { select: EVENT_SUMMARY_SELECT } },
        });
      } catch (err) {
        if (isRecordNotFoundError(err)) {
          throw new NotFoundError('Booking not found.');
        }
        throw err;
      }

      await tx.event.update({
        where: { id: bookingRow.event_id },
        data: { availableSeats: { increment: bookingRow.quantity } },
      });

      return updatedBooking;
    });
  }

  async findByIdWithEvent(id: string): Promise<BookingWithEventRecord | null> {
    return this.prisma.booking.findUnique({
      where: { id },
      include: { event: { select: EVENT_SUMMARY_SELECT } },
    });
  }

  async findByUserId(params: FindUserBookingsParams): Promise<PaginatedBookingsResult> {
    const where: Prisma.BookingWhereInput = { userId: params.userId };
    const orderBy: Prisma.BookingOrderByWithRelationInput[] = [
      { bookedAt: 'desc' },
      { id: 'desc' },
    ];
    const skip = (params.page - 1) * params.limit;

    const [items, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: { event: { select: EVENT_SUMMARY_SELECT } },
        orderBy,
        skip,
        take: params.limit,
      }),
      this.prisma.booking.count({ where }),
    ]);

    return { items, total };
  }
}
