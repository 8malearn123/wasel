import { useDirection } from '@base-ui/react/direction-provider';
import type { RowData } from '@tanstack/react-table';
import { defaultRangeExtractor, useWindowVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { memo, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';
import { useDesignStrings } from '../strings';
import { Checkbox } from '../ui/checkbox';
import { columnTracks, holdsControl, isEndAligned, isSortable, renderCell, type TableColumn } from './columns';
import { GridCellContext } from './grid-cell';
import { moveInGrid, type GridPosition } from './grid-keys';
import type { TableRow } from './table-model';
import { useScrollMargin } from './use-scroll-margin';
import type { SortState } from './view';

/** Row heights in px: every row is the same height, so the list never measures. */
export const GRID_ROW_PX = 56;
const HEADER_PX = 48;
/** The selection column's track. */
const CHECKBOX_TRACK = '3.5rem';

export interface GridSelection {
  allSelected: boolean;
  someSelected: boolean;
  toggleAll: (value: boolean) => void;
}

export interface GridViewProps<T extends RowData> {
  label: string;
  rows: readonly TableRow<T>[];
  /** The columns on screen, hidden ones left out. */
  columns: readonly TableColumn<T>[];
  rowLabel: (row: T) => string;
  /** Set when rows can be ticked. */
  selection?: GridSelection;
  sort: SortState | null;
  onSort: (column: TableColumn<T>) => void;
  onRowOpen?: (row: T) => void;
  /** Called when the last rows come on screen (server mode). */
  onEndReached?: () => void;
}

const FOCUSABLE = 'button, [role="checkbox"], a[href], input, select, textarea';

function positionOf(element: Element | null): GridPosition | null {
  const cell = element?.closest<HTMLElement>('div[data-grid-row]');
  if (!cell) return null;
  return { row: Number(cell.dataset.gridRow), col: Number(cell.dataset.gridCol) };
}

/**
 * The table from md up: an ARIA grid with a sticky header, virtualized
 * against the window (2,000 rows draw about 30), one Tab stop, and the APG
 * grid's keys (grid-keys.ts). Space ticks the row, Ctrl+A ticks every row the
 * filters leave, Enter opens the row, Escape unticks everything.
 */
export function GridView<T extends RowData>({
  label,
  rows,
  columns,
  rowLabel,
  selection,
  sort,
  onSort,
  onRowOpen,
  onEndReached,
}: GridViewProps<T>) {
  const strings = useDesignStrings();
  const direction = useDirection();
  const bodyRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollMargin = useScrollMargin(bodyRef);
  const [active, setActive] = useState<GridPosition>({ row: 0, col: 0 });
  const focusPending = useRef(false);

  const offset = selection ? 1 : 0;
  const colCount = columns.length + offset;
  const rowCount = rows.length + 1;
  // The active cell, kept inside the grid when rows or columns go away.
  const tabStop: GridPosition = {
    row: Math.min(active.row, rowCount - 1),
    col: Math.min(active.col, colCount - 1),
  };
  const activeIndex = tabStop.row - 1;

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => GRID_ROW_PX,
    overscan: 8,
    scrollMargin,
    // Scrolling to a row leaves it clear of the sticky header.
    scrollPaddingStart: HEADER_PX,
    getItemKey: (index) => rows[index]?.id ?? index,
    // The active row stays drawn while it is scrolled away, so focus is never lost.
    rangeExtractor: (range) => {
      const indexes = defaultRangeExtractor(range);
      if (activeIndex >= 0 && activeIndex < range.count && !indexes.includes(activeIndex)) {
        indexes.push(activeIndex);
        indexes.sort((a, b) => a - b);
      }
      return indexes;
    },
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? -1;

  useEffect(() => {
    if (onEndReached && rows.length > 0 && lastIndex >= rows.length - 10) onEndReached();
  }, [lastIndex, rows.length, onEndReached]);

  // Focus follows the keyboard once the active cell is drawn.
  useEffect(() => {
    if (!focusPending.current) return;
    const cell = gridRef.current?.querySelector<HTMLElement>(
      `[data-grid-row="${tabStop.row}"][data-grid-col="${tabStop.col}"]`,
    );
    if (!cell) return;
    focusPending.current = false;
    const target = cell.querySelector<HTMLElement>(FOCUSABLE) ?? cell;
    target.focus({ preventScroll: true });
  });

  const template = [selection ? CHECKBOX_TRACK : null, ...columns.map((column) => column.width ?? columnTracks[column.kind])]
    .filter(Boolean)
    .join(' ');

  function moveTo(next: GridPosition) {
    setActive(next);
    focusPending.current = true;
    // The header row is sticky, so it is always on screen; going up to it
    // (Ctrl+Home from row 2,000) brings the first rows back under it.
    if (rows.length > 0) virtualizer.scrollToIndex(Math.max(next.row - 1, 0), { align: 'auto' });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const position = positionOf(target);
    if (!position) return;
    const pageRows = Math.max(Math.floor((window.innerHeight - HEADER_PX) / GRID_ROW_PX) - 1, 1);
    const next = moveInGrid(event, position, { rows: rowCount, cols: colCount, pageRows }, direction);
    if (next) {
      event.preventDefault();
      moveTo(next);
      return;
    }
    const row = position.row > 0 ? rows[position.row - 1] : undefined;
    const onWidget = target.matches(FOCUSABLE);
    if (event.key === ' ' && selection && row && !onWidget) {
      event.preventDefault();
      row.toggleSelected();
    } else if ((event.key === 'a' || event.key === 'A') && (event.ctrlKey || event.metaKey) && selection) {
      event.preventDefault();
      selection.toggleAll(true);
    } else if (event.key === 'Escape' && selection && (selection.someSelected || selection.allSelected)) {
      event.preventDefault();
      selection.toggleAll(false);
    } else if (event.key === 'Enter' && onRowOpen && row && !onWidget) {
      event.preventDefault();
      onRowOpen(row.original);
    }
  }

  function onFocus(event: FocusEvent<HTMLDivElement>) {
    const position = positionOf(event.target);
    if (position && (position.row !== active.row || position.col !== active.col)) setActive(position);
  }

  /** tabIndex for a cell (or its control): 0 for the one Tab stop. */
  const tabIndexAt = (row: number, col: number): 0 | -1 => (row === tabStop.row && col === tabStop.col ? 0 : -1);

  const sortIcon = (column: TableColumn<T>) => {
    if (sort?.id !== column.id) return <ArrowUpDown size={16} className="text-ink-2" aria-hidden />;
    return sort.desc ? <ArrowDown size={16} aria-hidden /> : <ArrowUp size={16} aria-hidden />;
  };

  return (
    <div
      ref={gridRef}
      role="grid"
      aria-label={label}
      aria-rowcount={rowCount}
      aria-colcount={colCount}
      aria-multiselectable={selection ? true : undefined}
      data-slot="data-table-grid"
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      className="rounded-18 bg-panel"
    >
      <div role="rowgroup" className="sticky top-0 z-10 rounded-t-18 border-b border-line bg-panel">
        <div role="row" aria-rowindex={1} className="grid h-12 items-center" style={{ gridTemplateColumns: template }}>
          {selection ? (
            <div role="columnheader" data-grid-row={0} data-grid-col={0} aria-colindex={1} className="flex justify-center">
              <Checkbox
                aria-label={strings.table.selectAll}
                checked={selection.allSelected}
                indeterminate={selection.someSelected && !selection.allSelected}
                onCheckedChange={(checked) => selection.toggleAll(checked)}
                tabIndex={tabIndexAt(0, 0)}
              />
            </div>
          ) : null}
          {columns.map((column, index) => {
            const col = index + offset;
            const sortable = isSortable(column as TableColumn<unknown>);
            const sorted = sort?.id === column.id;
            return (
              <div
                key={column.id}
                role="columnheader"
                data-grid-row={0}
                data-grid-col={col}
                aria-colindex={col + 1}
                aria-sort={sorted ? (sort.desc ? 'descending' : 'ascending') : undefined}
                tabIndex={sortable ? undefined : tabIndexAt(0, col)}
                className={cn(
                  'flex min-w-0 items-center px-4 text-13 font-semibold text-ink-2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
                  isEndAligned(column.kind) && 'justify-end text-end',
                )}
              >
                {sortable ? (
                  <button
                    type="button"
                    tabIndex={tabIndexAt(0, col)}
                    onClick={() => onSort(column)}
                    className={cn(
                      '-mx-2 inline-flex h-11 min-w-0 cursor-pointer items-center gap-1 rounded-12 px-2 transition-colors hover:bg-ink/5 hover:text-ink',
                      sorted && 'text-ink',
                    )}
                  >
                    <span className="truncate">{column.header}</span>
                    {sortIcon(column)}
                  </button>
                ) : (
                  <span className="truncate">{column.header}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div ref={bodyRef} role="rowgroup" className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {items.map((item) => {
          const row = rows[item.index];
          if (!row) return null;
          const rowNumber = item.index + 1;
          return (
            <GridRow
              key={item.key}
              row={row}
              rowNumber={rowNumber}
              top={item.start - virtualizer.options.scrollMargin}
              columns={columns}
              template={template}
              checkboxLabel={selection ? strings.table.selectRow(rowLabel(row.original)) : undefined}
              selected={selection ? row.getIsSelected() : undefined}
              activeCol={rowNumber === tabStop.row ? tabStop.col : null}
              onRowOpen={onRowOpen}
            />
          );
        })}
      </div>
    </div>
  );
}

interface GridRowProps<T extends RowData> {
  row: TableRow<T>;
  /** 1 for the first data row: row 0 is the header. */
  rowNumber: number;
  /** Its offset from the top of the rows, in px. */
  top: number;
  columns: readonly TableColumn<T>[];
  template: string;
  /** The row's checkbox name, when rows can be ticked. */
  checkboxLabel?: string;
  selected?: boolean;
  /** The column of the grid's one Tab stop, when it is in this row. */
  activeCol: number | null;
  onRowOpen?: (row: T) => void;
}

function GridRowView<T extends RowData>({
  row,
  rowNumber,
  top,
  columns,
  template,
  checkboxLabel,
  selected,
  activeCol,
  onRowOpen,
}: GridRowProps<T>) {
  const { format } = useDesignStrings();
  const offset = checkboxLabel === undefined ? 0 : 1;
  const tabIndexAt = (col: number): 0 | -1 => (col === activeCol ? 0 : -1);
  return (
    <div
      role="row"
      aria-rowindex={rowNumber + 1}
      aria-selected={selected}
      data-selected={selected || undefined}
      onClick={onRowOpen ? (event) => !(event.target as HTMLElement).closest(FOCUSABLE) && onRowOpen(row.original) : undefined}
      className={cn(
        'absolute inset-x-0 top-0 grid h-14 items-center border-b border-line transition-colors last:border-b-0 data-selected:bg-surface',
        onRowOpen && 'cursor-pointer hover:bg-surface',
      )}
      style={{ gridTemplateColumns: template, transform: `translateY(${top}px)` }}
    >
      {checkboxLabel === undefined ? null : (
        <div role="gridcell" data-grid-row={rowNumber} data-grid-col={0} aria-colindex={1} className="flex justify-center">
          <Checkbox
            aria-label={checkboxLabel}
            checked={Boolean(selected)}
            onCheckedChange={(checked) => row.toggleSelected(checked)}
            tabIndex={tabIndexAt(0)}
          />
        </div>
      )}
      {columns.map((column, index) => {
        const col = index + offset;
        const tabIndex = tabIndexAt(col);
        return (
          <div
            key={column.id}
            role="gridcell"
            data-grid-row={rowNumber}
            data-grid-col={col}
            aria-colindex={col + 1}
            tabIndex={holdsControl(column, row.original) ? undefined : tabIndex}
            className={cn(
              'flex min-w-0 items-center px-4 text-15 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
              isEndAligned(column.kind) && 'justify-end text-end tabular-nums',
            )}
          >
            <GridCellContext value={tabIndex}>{renderCell(column, row.original, format)}</GridCellContext>
          </div>
        );
      })}
    </div>
  );
}

/**
 * A row that stays on screen while the grid scrolls is not drawn again: a
 * fling then mounts the few rows coming in, not all thirty (keep `columns`
 * and `onRowOpen` stable).
 */
const GridRow = memo(GridRowView) as typeof GridRowView;
