import { describe, expect, it } from 'vitest';
import { buildPoolConfig, DB_POOL_DEFAULTS } from '../src/shared/db/prisma.js';

describe('PostgreSQL pool configuration', () => {
  it('configures explicit pool bounds and PostgreSQL operation timeouts', () => {
    const config = buildPoolConfig('postgresql://user:pass@127.0.0.1:5432/event_booking_test');

    expect(config.connectionString).toBe(
      'postgresql://user:pass@127.0.0.1:5432/event_booking_test',
    );
    expect(config.max).toBe(10);
    expect(config.idleTimeoutMillis).toBe(10_000);
    expect(config.connectionTimeoutMillis).toBe(5_000);
    expect(config.lock_timeout).toBe(2_000);
    expect(config.statement_timeout).toBe(10_000);
    expect(DB_POOL_DEFAULTS).toEqual({
      max: 10,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      lock_timeout: 2_000,
      statement_timeout: 10_000,
    });
  });
});
