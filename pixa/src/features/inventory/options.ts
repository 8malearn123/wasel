import { readAmount, type AmountReading } from '@/design';

/*
 * A new phone's options: its colors times its storages, each storage with
 * its price, and any option left out. Six colors and three storages are 18
 * options from nine words and three prices; an option priced apart is
 * changed on its own sheet afterwards.
 */

/** One option to add: a storage, a color, or neither (the product's one option). */
export interface OptionDraft {
  /** The same for the same storage and color, whatever their case: the database's duplicate rule. */
  key: string;
  storage: string | null;
  color: string | null;
}

/** An option's key, as create_product compares options: storage, color and region, case folded. */
export function optionKey(storage: string | null, color: string | null, region: string | null = null): string {
  return [storage, color, region].map((part) => (part ?? '').trim().toLocaleLowerCase()).join('\u001f');
}

/**
 * Colors times storages, storage by storage as the shop prices them: each
 * storage's colors in turn. One option of a kind when only one kind is
 * given, and the one plain option when neither is.
 */
export function optionMatrix(colors: readonly string[], storages: readonly string[]): OptionDraft[] {
  const storageList = storages.length > 0 ? storages : [null];
  const colorList = colors.length > 0 ? colors : [null];
  const out: OptionDraft[] = [];
  for (const storage of storageList) {
    for (const color of colorList) out.push({ key: optionKey(storage, color), storage, color });
  }
  return out;
}

/** The prices typed: one per storage, or one for every option when there are no storages. */
export interface PriceEntries {
  byStorage: Readonly<Record<string, string>>;
  all: string;
}

/** The text of an option's price: its storage's, or the one for all. */
export function priceTextOf(draft: Pick<OptionDraft, 'storage'>, prices: PriceEntries): string {
  return draft.storage !== null ? (prices.byStorage[draft.storage] ?? '') : prices.all;
}

/** An option with its price read: an amount, or why not (missing, not an amount, over the limit). */
export type PricedDraft = OptionDraft & { reading: AmountReading };

export function priceDrafts(drafts: readonly OptionDraft[], prices: PriceEntries): PricedDraft[] {
  return drafts.map((draft) => ({ ...draft, reading: readAmount(priceTextOf(draft, prices)) }));
}

/** The option's own name: «256GB · أزرق». Null for the product's one plain option. */
export function draftName(draft: Pick<OptionDraft, 'storage' | 'color'>, separator: string): string | null {
  const parts = [draft.storage, draft.color].filter((part): part is string => part !== null && part !== '');
  return parts.length > 0 ? parts.join(separator) : null;
}

/** «256gb», «256 GB» and «256» are all «256GB». */
export function normalizeStorage(value: string): string | null {
  const compact = value.replace(/\s+/g, '');
  if (compact === '') return null;
  if (/^\d+$/.test(compact)) return `${compact}GB`;
  return compact.replace(/(gb|tb)$/i, (unit) => unit.toUpperCase());
}

/** Storages a phone comes in, offered with one press each. */
export const STORAGE_SUGGESTIONS = ['64GB', '128GB', '256GB', '512GB', '1TB', '2TB'] as const;

/** What a person typed to make options: colors, storages, their prices, and the options left out. */
export interface OptionsDraft {
  colors: string[];
  storages: string[];
  prices: PriceEntries;
  /** Keys (optionKey) of options removed from the matrix by hand. */
  removed: string[];
}

export const EMPTY_OPTIONS: OptionsDraft = { colors: [], storages: [], prices: { byStorage: {}, all: '' }, removed: [] };

/** The most options create_product takes for one product. */
export const MAX_OPTIONS = 100;

export interface OptionsPlan {
  /** The options to add, in the matrix's order, each with its price read. */
  add: PricedDraft[];
  /** Removed by hand: they can be brought back. */
  removed: OptionDraft[];
  /** Already in the product (adding options to one): left out. */
  existing: OptionDraft[];
  /**
   * Each price the options to add use, read: by storage, or `''` for the one
   * price of a product without storages. Empty, not an amount, or too high
   * is the form's to say.
   */
  prices: Map<string, AmountReading>;
}

/**
 * The options a draft makes: the matrix of its colors and storages, less
 * those removed and those the product has (`existing`, by optionKey), each
 * priced by its storage.
 */
export function planOptions(draft: OptionsDraft, existing: ReadonlySet<string> = new Set()): OptionsPlan {
  const removedKeys = new Set(draft.removed);
  const add: OptionDraft[] = [];
  const removed: OptionDraft[] = [];
  const already: OptionDraft[] = [];
  for (const option of optionMatrix(draft.colors, draft.storages)) {
    if (existing.has(option.key)) already.push(option);
    else if (removedKeys.has(option.key)) removed.push(option);
    else add.push(option);
  }
  const priced = priceDrafts(add, draft.prices);
  const prices = new Map<string, AmountReading>();
  for (const option of priced) prices.set(option.storage ?? '', option.reading);
  return { add: priced, removed, existing: already, prices };
}

/** Whether every option to add has a price it can take. */
export function allPriced(plan: OptionsPlan): boolean {
  return plan.add.every((option) => option.reading.kind === 'amount');
}
