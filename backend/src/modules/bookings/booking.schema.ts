import { z } from 'zod';
import { MAX_BOOKING_QUANTITY } from './booking.domain.js';

export const createBookingSchema = z
  .object({
    eventId: z.string().uuid('Invalid event ID format'),
    quantity: z
      .number()
      .int('quantity must be an integer')
      .min(1, 'quantity must be at least 1')
      .max(MAX_BOOKING_QUANTITY, `quantity must be at most ${String(MAX_BOOKING_QUANTITY)}`),
  })
  .strict();

export const bookingIdParamSchema = z
  .object({
    id: z.string().uuid('Invalid booking ID format'),
  })
  .strict();

export const listBookingsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;
