import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import type { AuthService } from './modules/auth/auth.service.js';
import { errorHandler } from './shared/errors/app-error.js';

export interface AppDependencies {
  corsOrigins: string[];
  checkDbHealth: () => Promise<boolean>;
  authService?: AuthService;
}

/**
 * Creates the Express application with security headers, CORS, routes, and error handler.
 */
export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: deps.corsOrigins,
    }),
  );
  app.use(express.json());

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

  if (deps.authService) {
    app.use('/api/v1/auth', createAuthRouter(deps.authService));
  }

  app.use(errorHandler);

  return app;
}
