import { Router, type RequestHandler } from 'express';
import { createBookingController } from './booking.controller.js';
import type { BookingService } from './booking.service.js';

export function createBookingRouter(
  bookingService: BookingService,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const controller = createBookingController(bookingService);

  router.use(authenticate);

  router.post('/', (req, res, next) => {
    void controller.create(req, res, next);
  });

  router.get('/', (req, res, next) => {
    void controller.list(req, res, next);
  });

  router.get('/:id', (req, res, next) => {
    void controller.getById(req, res, next);
  });

  router.post('/:id/cancel', (req, res, next) => {
    void controller.cancel(req, res, next);
  });

  return router;
}
