import { isIsoDate, periodPresets, type IsoDate, type PeriodPreset } from './period';

/**
 * A list's view: its search, sort and filters. It lives in the URL, so a
 * reload, a bookmark or a link sent to a colleague opens the same list.
 *
 *   ?q=أحمد&sort=-date&status=paid&status=returned&date=this_week
 *   ?date=2026-12-01..2026-12-06            a custom range
 *   ?date=2026-12-01..                      from a day, open-ended
 *
 * Parsing is forgiving: an unknown sort, option or date is dropped, never an
 * error, because URLs get edited, shortened and pasted. Writing is canonical:
 * defaults are left out and options keep the schema's order, so one view has
 * one URL and the round trip is exact.
 */

export interface FilterOption {
  /** As in the URL and the data: «paid». */
  value: string;
  /** As on screen: «مدفوعة». */
  label: string;
}

/** Pick any of a few values: status, payment method, branch. Rows match any picked value. */
export interface OptionsFilter {
  type: 'options';
  /** The URL key, and the id of the column whose value it tests. */
  id: string;
  /** «الحالة». */
  label: string;
  options: readonly FilterOption[];
  /**
   * One value or none, where the server filters by one (a branch): its
   * chips are a radio group, led by `all`, the choice of none: «كل الفروع».
   */
  single?: { all: string };
}

/** A date range: today, yesterday, this week, this month, or custom. */
export interface PeriodFilter {
  type: 'period';
  /** The URL key, and the id of the date column it tests. */
  id: string;
  /** «التاريخ». */
  label: string;
}

export type TableFilter = OptionsFilter | PeriodFilter;

export interface SortState {
  id: string;
  desc: boolean;
}

export interface PeriodValue {
  preset: PeriodPreset;
  /** Custom only. */
  from?: IsoDate;
  to?: IsoDate;
}

export interface TableViewSchema {
  /** Column ids a person can sort by. */
  sortable: readonly string[];
  /** The order when the URL names none: the ledger's newest first. */
  defaultSort?: SortState;
  filters: readonly TableFilter[];
  /** Put before every key when two lists share a page: «sales.». */
  prefix?: string;
}

export interface TableView {
  q: string;
  sort: SortState | null;
  /** Picked values per options filter; a filter with none is absent. */
  options: Readonly<Record<string, readonly string[]>>;
  /** The period per period filter; «all days» is absent. */
  periods: Readonly<Record<string, PeriodValue>>;
}

const RANGE = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/;
const relativePresets = new Set<string>(periodPresets.filter((preset) => preset !== 'custom'));

function keys(schema: TableViewSchema) {
  const prefix = schema.prefix ?? '';
  return { q: `${prefix}q`, sort: `${prefix}sort`, filter: (id: string) => `${prefix}${id}` };
}

/** A view with nothing searched or filtered, in the default order. */
export function defaultView(schema: TableViewSchema): TableView {
  return { q: '', sort: schema.defaultSort ?? null, options: {}, periods: {} };
}

/** «date=…» as a PeriodValue, or null when it says nothing we understand. */
export function parsePeriod(raw: string | null): PeriodValue | null {
  if (!raw) return null;
  if (relativePresets.has(raw)) return { preset: raw as PeriodPreset };
  if (raw === 'custom') return { preset: 'custom' };
  const match = RANGE.exec(raw);
  if (!match) return null;
  let [, from, to] = match;
  if (from && !isIsoDate(from)) from = undefined;
  if (to && !isIsoDate(to)) to = undefined;
  if (!from && !to) return null;
  // A range written backwards means the same days.
  if (from && to && from > to) [from, to] = [to, from];
  return { preset: 'custom', ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

export function serializePeriod(value: PeriodValue): string {
  if (value.preset !== 'custom') return value.preset;
  if (!value.from && !value.to) return 'custom';
  return `${value.from ?? ''}..${value.to ?? ''}`;
}

export function parseView(params: URLSearchParams, schema: TableViewSchema): TableView {
  const key = keys(schema);
  const q = (params.get(key.q) ?? '').trim();

  let sort = schema.defaultSort ?? null;
  const rawSort = params.get(key.sort);
  if (rawSort) {
    const desc = rawSort.startsWith('-');
    const id = desc ? rawSort.slice(1) : rawSort;
    if (schema.sortable.includes(id)) sort = { id, desc };
  }

  const options: Record<string, string[]> = {};
  const periods: Record<string, PeriodValue> = {};
  for (const filter of schema.filters) {
    if (filter.type === 'options') {
      const picked = new Set(params.getAll(key.filter(filter.id)));
      // The schema's order, without unknown values or repeats; the first only, where one is picked at most.
      const values = filter.options.map((option) => option.value).filter((value) => picked.has(value));
      if (values.length > 0) options[filter.id] = filter.single ? values.slice(0, 1) : values;
    } else {
      const period = parsePeriod(params.get(key.filter(filter.id)));
      if (period) periods[filter.id] = period;
    }
  }
  return { q, sort, options, periods };
}

/**
 * The view written into a copy of `params`: its own keys replaced, every
 * other key (another list's, a tab's) kept as it was.
 */
export function writeView(params: URLSearchParams, view: TableView, schema: TableViewSchema): URLSearchParams {
  const key = keys(schema);
  const next = new URLSearchParams(params);
  next.delete(key.q);
  next.delete(key.sort);
  for (const filter of schema.filters) next.delete(key.filter(filter.id));

  const q = view.q.trim();
  if (q) next.set(key.q, q);

  const fallback = schema.defaultSort ?? null;
  const sameAsDefault =
    view.sort === fallback || (view.sort && fallback && view.sort.id === fallback.id && view.sort.desc === fallback.desc);
  if (view.sort && !sameAsDefault && schema.sortable.includes(view.sort.id)) {
    next.set(key.sort, `${view.sort.desc ? '-' : ''}${view.sort.id}`);
  }

  for (const filter of schema.filters) {
    if (filter.type === 'options') {
      const picked = new Set(view.options[filter.id] ?? []);
      for (const option of filter.options) {
        if (picked.has(option.value)) next.append(key.filter(filter.id), option.value);
      }
    } else {
      const period = view.periods[filter.id];
      if (period) next.set(key.filter(filter.id), serializePeriod(period));
    }
  }
  return next;
}

/** True when a period filters anything: a preset, or a custom range with at least one end. */
export function periodIsActive(value: PeriodValue | undefined): boolean {
  if (!value) return false;
  return value.preset !== 'custom' || Boolean(value.from || value.to);
}

/** How many filters narrow the list, the search left out (it has its own field). */
export function activeFilterCount(view: TableView): number {
  return (
    Object.values(view.options).filter((values) => values.length > 0).length +
    Object.values(view.periods).filter(periodIsActive).length
  );
}

/** True when the search or any filter narrows the list. */
export function isNarrowed(view: TableView): boolean {
  return view.q !== '' || activeFilterCount(view) > 0;
}
