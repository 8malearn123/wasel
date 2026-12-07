import { normalizeForSearch, normalizeQuery } from '@/design';
import type { Sellable } from './api';

/**
 * Selling's search, in the browser: the branch's sellables come once from
 * `api.list_sellables`, and each key searches them here, with no round trip
 * per key, so typing never waits on the network (phase 5 included). The
 * plan's limit is under 100ms on 2,000 items; this takes a few milliseconds
 * (sellables.test.ts, and tests/e2e/sell-perf.spec.ts on the demo with
 * 2,000). A scanned IMEI still asks `api.search_sellables`, which finds a
 * device anywhere in the shop.
 */

/** The groups of the screen's chips: the design's «الكل، أجهزة، مستعمل، إكسسوارات، قطع وخدمات». */
export type SellableGroup = 'all' | 'device' | 'used' | 'accessory' | 'other';
export const SELLABLE_GROUPS: readonly SellableGroup[] = ['all', 'device', 'used', 'accessory', 'other'];

interface Entry {
  item: Sellable;
  /** Everything a cashier may type, folded (normalizeForSearch). */
  text: string;
  /** The label folded, for «starts with». */
  label: string;
  group: Exclude<SellableGroup, 'all'>;
}

export interface SellableIndex {
  entries: readonly Entry[];
  /** Barcode, SKU, IMEI and serial number, folded, to the item they name. */
  codes: ReadonlyMap<string, Sellable>;
  /** variant:<id> and unit:<id> to the item. */
  byId: ReadonlyMap<string, Sellable>;
}

export function groupOf(item: Sellable): Exclude<SellableGroup, 'all'> {
  if (item.kind === 'unit') return 'used';
  if (item.product_kind === 'device') return 'device';
  if (item.product_kind === 'accessory') return 'accessory';
  return 'other';
}

export function buildIndex(items: readonly Sellable[]): SellableIndex {
  const codes = new Map<string, Sellable>();
  const byId = new Map<string, Sellable>();
  const entries = items.map((item): Entry => {
    const itemCodes = [item.barcode, item.sku, item.imei1, item.imei2, item.serial_no].filter(
      (code): code is string => typeof code === 'string' && code !== '',
    );
    // The first item a code names keeps it: a barcode is one variant's.
    for (const code of itemCodes) {
      const key = normalizeForSearch(code);
      if (!codes.has(key)) codes.set(key, item);
    }
    byId.set(item.unit_id === null ? `variant:${item.variant_id}` : `unit:${item.unit_id}`, item);
    return {
      item,
      text: normalizeForSearch([item.label, item.brand, item.model, ...itemCodes].filter(Boolean).join(' ')),
      label: normalizeForSearch(item.label),
      group: groupOf(item),
    };
  });
  return { entries, codes, byId };
}

/** The item a scanned or typed code names exactly: a barcode, a SKU, an IMEI or a serial number. */
export function findByCode(index: SellableIndex, code: string): Sellable | undefined {
  return index.codes.get(normalizeQuery(code));
}

export interface SearchResult {
  items: Sellable[];
  /** How many match, past the limit. */
  total: number;
}

/**
 * The items matching every word of the query, best first: a code typed in
 * full, then a label that starts with the query, then a word that starts
 * with it, then the rest, each in the database's order (by name). No query:
 * everything in the group, by name.
 */
export function searchIndex(
  index: SellableIndex,
  query: string,
  { group = 'all', limit = 60 }: { group?: SellableGroup; limit?: number } = {},
): SearchResult {
  const q = normalizeQuery(query);
  const words = q === '' ? [] : q.split(' ');
  const exact = q === '' ? undefined : index.codes.get(q);
  const ranked: [Sellable, number][] = [];
  for (const entry of index.entries) {
    if (group !== 'all' && entry.group !== group) continue;
    if (!words.every((word) => entry.text.includes(word))) continue;
    let rank = 3;
    if (entry.item === exact) rank = 0;
    else if (q !== '' && entry.label.startsWith(q)) rank = 1;
    else if (q !== '' && (entry.label.includes(` ${words[0]}`) || entry.text.startsWith(words[0] ?? ''))) rank = 2;
    ranked.push([entry.item, rank]);
  }
  // Array.prototype.sort is stable: within a rank, the database's order stays.
  ranked.sort((a, b) => a[1] - b[1]);
  return { items: ranked.slice(0, limit).map(([item]) => item), total: ranked.length };
}

/** The sellable a cart line came from, if the till sells it here. */
export function lookupLine(index: SellableIndex, input: { variant_id?: string; unit_id?: string }): Sellable | undefined {
  if (input.unit_id) return index.byId.get(`unit:${input.unit_id}`);
  return input.variant_id ? index.byId.get(`variant:${input.variant_id}`) : undefined;
}
