import 'dotenv/config';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { AuthService } from './modules/auth/auth.service.js';
import { BookingService } from './modules/bookings/booking.service.js';
import { PrismaBookingRepository } from './modules/bookings/prisma-booking.repository.js';
import { EventService } from './modules/events/event.service.js';
import { PrismaEventRepository } from './modules/events/prisma-event.repository.js';
import { PrismaUserRepository } from './modules/users/prisma-user.repository.js';
import { SystemClock } from './shared/clock/clock.js';
import { checkDatabaseHealth, disconnectDatabase, getPrismaClient } from './shared/db/prisma.js';
import {
  ensureDatabaseReadyOrExit,
  waitForDatabaseReady,
} from './shared/db/startup-db-check.js';
import { createGracefulShutdown } from './shared/http/graceful-shutdown.js';
import { createAuthenticateMiddleware } from './shared/middleware/authenticate.js';
import {
  createLoginRateLimiter,
  createRegisterRateLimiter,
} from './shared/middleware/rate-limit.js';
import { Argon2PasswordHasher } from './shared/security/password-hasher.js';
import { JwtTokenService } from './shared/security/token-service.js';

async function main(): Promise<void> {
  const env = parseEnv();
  const prisma = getPrismaClient();

  const dbReady = await ensureDatabaseReadyOrExit({
    waitForDb: () =>
      waitForDatabaseReady({
        probe: async () => {
          await prisma.$queryRaw`SELECT 1`;
        },
      }),
    disconnect: disconnectDatabase,
    exit: (code) => {
      process.exit(code);
    },
  });
  if (!dbReady) {
    return;
  }

  const corsOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const clock = new SystemClock();
  const userRepository = new PrismaUserRepository(prisma);
  const eventRepository = new PrismaEventRepository(prisma);
  const bookingRepository = new PrismaBookingRepository(prisma, clock);
  const passwordHasher = new Argon2PasswordHasher();
  const tokenService = new JwtTokenService({
    secret: env.JWT_SECRET,
    expiresIn: env.JWT_EXPIRES_IN,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });
  const authService = new AuthService({ userRepository, passwordHasher, tokenService });
  const eventService = new EventService({ eventRepository, clock });
  const bookingService = new BookingService({ bookingRepository, clock });
  const loginRateLimiter = createLoginRateLimiter();
  const registerRateLimiter = createRegisterRateLimiter();
  const authenticate = createAuthenticateMiddleware({ tokenService, userRepository });

  let shuttingDown = false;

  const app = createApp({
    corsOrigins,
    checkDbHealth: () => checkDatabaseHealth(prisma),
    isShuttingDown: () => shuttingDown,
    trustProxy: env.TRUST_PROXY,
    authService,
    loginRateLimiter,
    registerRateLimiter,
    authenticate,
    eventService,
    bookingService,
  });

  const server = app.listen(env.PORT, () => {
    console.log(`API server listening on port ${String(env.PORT)} (${env.NODE_ENV})`);
  });

  const shutdown = createGracefulShutdown({
    server,
    disconnect: disconnectDatabase,
    exit: (code) => {
      process.exit(code);
    },
  });

  process.on('SIGINT', () => {
    shuttingDown = true;
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    shuttingDown = true;
    void shutdown('SIGTERM');
  });
}

void main();
