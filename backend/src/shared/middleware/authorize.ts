import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { UserRole } from '../../modules/users/user.domain.js';
import { ForbiddenError, UnauthorizedError } from '../errors/app-error.js';

/**
 * Enforces role-based authorization using the DB-backed req.user.role attached by authenticate.
 */
export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required.', 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError());
      return;
    }

    next();
  };
}
