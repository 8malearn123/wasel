import { formatNumber } from './format-number';
import type { Language } from './languages';
import { LOCALES, SHOP_TIME_ZONE } from './locale';
import { selectPluralForm, type PluralForms } from './plural';
import { fill } from './template';
import type { Catalog } from './types';

/**
 * Dates and times, always Gregorian and always in the shop's time zone
 * (Asia/Riyadh unless the shop says otherwise), never the device's.
 *
 * Intl gives the words (month and weekday names, AM and PM) and the catalog
 * gives the order (`format.*`), so Chrome and Safari write the same thing:
 * «7 ديسمبر 2026، 9:05 م» and "7 Dec 2026, 9:05 PM".
 */

/** A moment: a Date, epoch milliseconds, or an ISO 8601 `ts` with its offset («2026-12-07T09:05:00+03:00»). */
export type Instant = Date | number | string;

/** A moment, or a business day as `YYYY-MM-DD` (contracts' `date`), which is shown as it is. */
export type DateValue = Instant;

export interface DateFormatOptions {
  /** «الاثنين، 7 ديسمبر 2026». */
  weekday?: boolean;
  /** false: «7 ديسمبر», for dates in the current year. */
  year?: boolean;
}

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A `ts` must say its offset; without one, the device's time zone would decide the moment. */
const WITH_OFFSET = /T.*(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** From this many days on, format.relative shows the date itself. */
const RELATIVE_DAYS = 7;

function toInstant(value: Instant): Date {
  if (typeof value === 'string' && !WITH_OFFSET.test(value)) {
    throw new RangeError(
      `PIXA dates: «${value}» is not a moment with its offset. A business day (YYYY-MM-DD) has no time; a ts needs Z or +03:00.`,
    );
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError(`PIXA dates: not a date: ${String(value)}`);
  return date;
}

/** What to format, and in which zone: a business day is formatted at noon UTC, so no zone can move it. */
interface Moment {
  date: Date;
  timeZone: string;
}

function toMoment(value: DateValue, timeZone: string): Moment {
  if (typeof value === 'string') {
    const match = CALENDAR_DATE.exec(value);
    if (match) {
      const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
      const date = new Date(Date.UTC(year, month - 1, day, 12));
      if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        throw new RangeError(`PIXA dates: no such day: ${value}`);
      }
      return { date, timeZone: 'UTC' };
    }
  }
  return { date: toInstant(value), timeZone };
}

interface DateParts {
  weekday: string;
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
  dayPeriod: string;
}

const PART_NAMES = new Set<string>(['weekday', 'day', 'month', 'year', 'hour', 'minute', 'dayPeriod']);

const partFormats = new Map<string, Intl.DateTimeFormat>();

/** Every part of a moment in one call, in the language's words and Latin digits. */
function partsOf({ date, timeZone }: Moment, language: Language): DateParts {
  const key = `${language} ${timeZone}`;
  let format = partFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(LOCALES[language], {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h12',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    partFormats.set(key, format);
  }
  const parts: DateParts = { weekday: '', day: '', month: '', year: '', hour: '', minute: '', dayPeriod: '' };
  for (const part of format.formatToParts(date)) {
    if (PART_NAMES.has(part.type)) parts[part.type as keyof DateParts] = part.value;
  }
  return parts;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * The business day a moment falls on, as `YYYY-MM-DD` in the shop's time
 * zone (contracts 1.8): 2026-12-06T21:30Z is 7 December in Riyadh.
 */
export function businessDayOf(value: Instant, timeZone: string = SHOP_TIME_ZONE): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormats.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(toInstant(value)).map((part) => [part.type, part.value]));
  return `${parts.year ?? ''}-${parts.month ?? ''}-${parts.day ?? ''}`;
}

/** Whole days from one business day to another: ('2026-12-05', '2026-12-07') → 2. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The formatters of one language, bound to its catalog and the shop's time zone. */
export interface DateFormat {
  /** «7 ديسمبر 2026» / "7 Dec 2026"; a `YYYY-MM-DD` business day is shown as it is. */
  date: (value: DateValue, options?: DateFormatOptions) => string;
  /** «9:05 م» / "9:05 PM". */
  time: (value: Instant) => string;
  /** «7 ديسمبر 2026، 9:05 م» / "7 Dec 2026, 9:05 PM". */
  dateTime: (value: Instant, options?: Pick<DateFormatOptions, 'year'>) => string;
  /** «الاثنين» / "Monday". */
  weekday: (value: DateValue) => string;
  /**
   * How long ago, or how soon: «الآن», «منذ 5 دقائق», «منذ 3 ساعات», «أمس»,
   * «منذ 3 أيام», «بعد دقيقتين», «غدًا»; from a week away, the date. Days
   * are calendar days in the shop's time zone. Pass the server's time as
   * `now` when you have it: the demo's clock is not the device's
   * (contracts 1.8).
   */
  relative: (value: Instant, now?: Instant) => string;
}

export function createDateFormat(language: Language, messages: Catalog, timeZone: string = SHOP_TIME_ZONE): DateFormat {
  const patterns = messages.format;

  function date(value: DateValue, { weekday = false, year = true }: DateFormatOptions = {}): string {
    const parts = partsOf(toMoment(value, timeZone), language);
    const pattern = weekday
      ? year
        ? patterns.weekdayDate
        : patterns.weekdayDayMonth
      : year
        ? patterns.date
        : patterns.dayMonth;
    return fill(pattern, { ...parts });
  }

  function time(value: Instant): string {
    return fill(patterns.time, { ...partsOf({ date: toInstant(value), timeZone }, language) });
  }

  function counted(forms: PluralForms, count: number): string {
    return fill(selectPluralForm(language, count, forms), { count: formatNumber(count, language) });
  }

  return {
    date,
    time,
    dateTime: (value, { year = true } = {}) =>
      fill(patterns.dateTime, { date: date(value, { year }), time: time(value) }),
    weekday: (value) => partsOf(toMoment(value, timeZone), language).weekday,
    relative: (value, now = Date.now()) => {
      const at = toInstant(value);
      const from = toInstant(now);
      const difference = at.getTime() - from.getTime();
      const distance = Math.abs(difference);
      const future = difference > 0;
      const { time: words } = messages;

      if (distance < MINUTE_MS) return words.justNow;
      if (distance < HOUR_MS) {
        return counted(future ? words.inMinutes : words.minutesAgo, Math.floor(distance / MINUTE_MS));
      }
      if (distance < DAY_MS) return counted(future ? words.inHours : words.hoursAgo, Math.floor(distance / HOUR_MS));
      const days = daysBetween(businessDayOf(from, timeZone), businessDayOf(at, timeZone));
      if (Math.abs(days) < RELATIVE_DAYS) return counted(days > 0 ? words.inDays : words.daysAgo, Math.abs(days));
      return date(at);
    },
  };
}
