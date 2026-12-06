import { describe, expect, it } from 'vitest';
import { ar } from './catalogs/ar';
import { en } from './catalogs/en';
import { pluralCategory, selectPluralForm } from './plural';
import { createTranslator } from './translate';

const t = { ar: createTranslator('ar', ar), en: createTranslator('en', en) };

describe('Arabic plural categories (Intl.PluralRules, CLDR)', () => {
  it.each([
    [0, 'zero'],
    [1, 'one'],
    [2, 'two'],
    [3, 'few'],
    [10, 'few'],
    [11, 'many'],
    [99, 'many'],
    [100, 'other'],
    [101, 'other'],
    [102, 'other'],
    [103, 'few'],
    [111, 'many'],
    [1000, 'other'],
    [1.5, 'other'],
  ] as const)('%d is %s', (count, category) => {
    expect(pluralCategory('ar', count)).toBe(category);
  });
});

describe('counted phrases in Arabic', () => {
  it.each([
    [0, 'لا أجهزة'],
    [1, 'جهاز واحد'],
    [2, 'جهازان'],
    [3, '3 أجهزة'],
    [10, '10 أجهزة'],
    [11, '11 جهازًا'],
    [99, '99 جهازًا'],
    [100, '100 جهاز'],
    [102, '102 جهاز'],
    [103, '103 أجهزة'],
    [1000, '1,000 جهاز'],
  ])('%d: «%s»', (count, text) => {
    expect(t.ar('counts.devices', { count })).toBe(text);
  });

  it('count time too: «منذ 5 دقائق», «منذ ساعتين», «منذ 11 يومًا»', () => {
    expect(t.ar('time.minutesAgo', { count: 5 })).toBe('منذ 5 دقائق');
    expect(t.ar('time.hoursAgo', { count: 2 })).toBe('منذ ساعتين');
    expect(t.ar('time.daysAgo', { count: 11 })).toBe('منذ 11 يومًا');
  });
});

describe('counted phrases in English', () => {
  it.each([
    [0, 'No devices'],
    [1, '1 device'],
    [2, '2 devices'],
    [11, '11 devices'],
    [1000, '1,000 devices'],
  ])('%d: "%s"', (count, text) => {
    expect(t.en('counts.devices', { count })).toBe(text);
  });
});

describe('selectPluralForm', () => {
  it('uses `zero` for exactly 0 when the phrase has one, in any language', () => {
    expect(selectPluralForm('en', 0, { zero: 'none', one: 'one', other: 'many' })).toBe('none');
    expect(selectPluralForm('en', 0, { one: 'one', other: 'many' })).toBe('many');
  });

  it('falls back to `other` for a form the phrase lacks', () => {
    expect(selectPluralForm('ar', 3, { one: 'one', other: 'other' })).toBe('other');
  });
});
