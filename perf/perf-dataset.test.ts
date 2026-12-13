import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PERF_SEED,
  generatePerfDataset,
  getBenchmarkEventCodes,
  getBenchmarkUserEmails,
  PERF_ADMIN_COUNT,
  PERF_BOOKINGS_TOTAL,
  PERF_PAST_COUNT,
  PERF_SOLD_OUT_COUNT,
  PERF_UPCOMING_AVAILABLE_COUNT,
  PERF_USER_COUNT,
  validateGeneratedDataset,
  validatePerfDatabaseUrl,
} from './perf-dataset.js';

function normalizeDatasetForComparison(dataset: ReturnType<typeof generatePerfDataset>) {
  const userEmailById = new Map(dataset.users.map((u) => [u.id, u.email]));
  const eventCodeById = new Map(dataset.events.map((e) => [e.id, e.eventCode]));
  return {
    users: dataset.users.map(({ email, name, role }) => ({ email, name, role })),
    events: dataset.events.map(({ id: _id, ...rest }) => rest),
    bookings: dataset.bookings.map(({ id: _id, userId, eventId, ...rest }) => ({
      userEmail: userEmailById.get(userId),
      eventCode: eventCodeById.get(eventId),
      ...rest,
    })),
  };
}

describe('Performance dataset generator and safety guards', () => {
  const FIXED_TIME_MS = Date.parse('2026-12-13T00:00:00.000Z');
  const DUMMY_HASH = '$argon2id$v=19$m=65536,t=3,p=1$dummy$dummy';

  it('produces identical business data for the same seed and reference time even with randomUUID(), and different data for a different seed', () => {
    const a = generatePerfDataset({
      seed: DEFAULT_PERF_SEED,
      referenceTimeMs: FIXED_TIME_MS,
      passwordHash: DUMMY_HASH,
    });
    const b = generatePerfDataset({
      seed: DEFAULT_PERF_SEED,
      referenceTimeMs: FIXED_TIME_MS,
      passwordHash: DUMMY_HASH,
    });
    const c = generatePerfDataset({
      seed: DEFAULT_PERF_SEED + 1,
      referenceTimeMs: FIXED_TIME_MS,
      passwordHash: DUMMY_HASH,
    });

    expect(normalizeDatasetForComparison(a)).toEqual(normalizeDatasetForComparison(b));
    expect(normalizeDatasetForComparison(a)).not.toEqual(normalizeDatasetForComparison(c));
  });

  it('enforces exact user, event, and booking distributions and invariants', () => {
    const dataset = generatePerfDataset({
      seed: DEFAULT_PERF_SEED,
      referenceTimeMs: FIXED_TIME_MS,
      passwordHash: DUMMY_HASH,
    });

    expect(dataset.users).toHaveLength(PERF_USER_COUNT + PERF_ADMIN_COUNT);
    expect(dataset.users.filter((u) => u.role === 'USER')).toHaveLength(PERF_USER_COUNT);
    expect(dataset.users.filter((u) => u.role === 'ADMIN')).toHaveLength(PERF_ADMIN_COUNT);

    const upcoming = dataset.events.filter((e) => e.eventCode.startsWith('PERF-UP-'));
    const soldOut = dataset.events.filter((e) => e.eventCode.startsWith('PERF-SO-'));
    const past = dataset.events.filter((e) => e.eventCode.startsWith('PERF-PAST-'));

    expect(upcoming).toHaveLength(PERF_UPCOMING_AVAILABLE_COUNT);
    expect(soldOut).toHaveLength(PERF_SOLD_OUT_COUNT);
    expect(past).toHaveLength(PERF_PAST_COUNT);

    for (const event of soldOut) {
      expect(event.totalCapacity).toBe(20);
      expect(event.availableSeats).toBe(0);
    }
    for (const event of upcoming) {
      expect(event.availableSeats).toBeGreaterThanOrEqual(1);
    }

    expect(dataset.bookings).toHaveLength(PERF_BOOKINGS_TOTAL);
    expect(dataset.bookings.filter((b) => b.status === 'CONFIRMED')).toHaveLength(8_000);
    expect(dataset.bookings.filter((b) => b.status === 'CANCELLED')).toHaveLength(2_000);
  });

  it('rejects unsafe database URLs and accepts only 127.0.0.1:5432/event_booking_perf', () => {
    expect(
      validatePerfDatabaseUrl('postgresql://postgres:pass@127.0.0.1:5432/event_booking_perf'),
    ).toContain('event_booking_perf');

    for (const badUrl of [
      undefined,
      '',
      'not-a-url',
      'mysql://postgres:pass@127.0.0.1:5432/event_booking_perf',
      'postgresql://postgres:pass@localhost:5432/event_booking_perf',
      'postgresql://postgres:pass@127.0.0.1:5433/event_booking_perf',
      'postgresql://postgres:pass@127.0.0.1:5432/event_booking_dev',
      'postgresql://postgres:pass@127.0.0.1:5432/event_booking_test',
      'postgresql://postgres:pass@127.0.0.1:5432/event_booking_e2e',
    ]) {
      expect(() => validatePerfDatabaseUrl(badUrl)).toThrow();
    }
  });

  it('builds exact benchmark email and event-code namespaces for scoped cleanup', () => {
    const emails = getBenchmarkUserEmails();
    const codes = getBenchmarkEventCodes();

    expect(emails).toHaveLength(1_002);
    expect(emails[0]).toBe('perf-user-0001@perf.test');
    expect(emails.at(-1)).toBe('perf-admin-02@perf.test');

    expect(codes).toHaveLength(2_000);
    expect(codes[0]).toBe('PERF-UP-0001');
    expect(codes.at(-1)).toBe('PERF-PAST-0500');
  });

  it('verifies foreign-key consistency and valid booking/cancellation timestamps', () => {
    const dataset = generatePerfDataset({
      seed: DEFAULT_PERF_SEED,
      referenceTimeMs: FIXED_TIME_MS,
      passwordHash: DUMMY_HASH,
    });

    const userIds = new Set(dataset.users.map((u) => u.id));
    const eventById = new Map(dataset.events.map((e) => [e.id, e]));

    for (const booking of dataset.bookings) {
      expect(userIds.has(booking.userId)).toBe(true);
      const event = eventById.get(booking.eventId);
      expect(event).toBeDefined();
      expect(booking.bookedAt.getTime()).toBeLessThanOrEqual(event!.dateTime.getTime());
      if (booking.status === 'CONFIRMED') {
        expect(booking.cancelledAt).toBeNull();
      } else {
        expect(booking.cancelledAt).not.toBeNull();
        expect(booking.cancelledAt!.getTime()).toBeGreaterThan(booking.bookedAt.getTime());
      }
    }
  });

  it('rejects corrupted datasets in validateGeneratedDataset()', () => {
    const dataset = generatePerfDataset({
      seed: DEFAULT_PERF_SEED,
      referenceTimeMs: FIXED_TIME_MS,
      passwordHash: DUMMY_HASH,
    });

    const corrupted = {
      ...dataset,
      bookings: dataset.bookings.map((b, idx) =>
        idx === 0 ? { ...b, totalPrice: b.totalPrice.add(1) } : b,
      ),
    };
    expect(() => validateGeneratedDataset(corrupted)).toThrow(/totalPrice mismatch/);
  });
});
