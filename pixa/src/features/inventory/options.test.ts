import { describe, expect, it } from 'vitest';
import {
  allPriced,
  draftName,
  EMPTY_OPTIONS,
  normalizeStorage,
  optionKey,
  optionMatrix,
  planOptions,
  priceTextOf,
  type OptionsDraft,
} from './options';

const COLORS = ['أسود', 'أبيض', 'أزرق', 'وردي', 'أصفر', 'أخضر'];
const STORAGES = ['128GB', '256GB', '512GB'];

describe('optionMatrix', () => {
  it('makes 18 options of six colors and three storages, storage by storage', () => {
    const matrix = optionMatrix(COLORS, STORAGES);
    expect(matrix).toHaveLength(18);
    expect(matrix.slice(0, 7).map((option) => draftName(option, ' · '))).toEqual([
      '128GB · أسود',
      '128GB · أبيض',
      '128GB · أزرق',
      '128GB · وردي',
      '128GB · أصفر',
      '128GB · أخضر',
      '256GB · أسود',
    ]);
    expect(new Set(matrix.map((option) => option.key)).size).toBe(18);
  });

  it('makes one option of a kind when one kind is given, and the one plain option when none is', () => {
    expect(optionMatrix(['أسود', 'أبيض'], []).map((option) => [option.storage, option.color])).toEqual([
      [null, 'أسود'],
      [null, 'أبيض'],
    ]);
    expect(optionMatrix([], [])).toEqual([{ key: optionKey(null, null), storage: null, color: null }]);
    expect(draftName({ storage: null, color: null }, ' · ')).toBeNull();
  });
});

describe('optionKey', () => {
  it('is the database’s duplicate rule: storage, color and region, case folded', () => {
    expect(optionKey('256gb', 'Blue')).toBe(optionKey('256GB', 'blue'));
    expect(optionKey('256GB', 'Blue', 'US')).not.toBe(optionKey('256GB', 'Blue'));
    expect(optionKey('256GB', null)).not.toBe(optionKey(null, '256GB'));
  });
});

describe('normalizeStorage', () => {
  it('writes a storage one way', () => {
    expect(normalizeStorage('256')).toBe('256GB');
    expect(normalizeStorage('256 gb')).toBe('256GB');
    expect(normalizeStorage('1tb')).toBe('1TB');
    expect(normalizeStorage('  ')).toBeNull();
  });
});

describe('planOptions', () => {
  const draft: OptionsDraft = {
    colors: ['أسود', 'أزرق'],
    storages: ['128GB', '256GB'],
    prices: { byStorage: { '128GB': '3499', '256GB': '3,999.50' }, all: '' },
    removed: [optionKey('256GB', 'أزرق')],
  };

  it('prices each option by its storage, and leaves out the ones removed', () => {
    const plan = planOptions(draft);
    expect(plan.add.map((option) => [draftName(option, ' · '), option.reading])).toEqual([
      ['128GB · أسود', { kind: 'amount', halalas: 349900 }],
      ['128GB · أزرق', { kind: 'amount', halalas: 349900 }],
      ['256GB · أسود', { kind: 'amount', halalas: 399950 }],
    ]);
    expect(plan.removed.map((option) => draftName(option, ' · '))).toEqual(['256GB · أزرق']);
    expect(allPriced(plan)).toBe(true);
  });

  it('leaves out the options the product has, whatever their case', () => {
    const plan = planOptions({ ...draft, removed: [] }, new Set([optionKey('128gb', 'أسود')]));
    expect(plan.existing.map((option) => draftName(option, ' · '))).toEqual(['128GB · أسود']);
    expect(plan.add).toHaveLength(3);
  });

  it('says which price is missing or wrong', () => {
    const plan = planOptions({ ...draft, prices: { byStorage: { '128GB': '34,99.5.0' }, all: '' } });
    expect(plan.prices.get('128GB')).toEqual({ kind: 'invalid' });
    expect(plan.prices.get('256GB')).toEqual({ kind: 'empty' });
    expect(allPriced(plan)).toBe(false);
  });

  it('prices a product without storages by its one price', () => {
    const plan = planOptions({ ...EMPTY_OPTIONS, prices: { byStorage: {}, all: '79' } });
    expect(plan.add).toHaveLength(1);
    expect(plan.add[0]?.reading).toEqual({ kind: 'amount', halalas: 7900 });
    expect(priceTextOf({ storage: null }, { byStorage: { '128GB': '1' }, all: '79' })).toBe('79');
  });
});
