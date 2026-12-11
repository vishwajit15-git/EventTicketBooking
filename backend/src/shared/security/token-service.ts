import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import type { JwtDuration } from '../../config/env.js';
import type { UserRole } from '../../modules/users/user.domain.js';
import { UnauthorizedError, ValidationError } from '../errors/app-error.js';

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
}

export interface TokenService {
  sign(claims: AccessTokenClaims): string;
  verify(token: string): AccessTokenClaims;
}

export interface JwtTokenConfig {
  secret: string;
  expiresIn: JwtDuration;
  issuer: string;
  audience: string;
}

const accessTokenClaimsSchema = z.object({
  sub: z.string().trim().min(1, 'Token subject must be a non-empty string'),
  role: z.enum(['USER', 'ADMIN']),
});

const jwtPayloadSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(['USER', 'ADMIN']),
  iat: z.number().finite(),
  exp: z.number().finite(),
});

/**
 * HS256 JWT service enforcing signature, issuer, audience, expiration, and payload claim validation.
 */
export class JwtTokenService implements TokenService {
  constructor(private readonly config: JwtTokenConfig) {}

  sign(claims: AccessTokenClaims): string {
    const parsedClaims = accessTokenClaimsSchema.safeParse(claims);
    if (!parsedClaims.success) {
      throw new ValidationError('Invalid token claims.', parsedClaims.error.issues);
    }

    const options: SignOptions = {
      algorithm: 'HS256',
      subject: parsedClaims.data.sub,
      issuer: this.config.issuer,
      audience: this.config.audience,
      expiresIn: this.config.expiresIn,
    };

    return jwt.sign({ role: parsedClaims.data.role }, this.config.secret, options);
  }

  verify(token: string): AccessTokenClaims {
    try {
      const decoded = jwt.verify(token, this.config.secret, {
        algorithms: ['HS256'],
        issuer: this.config.issuer,
        audience: this.config.audience,
      });

      const parsed = jwtPayloadSchema.safeParse(decoded);
      if (!parsed.success) {
        throw new UnauthorizedError('Invalid authentication token.', 'INVALID_TOKEN');
      }

      return {
        sub: parsed.data.sub,
        role: parsed.data.role,
      };
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        throw err;
      }
      throw new UnauthorizedError('Invalid or expired authentication token.', 'INVALID_TOKEN');
    }
  }
}
