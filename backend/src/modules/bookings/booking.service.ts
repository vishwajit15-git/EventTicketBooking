import type { Clock } from '../../shared/clock/clock.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors/app-error.js';
import { MAX_BOOKING_QUANTITY, toBookingDTO, type BookingDTO } from './booking.domain.js';
import type { BookingRepository } from './booking.repository.js';
import type { CreateBookingInput, ListBookingsQuery } from './booking.schema.js';

export interface BookingServiceDeps {
  bookingRepository: BookingRepository;
  clock: Clock;
}

export interface PaginatedBookingsDTO {
  data: BookingDTO[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class BookingService {
  constructor(private readonly deps: BookingServiceDeps) {}

  async createBooking(userId: string, input: CreateBookingInput): Promise<BookingDTO> {
    if (
      !Number.isInteger(input.quantity) ||
      input.quantity < 1 ||
      input.quantity > MAX_BOOKING_QUANTITY
    ) {
      throw new ValidationError(
        `quantity must be an integer between 1 and ${String(MAX_BOOKING_QUANTITY)}.`,
      );
    }

    const created = await this.deps.bookingRepository.createBookingAtomic({
      userId,
      eventId: input.eventId,
      quantity: input.quantity,
    });

    return toBookingDTO(created, this.deps.clock.now());
  }

  async listUserBookings(userId: string, query: ListBookingsQuery): Promise<PaginatedBookingsDTO> {
    const { items, total } = await this.deps.bookingRepository.findByUserId({
      userId,
      page: query.page,
      limit: query.limit,
    });
    const now = this.deps.clock.now();

    return {
      data: items.map((item) => toBookingDTO(item, now)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
    };
  }

  async getBookingById(userId: string, bookingId: string): Promise<BookingDTO> {
    const booking = await this.deps.bookingRepository.findByIdWithEvent(bookingId);
    if (!booking) {
      throw new NotFoundError('Booking not found.');
    }

    if (booking.userId !== userId) {
      throw new ForbiddenError('You do not have permission to view this booking.');
    }

    return toBookingDTO(booking, this.deps.clock.now());
  }

  async cancelBooking(userId: string, bookingId: string): Promise<BookingDTO> {
    const cancelled = await this.deps.bookingRepository.cancelBookingAtomic({
      bookingId,
      userId,
    });

    return toBookingDTO(cancelled, this.deps.clock.now());
  }
}
