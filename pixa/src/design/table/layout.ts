import { columnTracks, type ColumnKind, type TableColumn } from './columns';

/**
 * How a DataTable lays out in the room it has: the table's own width, not the
 * window's. Beside the 240px sidebar a 1024px window leaves the page 720px,
 * the same room a 768px tablet gives it without one, so the window alone
 * would put iPad columns into a laptop's page.
 *
 * - **The grid** from 45rem (720px) of the table's width: where it started
 *   when the table was as wide as an md (768px) window less the page's
 *   padding (D29). Narrower, the phone's rows.
 * - **Columns** that every width needs have no `from`. A column with
 *   `from: 'lg'`, then one with `from: 'xl'`, joins while the minimum widths
 *   of the columns still fit; the first that does not stops the rest, so a
 *   column never shows while one before it in priority hides. Nothing
 *   scrolls sideways.
 */

/** Where the grid starts, in rem of the table's own width. */
export const GRID_MIN_REM = 45;

/**
 * A grid stays a grid down to this much less: a scrollbar that the change of
 * layout brings or takes away moves the width by about 1rem, and must not
 * flip the layout back.
 */
const KEEP_GRID_REM = 1;

/** The selection column's minimum, as grid-view.tsx draws it. */
export const CHECKBOX_REM = 3.5;

/** The `rem` minimum at the start of a CSS track: `minmax(12rem, 3fr)` → 12, `3.5rem` → 3.5. */
export function trackMinRem(track: string): number | null {
  const match = /^\s*(?:minmax\(\s*)?(\d+(?:\.\d+)?)rem\b/.exec(track);
  return match ? Number(match[1]) : null;
}

const kindMinRem = Object.fromEntries(
  Object.entries(columnTracks).map(([kind, track]) => [kind, trackMinRem(track) ?? 0]),
) as Record<ColumnKind, number>;

/** The least a column's cells take: its own track's minimum, else its kind's. */
export function columnMinRem<T>(column: TableColumn<T>): number {
  return (column.width === undefined ? null : trackMinRem(column.width)) ?? kindMinRem[column.kind];
}

export interface TableLayout<T> {
  /** The grid, or the phone's rows. */
  grid: boolean;
  /** The grid's columns, in their order, hidden and unfitting ones left out. */
  columns: readonly TableColumn<T>[];
}

/**
 * The layout for a table `widthRem` wide. `wasGrid`: the layout drawn now,
 * so a grid at the edge stays one (KEEP_GRID_REM).
 */
export function layoutTable<T>(
  columns: readonly TableColumn<T>[],
  { widthRem, selectable, wasGrid }: { widthRem: number; selectable: boolean; wasGrid: boolean },
): TableLayout<T> {
  const visible = columns.filter((column) => !column.hidden);
  const optional = (column: TableColumn<T>) => column.from === 'lg' || column.from === 'xl';
  const required = visible.filter((column) => !optional(column));
  let used = (selectable ? CHECKBOX_REM : 0) + required.reduce((sum, column) => sum + columnMinRem(column), 0);
  const gridFrom = wasGrid ? GRID_MIN_REM - KEEP_GRID_REM : GRID_MIN_REM;
  if (widthRem < gridFrom || used > widthRem) return { grid: false, columns: required };

  const shown = new Set(required);
  // lg's columns, then xl's, each in the table's order.
  const queue = [...visible.filter((column) => column.from === 'lg'), ...visible.filter((column) => column.from === 'xl')];
  for (const column of queue) {
    const next = used + columnMinRem(column);
    if (next > widthRem) break;
    used = next;
    shown.add(column);
  }
  return { grid: true, columns: visible.filter((column) => shown.has(column)) };
}
