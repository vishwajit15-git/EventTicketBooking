import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import { parseWithSchema } from '../../shared/validation/parse-with-schema.js';
import {
  bookingIdParamSchema,
  createBookingSchema,
  listBookingsQuerySchema,
} from './booking.schema.js';
import type { BookingService } from './booking.service.js';

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
  }
  return req.user.id;
}

export function createBookingController(bookingService: BookingService) {
  return {
    create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const userId = requireUserId(req);
        const input = parseWithSchema(createBookingSchema, req.body);
        const booking = await bookingService.createBooking(userId, input);
        res.status(201).json({ data: booking });
      } catch (err) {
        next(err);
      }
    },

    list: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const userId = requireUserId(req);
        const query = parseWithSchema(listBookingsQuerySchema, req.query);
        const result = await bookingService.listUserBookings(userId, query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const userId = requireUserId(req);
        const { id } = parseWithSchema(bookingIdParamSchema, req.params);
        const booking = await bookingService.getBookingById(userId, id);
        res.status(200).json({ data: booking });
      } catch (err) {
        next(err);
      }
    },

    cancel: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const userId = requireUserId(req);
        const { id } = parseWithSchema(bookingIdParamSchema, req.params);
        const booking = await bookingService.cancelBooking(userId, id);
        res.status(200).json({ data: booking });
      } catch (err) {
        next(err);
      }
    },
  };
}
