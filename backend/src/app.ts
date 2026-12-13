import cors from 'cors';
import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { createBookingRouter } from './modules/bookings/booking.routes.js';
import type { BookingService } from './modules/bookings/booking.service.js';
import { createAdminEventRouter, createPublicEventRouter } from './modules/events/event.routes.js';
import type { EventService } from './modules/events/event.service.js';
import { errorHandler, notFoundHandler } from './shared/errors/app-error.js';
import { createRequestLogger } from './shared/middleware/request-logger.js';

export interface AppDependencies {
  corsOrigins: string[];
  checkDbHealth: () => Promise<boolean>;
  isShuttingDown?: () => boolean;
  trustProxy?: false | number;
  requestLogger?: RequestHandler;
  authService?: AuthService;
  loginRateLimiter?: RequestHandler;
  registerRateLimiter?: RequestHandler;
  authenticate?: RequestHandler;
  eventService?: EventService;
  bookingService?: BookingService;
}

const JSON_BODY_LIMIT = '16kb';
const ALLOWED_CORS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const ALLOWED_CORS_HEADERS = ['Content-Type', 'Authorization'];

/**
 * Creates the Express application with security headers, CORS, routes, and error handler.
 */
export function createApp(deps: AppDependencies): Express {
  if (deps.authService && !deps.loginRateLimiter) {
    throw new Error('loginRateLimiter is required when authService is provided.');
  }
  if (deps.authService && !deps.registerRateLimiter) {
    throw new Error('registerRateLimiter is required when authService is provided.');
  }
  if (deps.authService && !deps.authenticate) {
    throw new Error('authenticate is required when authService is provided.');
  }
  if (deps.eventService && !deps.authenticate) {
    throw new Error('authenticate is required when eventService is provided.');
  }
  if (deps.bookingService && !deps.authenticate) {
    throw new Error('authenticate is required when bookingService is provided.');
  }

  const app = express();

  // Keep proxy trust disabled unless explicitly configured with a bounded hop count.
  if (deps.trustProxy !== undefined && deps.trustProxy !== false) {
    app.set('trust proxy', deps.trustProxy);
  }

  app.use(deps.requestLogger ?? createRequestLogger());
  app.use(helmet());
  app.use(
    cors({
      origin: deps.corsOrigins,
      methods: ALLOWED_CORS_METHODS,
      allowedHeaders: ALLOWED_CORS_HEADERS,
      credentials: false,
    }),
  );
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.get('/api/v1/health', async (_req, res, next) => {
    try {
      const dbOk = await deps.checkDbHealth();
      if (!dbOk) {
        res.status(503).json({ status: 'error', db: 'disconnected' });
        return;
      }
      res.status(200).json({ status: 'ok', db: 'connected' });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/v1/health/live', (_req, res) => {
    if (deps.isShuttingDown?.()) {
      res.status(503).json({ status: 'shutting_down' });
      return;
    }
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/v1/health/ready', async (_req, res, next) => {
    try {
      if (deps.isShuttingDown?.()) {
        res.status(503).json({ status: 'shutting_down' });
        return;
      }
      const dbOk = await deps.checkDbHealth();
      if (!dbOk) {
        res.status(503).json({ status: 'error', db: 'disconnected' });
        return;
      }
      res.status(200).json({ status: 'ok', db: 'connected' });
    } catch (err) {
      next(err);
    }
  });

  if (deps.authService && deps.loginRateLimiter && deps.registerRateLimiter && deps.authenticate) {
    app.use(
      '/api/v1/auth',
      createAuthRouter(
        deps.authService,
        deps.loginRateLimiter,
        deps.registerRateLimiter,
        deps.authenticate,
      ),
    );
  }

  if (deps.eventService && deps.authenticate) {
    app.use('/api/v1/events', createPublicEventRouter(deps.eventService));
    app.use('/api/v1/admin/events', createAdminEventRouter(deps.eventService, deps.authenticate));
  }

  if (deps.bookingService && deps.authenticate) {
    app.use('/api/v1/bookings', createBookingRouter(deps.bookingService, deps.authenticate));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
