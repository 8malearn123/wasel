/**
 * Date ranges for filters: «اليوم», «أمس», «هذا الأسبوع», «هذا الشهر» and a
 * custom range picked with two native date inputs.
 *
 * Days are business days in the shop's time zone (contracts 1.8: Asia/Riyadh
 * by default; `businessDayOf` from @/i18n gives today's), written YYYY-MM-DD.
 * The arithmetic is on calendar days only, so it never depends on the
 * browser's own time zone or on daylight saving.
 */

import type { DesignStrings } from '../strings';
import type { PeriodValue } from './view';

export const periodPresets = ['today', 'yesterday', 'this_week', 'this_month', 'custom'] as const;
export type PeriodPreset = (typeof periodPresets)[number];
export type RelativePreset = Exclude<PeriodPreset, 'custom'>;

/** A calendar day, YYYY-MM-DD. */
export type IsoDate = string;

/** Inclusive at both ends. A missing end is open: «from the 1st», «until the 6th». */
export interface DateRange {
  from: IsoDate | null;
  to: IsoDate | null;
}

/**
 * The first day of the week, 0 for Sunday. Saudi Arabia's week starts on
 * Sunday (CLDR's firstDay for SA, checked in period.test.ts, and the
 * Sunday–Thursday working week), so «هذا الأسبوع» is Sunday to today.
 */
export const SAUDI_WEEK_START = 0;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** True for a real calendar day written YYYY-MM-DD («2026-02-30» is not one). */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function toUtc(date: IsoDate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The day `days` after (or before, when negative) `date`. */
export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtc(toUtc(date) + days * DAY_MS);
}

/** The first day of the week that holds `date`. */
export function startOfWeek(date: IsoDate, weekStartsOn: number = SAUDI_WEEK_START): IsoDate {
  const weekday = new Date(toUtc(date)).getUTCDay();
  return addDays(date, -((weekday - weekStartsOn + 7) % 7));
}

export function startOfMonth(date: IsoDate): IsoDate {
  return `${date.slice(0, 8)}01`;
}

/** The days a relative preset covers, from today in the shop. */
export function resolvePreset(
  preset: RelativePreset,
  today: IsoDate,
  weekStartsOn: number = SAUDI_WEEK_START,
): { from: IsoDate; to: IsoDate } {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const yesterday = addDays(today, -1);
      return { from: yesterday, to: yesterday };
    }
    case 'this_week':
      return { from: startOfWeek(today, weekStartsOn), to: today };
    case 'this_month':
      return { from: startOfMonth(today), to: today };
  }
}

/** True when `day` is inside the range (inclusive; an open end lets everything through). */
export function inRange(day: IsoDate, range: DateRange): boolean {
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

/** A period as words: «هذا الأسبوع», «1 ديسمبر 2026 – 6 ديسمبر 2026», «من 1 ديسمبر 2026». */
export function describePeriod(value: PeriodValue, strings: DesignStrings): string {
  return value.preset === 'custom' ? strings.filters.range(value.from, value.to) : strings.filters.period[value.preset];
}
