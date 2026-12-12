import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../../shared/errors/app-error.js';
import { parseWithSchema } from '../../shared/validation/parse-with-schema.js';
import { loginSchema, registerSchema } from './auth.schema.js';
import type { AuthService } from './auth.service.js';

export function createAuthController(authService: AuthService) {
  return {
    register: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = parseWithSchema(registerSchema, req.body);
        const result = await authService.register(input);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },

    login: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = parseWithSchema(loginSchema, req.body);
        const result = await authService.login(input);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },

    me: (req: Request, res: Response, next: NextFunction): void => {
      if (!req.user) {
        next(new UnauthorizedError('Authentication required.', 'UNAUTHORIZED'));
        return;
      }

      res.status(200).json({ user: req.user });
    },
  };
}
