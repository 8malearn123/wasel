import { describe, expect, it } from 'vitest';
import type { Sellable } from './api';
import { buildIndex, findByCode, lookupLine, searchIndex } from './sellables';

function variant(id: string, label: string, extra: Partial<Sellable> = {}): Sellable {
  return {
    kind: 'variant',
    variant_id: id,
    unit_id: null,
    product_kind: 'accessory',
    tracking: 'quantity',
    label,
    brand: null,
    model: null,
    sku: null,
    barcode: null,
    price: 1000,
    available_here: 5,
    condition: null,
    grade: null,
    imei1: null,
    imei2: null,
    serial_no: null,
    ...extra,
  };
}

const items: Sellable[] = [
  variant('v1', 'iPhone 13 · 128GB · أبيض', { product_kind: 'device', tracking: 'serialized', brand: 'Apple', sku: 'IP13-128-WH' }),
  {
    ...variant('v1', 'iPhone 13 · 128GB · أبيض', { product_kind: 'device', tracking: 'serialized', brand: 'Apple' }),
    kind: 'unit',
    unit_id: 'u1',
    condition: 'used',
    grade: 'A',
    imei1: '353328117310001',
  },
  variant('v2', 'iPhone 15 · 128GB · أسود', { product_kind: 'device', tracking: 'serialized', brand: 'Apple', sku: 'IP15-128-BK' }),
  variant('v3', 'شاحن أبل 20 واط', { brand: 'Apple', sku: 'ACC-CHG20', barcode: '6281101000016' }),
  variant('v4', 'كفر شفاف iPhone 15', { sku: 'ACC-CASE15', barcode: '6281101000023' }),
  variant('v5', 'لاصقة شاشة زجاج', { sku: 'ACC-GLASS' }),
  variant('v6', 'منفذ شحن Type-C', { product_kind: 'part', sku: 'PRT-PORTC' }),
];

describe('selling’s search', () => {
  const index = buildIndex(items);

  it('finds by every word, folding Arabic as people type it, best first', () => {
    expect(searchIndex(index, 'iphone 15').items.map((item) => item.variant_id)).toEqual(['v2', 'v4']);
    // The names that start with it first, then the case that only has it as a word.
    expect(searchIndex(index, 'iphone').items.map((item) => item.unit_id ?? item.variant_id)).toEqual(['v1', 'u1', 'v2', 'v4']);
    expect(searchIndex(index, 'شاحن').items.map((item) => item.variant_id)).toEqual(['v3']);
    // Hamza and taa marbuta folded: «لاصقه» finds «لاصقة».
    expect(searchIndex(index, 'لاصقه').items.map((item) => item.variant_id)).toEqual(['v5']);
    expect(searchIndex(index, 'ابل').items.map((item) => item.variant_id)).toEqual(['v3']);
  });

  it('puts a code typed in full first: SKU, barcode, IMEI, in Arabic digits too', () => {
    expect(searchIndex(index, 'acc-case15').items[0]?.variant_id).toBe('v4');
    expect(findByCode(index, '٦٢٨١١٠١٠٠٠٠١٦')?.variant_id).toBe('v3');
    expect(findByCode(index, '35 332811 731000 1')).toMatchObject({ kind: 'unit', unit_id: 'u1' });
    expect(findByCode(index, '0000')).toBeUndefined();
  });

  it('narrows to a group: new devices, used, accessories, parts and services', () => {
    expect(searchIndex(index, '', { group: 'used' }).items.map((item) => item.unit_id)).toEqual(['u1']);
    expect(searchIndex(index, '', { group: 'device' }).items.map((item) => item.variant_id)).toEqual(['v1', 'v2']);
    expect(searchIndex(index, 'iphone', { group: 'accessory' }).items.map((item) => item.variant_id)).toEqual(['v4']);
    expect(searchIndex(index, '', { group: 'other' }).items.map((item) => item.variant_id)).toEqual(['v6']);
  });

  it('shows the first results and says how many match', () => {
    const result = searchIndex(index, '', { limit: 3 });
    expect(result.items).toHaveLength(3);
    expect(result.total).toBe(items.length);
  });

  it('names a cart line from what is sold here', () => {
    expect(lookupLine(index, { unit_id: 'u1' })?.imei1).toBe('353328117310001');
    expect(lookupLine(index, { variant_id: 'v3' })?.label).toBe('شاحن أبل 20 واط');
    expect(lookupLine(index, { variant_id: 'nope' })).toBeUndefined();
  });

  it('searches 2,000 items well under the plan’s 100ms a key', () => {
    const many = Array.from({ length: 2000 }, (_, n) =>
      variant(`m${n}`, `صنف تجريبي رقم ${n} ${n % 7 === 0 ? 'سامسونج' : 'أبل'}`, { sku: `SKU-${n}`, barcode: String(6280000000000 + n) }),
    );
    const started = performance.now();
    const big = buildIndex(many);
    const built = performance.now() - started;
    const keys = ['س', 'سا', 'سام', 'سامس', 'سامسو', 'سامسون', 'سامسونج'];
    const times = keys.map((key) => {
      const start = performance.now();
      searchIndex(big, key);
      return performance.now() - start;
    });
    expect(searchIndex(big, 'سامسونج').total).toBe(286);
    expect(built).toBeLessThan(500);
    expect(Math.max(...times)).toBeLessThan(50);
  });
});
