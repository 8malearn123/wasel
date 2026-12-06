import type { ReactNode } from 'react';
import { ImeiChip } from '../imei-chip';
import { LOCALE } from '../locale';
import { Money } from '../money';
import { StatusBadge } from '../status-badge';
import type { StatusTone } from '../status-tone';
import type { Breakpoint } from '../use-media-query';

/**
 * What a column holds. The kind sets how a cell looks, how it sorts and where
 * it aligns:
 *
 * | kind   | value                         | cell                         | aligned |
 * |--------|-------------------------------|------------------------------|---------|
 * | text   | the text                      | the text, cut with «…»        | start   |
 * | number | a number                      | Latin digits of one width     | end     |
 * | money  | halalas (an integer)          | <Money>, two decimals         | end     |
 * | imei   | the 15 digits                 | <ImeiChip>                    | start   |
 * | status | the status key («paid»)       | <StatusBadge>                 | start   |
 * | date   | the business day, YYYY-MM-DD  | «6 ديسمبر 2026»               | start   |
 */
export type ColumnKind = 'text' | 'number' | 'money' | 'imei' | 'status' | 'date';

export type CellValue = string | number | null | undefined;

export interface TableColumn<T> {
  /** Stable id: the sort key in the URL, and the filter key for filters on this column. */
  id: string;
  /** The column's heading: «العميل». */
  header: string;
  kind: ColumnKind;
  /** The value it sorts, filters and searches by (see ColumnKind). */
  value: (row: T) => CellValue;
  /** Status columns: the tone and the words of each row's status. */
  status?: (row: T) => { tone: StatusTone; label: string };
  /** A cell other than the kind's default. Keep it to one line. */
  cell?: (row: T) => ReactNode;
  /**
   * The custom cell holds a button or a link, which takes its tabIndex from
   * useGridCellTabIndex(); a function when only some rows' cells hold one.
   * IMEI cells are interactive already (the copy button), when there is an IMEI.
   */
  interactive?: boolean | ((row: T) => boolean);
  /** True by default, except for IMEI columns. */
  sortable?: boolean;
  /** Searched by the FilterBar's search: text, number and IMEI columns by default. */
  searchable?: boolean;
  /** For filtering only: never shown. */
  hidden?: boolean;
  /** Shown from this breakpoint up (the table itself starts at md): `'lg'` for a column tablets can spare. */
  from?: Breakpoint;
  /** The CSS grid track, when the kind's default does not fit: `'minmax(12rem, 3fr)'`. */
  width?: string;
}

/** The grid track of each kind of column: text takes the room left, figures keep theirs. */
export const columnTracks: Record<ColumnKind, string> = {
  text: 'minmax(9rem, 2fr)',
  number: 'minmax(5rem, 1fr)',
  money: 'minmax(7.5rem, 1fr)',
  imei: 'minmax(15.5rem, 1.5fr)',
  status: 'minmax(8rem, 1fr)',
  date: 'minmax(8rem, 1fr)',
};

export function isEndAligned(kind: ColumnKind): boolean {
  return kind === 'number' || kind === 'money';
}

export function isSortable(column: TableColumn<unknown>): boolean {
  return column.sortable ?? column.kind !== 'imei';
}

/**
 * Whether a row's cell holds a control of its own (which then takes the
 * grid's tabIndex) rather than being focused itself. A cell with neither
 * would drop focus when the arrow keys reach it.
 */
export function holdsControl<T>(column: TableColumn<T>, row: T): boolean {
  const { interactive } = column;
  if (typeof interactive === 'function') return interactive(row);
  if (interactive !== undefined) return interactive;
  return column.kind === 'imei' && !column.cell && Boolean(column.value(row));
}

export function isSearchable(column: TableColumn<unknown>): boolean {
  return column.searchable ?? (column.kind === 'text' || column.kind === 'number' || column.kind === 'imei');
}

/** How the sort menu words the order: «الأحدث أولًا» for dates, «الأكثر أولًا» for figures. */
export function sortWording(kind: ColumnKind): 'text' | 'number' | 'date' {
  if (kind === 'date') return 'date';
  if (kind === 'number' || kind === 'money') return 'number';
  return 'text';
}

/** Figures and dates start from the largest or newest; text from أ. */
export function firstSortIsDescending(kind: ColumnKind): boolean {
  return kind === 'number' || kind === 'money' || kind === 'date';
}

const numberFormat = new Intl.NumberFormat(LOCALE);
const dateFormat = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** «2026-12-06» → «6 ديسمبر 2026». The day is a calendar day, so it is read and shown in UTC. */
export function formatDay(day: string): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? day : dateFormat.format(date);
}

/** The cell a column's kind draws, unless the column brings its own. */
export function renderCell<T>(column: TableColumn<T>, row: T): ReactNode {
  if (column.cell) return column.cell(row);
  const value = column.value(row);
  switch (column.kind) {
    case 'money':
      return typeof value === 'number' ? <Money halalas={value} decimals="always" /> : null;
    case 'number':
      return typeof value === 'number' ? <span className="tabular-nums">{numberFormat.format(value)}</span> : null;
    case 'imei':
      return value ? <ImeiChip imei={String(value)} /> : null;
    case 'status': {
      const status = column.status?.(row);
      return status ? <StatusBadge tone={status.tone}>{status.label}</StatusBadge> : null;
    }
    case 'date':
      return value ? <span className="whitespace-nowrap">{formatDay(String(value))}</span> : null;
    case 'text':
      // dir="auto": «iPhone 17 Pro Max» is cut at its own end, with its «…».
      return value === null || value === undefined ? null : (
        <span dir="auto" className="truncate">
          {value}
        </span>
      );
  }
}
