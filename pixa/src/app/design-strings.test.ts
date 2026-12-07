import { describe, expect, it } from 'vitest';
import { createFormat, createTranslator } from '@/i18n';
import { FSI, PDI } from '@/i18n/bidi';
import { ar } from '@/i18n/catalogs/ar';
import { en } from '@/i18n/catalogs/en';
import { designStrings } from './design-strings';

const arabic = designStrings(createTranslator('ar', ar), createFormat('ar', ar));
const english = designStrings(createTranslator('en', en), createFormat('en', en));

describe('the design system’s words, from the catalogs', () => {
  it.each([
    [0, 'لا نتائج'],
    [1, 'نتيجة واحدة'],
    [2, 'نتيجتان'],
    [3, '3 نتائج'],
    [10, '10 نتائج'],
    [11, '11 نتيجة'],
    [99, '99 نتيجة'],
    [100, '100 نتيجة'],
    [2000, '2,000 نتيجة'],
  ])('count %i rows in Arabic: «%s»', (count, text) => {
    expect(arabic.table.rowCount(count, count)).toBe(text);
  });

  it('say how many of all the rows the filters leave', () => {
    expect(arabic.table.rowCount(128, 2000)).toBe('128 من 2,000');
    expect(english.table.rowCount(128, 2000)).toBe('128 of 2,000');
    expect(english.table.rowCount(1, 1)).toBe('1 result');
  });

  it.each([
    [0, 'الفلاتر'],
    [1, 'الفلاتر، فلتر واحد مفعّل'],
    [2, 'الفلاتر، فلتران مفعّلان'],
    [3, 'الفلاتر، 3 فلاتر مفعّلة'],
    [12, 'الفلاتر، 12 فلترًا مفعّلًا'],
  ])('name the filters button with %i on: «%s»', (count, text) => {
    expect(arabic.filters.button(count)).toBe(text);
  });

  it('isolate a value that could move, so a row’s number stays with its name', () => {
    expect(arabic.table.selectRow('الفاتورة 1024')).toBe(`اختر ${FSI}الفاتورة 1024${PDI}`);
    // Plain Arabic words need no isolate.
    expect(arabic.filters.searchChip('عبدالله')).toBe('البحث: عبدالله');
  });

  it('build a summary chip in the language’s own order and commas', () => {
    expect(arabic.filters.chip('الحالة', ['مدفوعة', 'مسترجعة'])).toBe('الحالة: مدفوعة، مسترجعة');
    expect(english.filters.chip('Status', ['Paid', 'Returned'])).toBe('Status: Paid, Returned');
  });

  it('describe a custom range with the days as they read', () => {
    expect(arabic.filters.range('2026-12-01', '2026-12-06')).toBe(`${FSI}1 ديسمبر 2026${PDI} – ${FSI}6 ديسمبر 2026${PDI}`);
    expect(arabic.filters.range('2026-12-01', undefined)).toBe(`من ${FSI}1 ديسمبر 2026${PDI}`);
    expect(english.filters.range(undefined, '2026-12-06')).toBe('Until 6 Dec 2026');
  });

  it('format plain numbers and days through useFormat()', () => {
    expect(arabic.format.number(1250)).toBe('1,250');
    expect(arabic.format.day('2026-12-06')).toBe('6 ديسمبر 2026');
    expect(english.format.day('2026-12-06')).toBe('6 Dec 2026');
  });

  it('never confirm with «موافق»: the way back is «تراجع»', () => {
    expect(arabic.cancel).toBe('تراجع');
    expect(english.cancel).toBe('Go back');
  });
});
