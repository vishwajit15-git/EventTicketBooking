import { Router } from 'express';
import { createAuthController } from './auth.controller.js';
import type { AuthService } from './auth.service.js';

export function createAuthRouter(authService: AuthService): Router {
  const router = Router();
  const controller = createAuthController(authService);

  router.post('/register', (req, res, next) => {
    void controller.register(req, res, next);
  });

  return router;
}
