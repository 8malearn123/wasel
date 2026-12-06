import { describe, expect, it } from 'vitest';
import { addDays, dayIn, inRange, isIsoDate, resolvePreset, SHOP_TIME_ZONE, startOfMonth, startOfWeek } from './period';

// 2026-12-06 is a Sunday: the first day of the Saudi week.
const SUNDAY = '2026-12-06';

describe('isIsoDate', () => {
  it.each([
    ['2026-12-06', true],
    ['2028-02-29', true],
    ['2026-02-29', false],
    ['2026-02-30', false],
    ['2026-13-01', false],
    ['2026-1-5', false],
    ['06/12/2026', false],
  ])('%s → %s', (value, expected) => {
    expect(isIsoDate(value)).toBe(expected);
  });
});

describe('calendar arithmetic', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('starts the week on Sunday', () => {
    expect(startOfWeek(SUNDAY)).toBe(SUNDAY);
    expect(startOfWeek('2026-12-10')).toBe(SUNDAY); // Thursday
    expect(startOfWeek('2026-12-12')).toBe(SUNDAY); // Saturday, the week's last day
    expect(startOfWeek('2026-12-05')).toBe('2026-11-29'); // the Saturday before
  });

  it('starts the week on another day when asked', () => {
    expect(startOfWeek('2026-12-10', 1)).toBe('2026-12-07'); // Monday
  });

  it('finds the first of the month', () => {
    expect(startOfMonth('2026-12-06')).toBe('2026-12-01');
  });
});

describe('resolvePreset', () => {
  it('today and yesterday are one day each', () => {
    expect(resolvePreset('today', SUNDAY)).toEqual({ from: SUNDAY, to: SUNDAY });
    expect(resolvePreset('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
  });

  it('this week runs from Sunday to today', () => {
    expect(resolvePreset('this_week', '2026-12-09')).toEqual({ from: SUNDAY, to: '2026-12-09' });
  });

  it('this month runs from the first to today', () => {
    expect(resolvePreset('this_month', '2026-12-09')).toEqual({ from: '2026-12-01', to: '2026-12-09' });
  });
});

describe('dayIn', () => {
  it('reads the business day in Riyadh (UTC+3), not in the browser', () => {
    expect(dayIn(SHOP_TIME_ZONE, '2026-12-05T20:59:59Z')).toBe('2026-12-05');
    expect(dayIn(SHOP_TIME_ZONE, '2026-12-05T21:00:00Z')).toBe('2026-12-06');
  });
});

describe('inRange', () => {
  it('includes both ends and lets an open end through', () => {
    expect(inRange('2026-12-01', { from: '2026-12-01', to: '2026-12-06' })).toBe(true);
    expect(inRange('2026-12-06', { from: '2026-12-01', to: '2026-12-06' })).toBe(true);
    expect(inRange('2026-12-07', { from: '2026-12-01', to: '2026-12-06' })).toBe(false);
    expect(inRange('2020-01-01', { from: null, to: '2026-12-06' })).toBe(true);
    expect(inRange('2026-11-30', { from: '2026-12-01', to: null })).toBe(false);
  });
});
