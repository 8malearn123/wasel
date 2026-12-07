import { normalizeQuery, type StatusTone } from '@/design';
import { isGlobalSearchType, type GlobalSearchResult, type GlobalSearchType } from '@/domain/session';
import { isUnitStatus, isZatcaStatus, type UnitStatus, type ZatcaStatus } from '@/domain/statuses';
import type { KeyWithoutParams } from '@/i18n';

/**
 * Where a record found by `api.search_global` opens (ia.md, «صفحات ليست في
 * القائمة»): its page, or its list where it has none yet. Null for a type
 * this version does not know.
 */
export function recordPath(result: GlobalSearchResult): string | null {
  if (!isGlobalSearchType(result.type)) return null;
  const id = encodeURIComponent(result.id);
  const paths: Readonly<Record<GlobalSearchType, string>> = {
    unit: `/inventory/units/${id}`,
    document: `/sales/${id}`,
    customer: `/customers/${id}`,
    repair: `/repairs/${id}`,
    product: '/inventory/products',
    order: '/store/orders',
  };
  return paths[result.type];
}

/** A record's status as its badge shows it: the catalog's name for the code, and its tone. */
export interface RecordStatus {
  key: KeyWithoutParams;
  tone: StatusTone;
}

const unitTones: Readonly<Record<UnitStatus, StatusTone>> = {
  in_stock: 'ok',
  reserved: 'wait',
  sold: 'neutral',
  in_repair: 'wait',
  in_transfer: 'wait',
  faulty: 'bad',
  returned_to_supplier: 'wait',
  written_off: 'neutral',
};

const zatcaTones: Readonly<Record<Exclude<ZatcaStatus, 'not_applicable'>, StatusTone>> = {
  queued: 'wait',
  signed: 'wait',
  simulated: 'neutral',
  reported: 'ok',
  reported_with_warnings: 'wait',
  cleared: 'ok',
  cleared_with_warnings: 'wait',
  reported_without_clearance: 'ok',
  rejected: 'bad',
};

/**
 * The badge of a record found by `api.search_global`: a device's status, a
 * document's at ZATCA. None where the type has no status, for a shop not
 * registered for VAT (nothing at ZATCA to show), and for a code this version
 * does not know: never the code itself.
 */
export function recordStatus(result: GlobalSearchResult): RecordStatus | null {
  const status = result.status ?? null;
  if (status === null) return null;
  if (result.type === 'unit' && isUnitStatus(status)) {
    return { key: `statuses.unit.${status}`, tone: unitTones[status] };
  }
  if (result.type === 'document' && isZatcaStatus(status) && status !== 'not_applicable') {
    return { key: `statuses.zatca.${status}`, tone: zatcaTones[status] };
  }
  return null;
}

/*
 * ⌘K's screens: found by their names in the catalog, folded the way
 * FilterBar folds (hamza, ى and ي, ة and ه, diacritics, digits), and
 * without the article: «مخزون» finds «المخزون».
 */

// The article «ال», by code point: ESLint keeps Arabic text out of code (scripts/arabic-text.mjs).
const ARTICLE = String.fromCodePoint(0x0627, 0x0644);

/** One word, without a leading article when a word is left after it: «المخزون» → «مخزون». */
function withoutArticle(word: string): string {
  return word.startsWith(ARTICLE) && word.length > ARTICLE.length + 1 ? word.slice(ARTICLE.length) : word;
}

/** Text as search compares it: folded, and each word without its article. */
export function foldForSearch(text: string): string {
  return normalizeQuery(text).split(' ').map(withoutArticle).join(' ');
}

export interface SearchEntry<T> {
  /** The screen's name, in the app's language. */
  title: string;
  /** Sections come before their tabs when they match as well. */
  isSection: boolean;
  value: T;
}

/** How well a name matches: lower is better; null is no match. */
export function matchRank(title: string, query: string): number | null {
  const name = foldForSearch(title);
  const needle = foldForSearch(query);
  if (needle === '') return null;
  if (name === needle) return 0;
  if (name.startsWith(needle)) return 1;
  if (name.split(' ').some((word) => word.startsWith(needle))) return 2;
  return name.includes(needle) ? 3 : null;
}

/**
 * The entries whose names match, best first: the whole name, then its
 * start, then a word's start, then anywhere in it; sections before tabs;
 * then in the registry's order.
 */
export function searchEntries<T>(entries: readonly SearchEntry<T>[], query: string): T[] {
  return entries
    .map((entry, order) => ({ entry, order, rank: matchRank(entry.title, query) }))
    .filter((found): found is typeof found & { rank: number } => found.rank !== null)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.entry.isSection) - Number(a.entry.isSection) ||
        a.order - b.order,
    )
    .map(({ entry }) => entry.value);
}
