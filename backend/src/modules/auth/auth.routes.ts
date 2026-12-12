import { Router, type RequestHandler } from 'express';
import { createAuthController } from './auth.controller.js';
import type { AuthService } from './auth.service.js';

export function createAuthRouter(
  authService: AuthService,
  loginRateLimiter: RequestHandler,
  registerRateLimiter: RequestHandler,
  authenticate: RequestHandler,
): Router {
  const router = Router();
  const controller = createAuthController(authService);

  router.post('/register', registerRateLimiter, (req, res, next) => {
    void controller.register(req, res, next);
  });

  router.post('/login', loginRateLimiter, (req, res, next) => {
    void controller.login(req, res, next);
  });

  router.get('/me', authenticate, (req, res, next) => {
    controller.me(req, res, next);
  });

  return router;
}
