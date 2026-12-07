import { describe, expect, it } from 'vitest';
import { createTranslator } from '@/i18n';
import { ar } from '@/i18n/catalogs/ar';
import { categoryTree, descendantsOf, identitiesFor, isTac, optionName, trackingsFor, withAncestors } from './catalog';
import { detailsInWords } from './errors';
import type { Category } from './types';

const categories: Category[] = [
  { id: 'acc', name: 'إكسسوارات', parent_id: null },
  { id: 'samsung', name: 'سامسونج', parent_id: 'phones' },
  { id: 'phones', name: 'جوالات', parent_id: null },
  { id: 'iphone', name: 'آيفون', parent_id: 'phones' },
  { id: 'pro', name: 'برو', parent_id: 'iphone' },
];

describe('categoryTree', () => {
  it('puts each category under its parent, by name, with the names above it', () => {
    expect(categoryTree(categories).map((node) => [node.path.join(' › '), node.depth])).toEqual([
      ['إكسسوارات', 0],
      ['جوالات', 0],
      ['جوالات › آيفون', 1],
      ['جوالات › آيفون › برو', 2],
      ['جوالات › سامسونج', 1],
    ]);
  });

  it('puts a category whose parent is archived at the top, and never loops', () => {
    const orphan: Category[] = [{ id: 'x', name: 'قطع', parent_id: 'gone' }];
    expect(categoryTree(orphan).map((node) => node.depth)).toEqual([0]);
    const loop: Category[] = [
      { id: 'a', name: 'أ', parent_id: 'b' },
      { id: 'b', name: 'ب', parent_id: 'a' },
    ];
    expect(categoryTree(loop)).toEqual([]);
  });
});

describe('withAncestors and descendantsOf', () => {
  const byId = new Map(categories.map((category) => [category.id, category]));

  it('finds a product filed under «برو» by «آيفون» and «جوالات»', () => {
    expect(withAncestors('pro', byId)).toEqual(['pro', 'iphone', 'phones']);
    expect(withAncestors(null, byId)).toEqual([]);
  });

  it('knows what a category may not be moved under', () => {
    expect([...descendantsOf('phones', categories)].sort()).toEqual(['iphone', 'phones', 'pro', 'samsung']);
  });
});

describe('a product’s kind', () => {
  it('tracks a device by its number, a service not at all, the rest either way (create_product)', () => {
    expect(trackingsFor('device')).toEqual(['serialized']);
    expect(trackingsFor('service')).toEqual(['none']);
    expect(trackingsFor('accessory')).toEqual(['quantity', 'serialized']);
    expect(identitiesFor('device', 'serialized')).toEqual(['imei', 'imei_dual', 'serial']);
    expect(identitiesFor('part', 'serialized')).toEqual(['serial']);
    expect(identitiesFor('accessory', 'quantity')).toEqual(['none']);
  });

  it('names an option without its product', () => {
    expect(optionName({ storage: '256GB', color: 'أزرق', region: null }, ' · ')).toBe('256GB · أزرق');
    expect(optionName({ storage: null, color: null, region: null }, ' · ')).toBeNull();
  });

  it('takes a TAC of eight digits', () => {
    expect(isTac('35491124')).toBe(true);
    expect(isTac('3549112')).toBe(false);
    expect(isTac('3549112a')).toBe(false);
  });
});

describe('detailsInWords', () => {
  const t = createTranslator('ar', ar);

  it('puts statuses, states, commands and fields in words, never their codes (contracts 2.4)', () => {
    expect(detailsInWords({ status: 'sold' }, t)).toEqual({ status: 'مباع' });
    expect(detailsInWords({ action: 'save_variant', entity: 'product', state: 'archived' }, t)).toEqual({
      action: 'حفظ الخيار',
      entity: 'product',
      state: 'مؤرشف',
    });
    expect(detailsInWords({ action: 'ship_order', state: 'shipped' }, t)).toEqual({ action: 'هذا', state: 'حالته الآن' });
    expect(detailsInWords({ field: 'variants[2].sku', rule: 'format' }, t, () => undefined)).toEqual({
      field: 'هذا الحقل',
      rule: 'format',
    });
    expect(detailsInWords({ field: 'price' }, t, (field) => (field === 'price' ? 'السعر' : undefined))).toEqual({ field: 'السعر' });
    expect(detailsInWords(null, t)).toEqual({});
  });
});
