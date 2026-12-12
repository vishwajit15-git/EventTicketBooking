import { Router, type RequestHandler } from 'express';
import { authorize } from '../../shared/middleware/authorize.js';
import { createEventController } from './event.controller.js';
import type { EventService } from './event.service.js';

export function createPublicEventRouter(eventService: EventService): Router {
  const router = Router();
  const controller = createEventController(eventService);

  router.get('/', (req, res, next) => {
    void controller.listUpcoming(req, res, next);
  });

  router.get('/:id', (req, res, next) => {
    void controller.getById(req, res, next);
  });

  return router;
}

export function createAdminEventRouter(
  eventService: EventService,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const controller = createEventController(eventService);

  router.use(authenticate, authorize('ADMIN'));

  router.get('/', (req, res, next) => {
    void controller.listAll(req, res, next);
  });

  router.post('/', (req, res, next) => {
    void controller.create(req, res, next);
  });

  router.put('/:id', (req, res, next) => {
    void controller.update(req, res, next);
  });

  router.post('/:id/seats', (req, res, next) => {
    void controller.addSeats(req, res, next);
  });

  router.delete('/:id', (req, res, next) => {
    void controller.remove(req, res, next);
  });

  return router;
}
