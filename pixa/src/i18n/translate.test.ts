import { describe, expect, it } from 'vitest';
import { FSI, isolateText, LRI, PDI } from './bidi';
import { ar } from './catalogs/ar';
import { en } from './catalogs/en';
import { createTranslator } from './translate';
import type { Catalog, KeyWithoutParams, MessageParams } from './types';

const t = { ar: createTranslator('ar', ar), en: createTranslator('en', en) };

describe('t()', () => {
  it('finds a message by its dotted key, in each language', () => {
    expect(t.ar('nav.inventory')).toBe('المخزون');
    expect(t.en('nav.inventory')).toBe('Inventory');
    expect(t.ar('actions.save.label')).toBe('احفظ');
    expect(t.ar('actions.save.done')).toBe('حُفظ');
  });

  it('fills placeholders, writing numbers in the language’s digits', () => {
    expect(t.ar('counts.items', { count: 1250 })).toBe('1,250 قطعة');
    expect(t.en('format.dateTime', { date: '7 Dec 2026', time: '9:05 PM' })).toBe('7 Dec 2026, 9:05 PM');
  });

  it('isolates a value written the other way, so it keeps its order', () => {
    expect(t.ar('format.dateTime', { date: 'iPhone 15 (256GB)', time: 'فهد' })).toBe(
      `${FSI}iPhone 15 (256GB)${PDI}، فهد`,
    );
    expect(t.en('format.dateTime', { date: 'فهد', time: 'Fahad' })).toBe(`${FSI}فهد${PDI}, Fahad`);
  });

  it('leaves a placeholder without a value as written, so it shows in testing', () => {
    const partial = { date: 'أمس' } as unknown as MessageParams<'format.dateTime'>;
    expect(t.ar('format.dateTime', partial)).toBe('أمس، {time}');
  });

  it('falls back to Arabic for a key English lacks, and to the key itself', () => {
    const broken = { ...en, nav: { ...en.nav, inventory: undefined } } as unknown as Catalog;
    expect(createTranslator('en', broken)('nav.inventory')).toBe('المخزون');
    const nowhere = 'nav.nowhere' as unknown as KeyWithoutParams;
    expect(t.en(nowhere)).toBe('nav.nowhere');
  });
});

describe('isolateText', () => {
  it('leaves Arabic words alone in Arabic, and anything left to right alone in English', () => {
    expect(isolateText('فهد العتيبي', 'rtl')).toBe('فهد العتيبي');
    expect(isolateText('Fahad', 'ltr')).toBe('Fahad');
    expect(isolateText('+966 50 123 4567', 'ltr')).toBe('+966 50 123 4567');
  });

  it('isolates digits, Latin and punctuation in Arabic, and Arabic in English', () => {
    expect(isolateText('+966 50 123 4567', 'rtl')).toBe(`${FSI}+966 50 123 4567${PDI}`);
    expect(isolateText('Samsung A15', 'rtl')).toBe(`${FSI}Samsung A15${PDI}`);
    expect(isolateText('فرع 2', 'rtl')).toBe(`${FSI}فرع 2${PDI}`);
    expect(isolateText('فهد', 'ltr')).toBe(`${FSI}فهد${PDI}`);
  });

  it('does not isolate twice', () => {
    const signed = `${LRI}−3${PDI}`;
    expect(isolateText(signed, 'rtl')).toBe(signed);
  });
});
