import { describe, expect, it } from 'vitest';
import { businessDateOf, isBusinessDate } from '../src/domain/business-day.js';

describe('businessDateOf', () => {
  it.each([
    ['2026-12-11T20:00:00Z', '2026-12-11'],
    ['2026-12-12T00:30:00Z', '2026-12-11'],
    ['2026-12-12T04:59:59Z', '2026-12-11'],
    ['2026-12-12T05:00:00Z', '2026-12-12'],
    ['2026-07-12T03:59:59Z', '2026-07-11'],
    ['2026-07-12T04:00:00Z', '2026-07-12'],
    ['2026-01-01T00:10:00Z', '2025-12-31'],
    ['2026-03-01T04:00:00Z', '2026-02-28'],
    ['2026-03-29T03:30:00Z', '2026-03-28'],
    ['2026-03-29T04:00:00Z', '2026-03-29'],
    ['2026-10-25T04:59:59Z', '2026-10-24'],
    ['2026-10-25T05:00:00Z', '2026-10-25'],
  ])('puts %s on the business day %s of Madrid', (moment, expected) => {
    expect(businessDateOf(new Date(moment))).toBe(expected);
  });
});

describe('isBusinessDate', () => {
  it.each(['2026-12-07', '2028-02-29'])('accepts %s', (value) => expect(isBusinessDate(value)).toBe(true));
  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '26-12-07', '2026-12-7', '', 'tomorrow', '2026-12-07T00:00'])(
    'refuses %j',
    (value) => expect(isBusinessDate(value)).toBe(false),
  );
});
