import type { PublicUserDTO } from '../../modules/auth/auth.domain.js';

declare global {
  namespace Express {
    interface Request {
      user?: PublicUserDTO;
    }
  }
}
