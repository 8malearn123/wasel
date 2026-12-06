import { afterEach, describe, expect, it } from 'vitest';
import { ar } from './catalogs/ar';
import { en } from './catalogs/en';
import { businessDayOf, createDateFormat } from './format-date';

const format = { ar: createDateFormat('ar', ar), en: createDateFormat('en', en) };

/** Monday 7 December 2026, 9:05 in the evening in Riyadh (UTC+3). */
const evening = '2026-12-07T18:05:00Z';

describe('dates and times, in Riyadh', () => {
  it('write the date in the Gregorian calendar, day first', () => {
    expect(format.ar.date(evening)).toBe('7 ديسمبر 2026');
    expect(format.en.date(evening)).toBe('7 Dec 2026');
  });

  it('write the time on a 12-hour clock', () => {
    expect(format.ar.time(evening)).toBe('9:05 م');
    expect(format.en.time(evening)).toBe('9:05 PM');
    expect(format.ar.time('2026-12-07T09:30:00+03:00')).toBe('9:30 ص');
  });

  it('put the date and the time together', () => {
    expect(format.ar.dateTime(evening)).toBe('7 ديسمبر 2026، 9:05 م');
    expect(format.en.dateTime(evening)).toBe('7 Dec 2026, 9:05 PM');
    expect(format.ar.dateTime(evening, { year: false })).toBe('7 ديسمبر، 9:05 م');
  });

  it('name the weekday, alone or with the date', () => {
    expect(format.ar.weekday(evening)).toBe('الاثنين');
    expect(format.en.weekday(evening)).toBe('Monday');
    expect(format.ar.date(evening, { weekday: true })).toBe('الاثنين، 7 ديسمبر 2026');
    expect(format.en.date(evening, { weekday: true, year: false })).toBe('Monday, 7 Dec');
  });

  it('never use the Hijri calendar, even in Ramadan', () => {
    // 15 February 2027 is in Ramadan 1448.
    expect(format.ar.date('2027-02-15T09:00:00Z')).toBe('15 فبراير 2027');
    expect(format.en.date('2027-02-15T09:00:00Z')).toBe('15 Feb 2027');
  });

  it('count the day in Riyadh: 21:30 UTC is already the next day', () => {
    expect(format.ar.date('2026-12-06T21:30:00Z')).toBe('7 ديسمبر 2026');
    expect(format.ar.time('2026-12-06T21:30:00Z')).toBe('12:30 ص');
  });

  it('use the shop’s own time zone when it has one', () => {
    const dubai = createDateFormat('en', en, 'Asia/Dubai');
    expect(dubai.time(evening)).toBe('10:05 PM');
  });

  it('reject a moment without its offset, and a day that does not exist', () => {
    expect(() => format.ar.date('2026-12-07T09:05:00')).toThrow(RangeError);
    expect(() => format.ar.date('2026-02-30')).toThrow(RangeError);
    expect(() => format.ar.time('2026-12-07')).toThrow(RangeError);
    expect(() => format.ar.date('soon')).toThrow(RangeError);
  });
});

describe('business days (YYYY-MM-DD)', () => {
  it('are shown as they are, whatever the time zone', () => {
    for (const timeZone of ['Pacific/Kiritimati', 'Asia/Riyadh', 'Pacific/Honolulu']) {
      expect(createDateFormat('ar', ar, timeZone).date('2026-12-07')).toBe('7 ديسمبر 2026');
      expect(createDateFormat('en', en, timeZone).weekday('2026-12-07')).toBe('Monday');
    }
  });

  it('are counted in Riyadh time', () => {
    expect(businessDayOf('2026-12-06T20:59:59Z')).toBe('2026-12-06');
    expect(businessDayOf('2026-12-06T21:00:00Z')).toBe('2026-12-07');
    expect(businessDayOf(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01-01');
    expect(businessDayOf('2026-12-07T01:00:00+03:00')).toBe('2026-12-07');
    expect(businessDayOf('2026-12-06T21:30:00Z', 'Europe/London')).toBe('2026-12-06');
  });
});

describe('the device’s time zone', () => {
  // Tests run in Node, where setting TZ changes the zone Date and Intl use by default.
  const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
  const deviceZone = env.TZ;
  afterEach(() => {
    if (deviceZone === undefined) delete env.TZ;
    else env.TZ = deviceZone;
  });

  it.each(['America/Los_Angeles', 'Asia/Tokyo', 'UTC'])('changes nothing (%s)', (timeZone) => {
    env.TZ = timeZone;
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(timeZone);
    expect(format.ar.dateTime('2026-12-06T21:30:00Z')).toBe('7 ديسمبر 2026، 12:30 ص');
    expect(businessDayOf('2026-12-06T21:30:00Z')).toBe('2026-12-07');
    expect(format.en.date('2026-12-07')).toBe('7 Dec 2026');
  });
});

describe('relative time', () => {
  const now = '2026-12-07T12:00:00+03:00';

  it.each([
    ['2026-12-07T11:59:30+03:00', 'الآن', 'just now'],
    ['2026-12-07T11:59:00+03:00', 'منذ دقيقة', '1 minute ago'],
    ['2026-12-07T11:58:00+03:00', 'منذ دقيقتين', '2 minutes ago'],
    ['2026-12-07T11:55:00+03:00', 'منذ 5 دقائق', '5 minutes ago'],
    ['2026-12-07T11:45:00+03:00', 'منذ 15 دقيقة', '15 minutes ago'],
    ['2026-12-07T11:00:00+03:00', 'منذ ساعة', '1 hour ago'],
    ['2026-12-07T09:00:00+03:00', 'منذ 3 ساعات', '3 hours ago'],
    ['2026-12-06T22:00:00+03:00', 'منذ 14 ساعة', '14 hours ago'],
    ['2026-12-06T08:00:00+03:00', 'أمس', 'yesterday'],
    ['2026-12-05T12:00:00+03:00', 'منذ يومين', '2 days ago'],
    ['2026-12-04T12:00:00+03:00', 'منذ 3 أيام', '3 days ago'],
    ['2026-11-30T12:00:00+03:00', '30 نوفمبر 2026', '30 Nov 2026'],
    ['2026-12-07T12:05:00+03:00', 'بعد 5 دقائق', 'in 5 minutes'],
    ['2026-12-07T14:00:00+03:00', 'بعد ساعتين', 'in 2 hours'],
    ['2026-12-08T12:00:00+03:00', 'غدًا', 'tomorrow'],
  ])('%s', (moment, arabic, english) => {
    expect(format.ar.relative(moment, now)).toBe(arabic);
    expect(format.en.relative(moment, now)).toBe(english);
  });

  it('counts days by the calendar in Riyadh, not by 24 hours', () => {
    // 26 hours before 1 in the morning is the day before yesterday.
    expect(format.ar.relative('2026-12-05T23:00:00+03:00', '2026-12-07T01:00:00+03:00')).toBe('منذ يومين');
  });

  it('uses the time now when not told', () => {
    expect(format.ar.relative(new Date())).toBe('الآن');
  });
});
