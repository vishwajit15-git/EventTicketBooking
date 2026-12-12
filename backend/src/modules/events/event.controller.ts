import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { ValidationError } from '../../shared/errors/app-error.js';
import {
  addSeatsSchema,
  adminListEventsQuerySchema,
  createEventSchema,
  eventIdParamSchema,
  listEventsQuerySchema,
  updateEventSchema,
} from './event.schema.js';
import type { EventService } from './event.service.js';

function parseWithSchema<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError('Request validation failed.', parsed.error.issues);
  }
  return parsed.data;
}

export function createEventController(eventService: EventService) {
  return {
    listUpcoming: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = parseWithSchema(listEventsQuerySchema, req.query);
        const result = await eventService.listUpcomingEvents(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    getById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { id } = parseWithSchema(eventIdParamSchema, req.params);
        const event = await eventService.getEventById(id);
        res.status(200).json({ data: event });
      } catch (err) {
        next(err);
      }
    },

    listAll: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = parseWithSchema(adminListEventsQuerySchema, req.query);
        const result = await eventService.listAllEvents(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = parseWithSchema(createEventSchema, req.body);
        const event = await eventService.createEvent(input);
        res.status(201).json({ data: event });
      } catch (err) {
        next(err);
      }
    },

    update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { id } = parseWithSchema(eventIdParamSchema, req.params);
        const input = parseWithSchema(updateEventSchema, req.body);
        const event = await eventService.updateEvent(id, input);
        res.status(200).json({ data: event });
      } catch (err) {
        next(err);
      }
    },

    addSeats: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { id } = parseWithSchema(eventIdParamSchema, req.params);
        const { seatsToAdd } = parseWithSchema(addSeatsSchema, req.body);
        const event = await eventService.addSeats(id, seatsToAdd);
        res.status(200).json({ data: event });
      } catch (err) {
        next(err);
      }
    },

    remove: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { id } = parseWithSchema(eventIdParamSchema, req.params);
        await eventService.deleteEvent(id);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  };
}
