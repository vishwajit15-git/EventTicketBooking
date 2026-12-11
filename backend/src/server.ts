import 'dotenv/config';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { AuthService } from './modules/auth/auth.service.js';
import { PrismaUserRepository } from './modules/users/prisma-user.repository.js';
import { checkDatabaseHealth, disconnectDatabase, getPrismaClient } from './shared/db/prisma.js';
import { Argon2PasswordHasher } from './shared/security/password-hasher.js';

async function main(): Promise<void> {
  const env = parseEnv();
  const prisma = getPrismaClient();

  const dbConnected = await checkDatabaseHealth(prisma);
  if (!dbConnected) {
    console.error('Failed to connect to PostgreSQL on startup.');
    process.exit(1);
  }

  const corsOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const userRepository = new PrismaUserRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const authService = new AuthService({ userRepository, passwordHasher });

  const app = createApp({
    corsOrigins,
    checkDbHealth: () => checkDatabaseHealth(prisma),
    authService,
  });

  const server = app.listen(env.PORT, () => {
    console.log(`API server listening on port ${String(env.PORT)} (${env.NODE_ENV})`);
  });

  const shutdown = (): void => {
    server.close(() => {
      void disconnectDatabase().finally(() => process.exit(0));
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
