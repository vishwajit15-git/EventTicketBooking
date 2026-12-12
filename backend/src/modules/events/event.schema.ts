import { z } from 'zod';
import { MAX_SEATS_TO_ADD, normalizeEventCode } from './event.domain.js';

const eventCodeSchema = z
  .string()
  .trim()
  .min(1, 'eventCode is required')
  .max(50, 'eventCode must be at most 50 characters')
  .transform(normalizeEventCode);

const eventNameSchema = z
  .string()
  .trim()
  .min(1, 'name is required')
  .max(200, 'name must be at most 200 characters');

const eventVenueSchema = z
  .string()
  .trim()
  .min(1, 'venue is required')
  .max(200, 'venue must be at most 200 characters');

const eventCategorySchema = z
  .string()
  .trim()
  .min(1, 'category is required')
  .max(100, 'category must be at most 100 characters');

const isoDateTimeWithOffsetSchema = z
  .string()
  .datetime({
    offset: true,
    message: 'dateTime must be a valid ISO-8601 datetime with an explicit timezone',
  })
  .transform((value) => new Date(value));

const ticketPriceSchema = z
  .number()
  .finite('ticketPrice must be a finite number')
  .min(0, 'ticketPrice must be non-negative')
  .refine(
    (value) => Number(value.toFixed(2)) === value,
    'ticketPrice must have at most 2 decimal places',
  );

export const createEventSchema = z
  .object({
    eventCode: eventCodeSchema,
    name: eventNameSchema,
    description: z.string().trim().nullable().optional(),
    venue: eventVenueSchema,
    category: eventCategorySchema,
    dateTime: isoDateTimeWithOffsetSchema,
    ticketPrice: ticketPriceSchema,
    availableSeats: z
      .number()
      .int('availableSeats must be an integer')
      .min(0, 'availableSeats must be non-negative'),
  })
  .strict();

export const updateEventSchema = z
  .object({
    eventCode: eventCodeSchema,
    name: eventNameSchema,
    description: z.string().trim().nullable(),
    venue: eventVenueSchema,
    category: eventCategorySchema,
    dateTime: isoDateTimeWithOffsetSchema,
    ticketPrice: ticketPriceSchema,
  })
  .strict();

export const addSeatsSchema = z
  .object({
    seatsToAdd: z
      .number()
      .int('seatsToAdd must be an integer')
      .min(1, 'seatsToAdd must be at least 1')
      .max(MAX_SEATS_TO_ADD, `seatsToAdd must be at most ${String(MAX_SEATS_TO_ADD)}`),
  })
  .strict();

export const eventIdParamSchema = z
  .object({
    id: z.string().uuid('Invalid event ID format'),
  })
  .strict();

const baseListEventsQuerySchema = z
  .object({
    name: z.string().trim().min(1).optional(),
    venue: z.string().trim().min(1).optional(),
    category: z.string().trim().min(1).optional(),
    startDate: isoDateTimeWithOffsetSchema.optional(),
    endDate: isoDateTimeWithOffsetSchema.optional(),
    minPrice: z.coerce.number().finite().min(0).optional(),
    maxPrice: z.coerce.number().finite().min(0).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate && data.startDate.getTime() > data.endDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'startDate must be less than or equal to endDate',
        path: ['startDate'],
      });
    }

    if (
      data.minPrice !== undefined &&
      data.maxPrice !== undefined &&
      data.minPrice > data.maxPrice
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'minPrice must be less than or equal to maxPrice',
        path: ['minPrice'],
      });
    }
  });

export const listEventsQuerySchema = baseListEventsQuerySchema;
export const adminListEventsQuerySchema = baseListEventsQuerySchema;

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type AddSeatsInput = z.infer<typeof addSeatsSchema>;
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
