import { describe, expect, it } from 'vitest';
import { formatCurrency, toEndOfDayIso, toStartOfDayIso } from '../src/utils/format.js';

describe('format utilities', () => {
  it('formats INR currency and free events', () => {
    expect(formatCurrency(0)).toBe('Free');
    expect(formatCurrency(1250)).toContain('₹');
    expect(formatCurrency(1250)).toContain('1,250');
  });

  it('rejects non-finite currency amounts', () => {
    expect(() => formatCurrency(Number.NaN)).toThrow(RangeError);
    expect(() => formatCurrency(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('accepts valid leap-year dates', () => {
    expect(toStartOfDayIso('2024-02-29')).toBeDefined();
    expect(toEndOfDayIso('2024-02-29')).toBeDefined();
  });

  it.each([
    '2026-02-29',
    '2026-02-31',
    '2026-13-01',
    '2026-00-10',
    '2026-04-31',
    '26-04-30',
    '2026-4-03',
    '',
  ])('rejects invalid date input: %s', (date) => {
    expect(toStartOfDayIso(date)).toBeUndefined();
    expect(toEndOfDayIso(date)).toBeUndefined();
  });

  it('returns start and end boundaries for a valid date', () => {
    expect(toStartOfDayIso('2026-12-12')).toBeDefined();
    expect(toEndOfDayIso('2026-12-12')).toBeDefined();
  });
});
