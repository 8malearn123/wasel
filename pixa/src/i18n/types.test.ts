import { describe, expect, expectTypeOf, it } from 'vitest';
import { ar } from './catalogs/ar';
import { en } from './catalogs/en';
import { createTranslator } from './translate';
import type { Catalog, MessageKey, MessageParams, ParamValue, Placeholders, Translate } from './types';

// These checks run in `tsc` (npm run typecheck): each @ts-expect-error must
// meet an error on the next line, or the typecheck fails.

const t: Translate = createTranslator('ar', ar);

describe('message keys', () => {
  it('are the dotted paths to messages, not to groups or forms', () => {
    expectTypeOf<'shell.notFound.title'>().toExtend<MessageKey>();
    expectTypeOf<'counts.devices'>().toExtend<MessageKey>();
    expectTypeOf<'shell.notFound'>().not.toExtend<MessageKey>();
    expectTypeOf<'counts.devices.one'>().not.toExtend<MessageKey>();
  });
});

describe('params', () => {
  it('come from the placeholders of the Arabic text', () => {
    expectTypeOf<Placeholders<'{count} أجهزة في {branch}'>>().toEqualTypeOf<'count' | 'branch'>();
    expectTypeOf<Placeholders<'لا أجهزة'>>().toEqualTypeOf<never>();
    expectTypeOf<MessageParams<'format.dateTime'>>().toEqualTypeOf<{
      readonly date: ParamValue;
      readonly time: ParamValue;
    }>();
    expectTypeOf<MessageParams<'counts.devices'>>().toEqualTypeOf<{ readonly count: number }>();
  });

  it('are required exactly: no more, no fewer, of the right type', () => {
    expect(t('shell.notFound.title')).toBe(ar.shell.notFound.title);
    expect(t('counts.devices', { count: 3 })).toBe('3 أجهزة');
    expect(t('format.dateTime', { date: 'أمس', time: 'مساءً' })).toBe('أمس، مساءً');

    // @ts-expect-error: not a key
    t('shell.notFound.subtitle');
    // @ts-expect-error: a plain text takes no params
    t('shell.notFound.title', { name: 'PIXA' });
    // @ts-expect-error: a counted phrase needs its count
    t('counts.devices');
    // @ts-expect-error: the count is a number
    t('counts.devices', { count: '3' });
    // @ts-expect-error: a placeholder without its value
    t('format.dateTime', { date: 'أمس' });
    // @ts-expect-error: a value for a placeholder the text does not have
    t('format.dateTime', { date: 'أمس', time: 'مساءً', branch: 'الرياض' });
  });
});

describe('the English catalog', () => {
  it('must have the shape of the Arabic one', () => {
    expectTypeOf(en).toEqualTypeOf<Catalog>();

    // @ts-expect-error: a key is missing
    const missing: Catalog = { ...en, shell: { ...en.shell, home: {} } };
    // @ts-expect-error: a key Arabic does not have
    const extra: Catalog = { ...en, shell: { ...en.shell, home: { title: 'Home', subtitle: 'Hi' } } };
    // @ts-expect-error: a placeholder was lost
    const lost: Catalog = { ...en, format: { ...en.format, dateTime: '{date} at' } };
    // @ts-expect-error: a counted phrase must stay counted
    const uncounted: Catalog = { ...en, counts: { ...en.counts, devices: 'devices' } };

    expect([missing, extra, lost, uncounted]).toHaveLength(4);
  });
});
