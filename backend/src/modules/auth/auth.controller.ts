import type { NextFunction, Request, Response } from 'express';
import { ValidationError } from '../../shared/errors/app-error.js';
import { registerSchema } from './auth.schema.js';
import type { AuthService } from './auth.service.js';

export function createAuthController(authService: AuthService) {
  return {
    register: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = registerSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError('Request validation failed.', parsed.error.issues);
        }

        const result = await authService.register(parsed.data);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  };
}
