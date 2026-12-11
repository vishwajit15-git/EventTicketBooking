import { z } from 'zod';

export type JwtDuration = `${number}${'s' | 'm' | 'h' | 'd' | 'w'}`;

const jwtDurationSchema = z
  .string()
  .regex(
    /^[1-9]\d*(?:s|m|h|d|w)$/,
    'JWT_EXPIRES_IN must be a positive duration like 15m, 1h, or 7d',
  )
  .transform((val): JwtDuration => val as JwtDuration);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  // Structural minimum length guard; production secrets must be generated with crypto.randomBytes(32).
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: jwtDurationSchema.default('1h'),
  JWT_ISSUER: z.string().min(1).default('event-ticket-booking-api'),
  JWT_AUDIENCE: z.string().min(1).default('event-ticket-booking-client'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Parses and validates environment variables. Fails fast on missing/invalid config.
 */
export function parseEnv(rawEnv: NodeJS.ProcessEnv = process.env): AppEnv {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}
