import { describe, expect, it } from 'vitest';
import { designStrings } from './design-strings';

describe('design strings', () => {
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
  ])('counts %i rows in Arabic: «%s»', (count, text) => {
    expect(designStrings.table.rowCount(count, count)).toBe(text);
  });

  it('says how many of all the rows the filters leave', () => {
    expect(designStrings.table.rowCount(128, 2000)).toBe('128 من 2,000');
  });

  it.each([
    [1, 'فلتر واحد مفعّل'],
    [2, 'فلتران مفعّلان'],
    [3, '3 فلاتر مفعّلة'],
    [12, '12 فلترًا مفعّلًا'],
  ])('counts %i active filters: «%s»', (count, text) => {
    expect(designStrings.filters.activeCount(count)).toBe(text);
  });

  it('names a row’s checkbox and a summary chip’s remove button', () => {
    expect(designStrings.table.selectRow('الفاتورة 1024')).toBe('اختر الفاتورة 1024');
    expect(designStrings.filters.remove('الحالة: مدفوعة')).toBe('أزل «الحالة: مدفوعة»');
  });

  it('never confirms with «موافق»: the way back is «تراجع»', () => {
    expect(designStrings.cancel).toBe('تراجع');
  });
});
