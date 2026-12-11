import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    // PostgreSQL integration suites share event_booking_test and truncate tables in beforeEach;
    // disable file-level parallelism so suites never interfere with each other.
    fileParallelism: false,
  },
});
