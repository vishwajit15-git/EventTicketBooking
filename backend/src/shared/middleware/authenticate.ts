import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { toPublicUser } from '../../modules/auth/auth.domain.js';
import type { UserRepository } from '../../modules/users/user.repository.js';
import { UnauthorizedError } from '../errors/app-error.js';
import type { TokenService } from '../security/token-service.js';

export interface AuthenticateDeps {
  tokenService: TokenService;
  userRepository: UserRepository;
}

const uuidSchema = z.string().uuid();

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }

  const parts = authorizationHeader.split(' ');
  if (parts.length !== 2) {
    return null;
  }

  const [scheme, token] = parts;
  if (!scheme || !token) {
    return null;
  }

  if (scheme.toLowerCase() !== 'bearer') {
    return null;
  }

  if (/\s/.test(token)) {
    return null;
  }

  return token;
}

/**
 * Verifies the Bearer JWT, validates UUID subject, loads the live DB user, and attaches req.user.
 */
export function createAuthenticateMiddleware(deps: AuthenticateDeps): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      next(new UnauthorizedError('Authentication required.', 'UNAUTHORIZED'));
      return;
    }

    let sub: string;
    try {
      const claims = deps.tokenService.verify(token);
      if (!uuidSchema.safeParse(claims.sub).success) {
        next(new UnauthorizedError('Invalid authentication token.', 'INVALID_TOKEN'));
        return;
      }
      sub = claims.sub;
    } catch (err) {
      next(err);
      return;
    }

    try {
      const user = await deps.userRepository.findById(sub);
      if (!user) {
        next(new UnauthorizedError('Invalid or expired authentication token.', 'INVALID_TOKEN'));
        return;
      }

      req.user = toPublicUser(user);
      next();
    } catch (err) {
      next(err);
    }
  };
}
