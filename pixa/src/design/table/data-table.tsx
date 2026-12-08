import type { RowData } from '@tanstack/react-table';
import { ArrowDownUp, RotateCw, SearchX, X } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button, IconButton } from '../button';
import { buttonClasses } from '../button-classes';
import { useShopToday } from '../clock';
import { EmptyState } from '../empty-state';
import { ErrorState } from '../error-state';
import { Spinner } from '../spinner';
import { useDesignStrings } from '../strings';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { remInPx, useElementWidth } from '../use-element-width';
import { useBreakpoint } from '../use-media-query';
import { firstSortIsDescending, isSortable, sortWording, type TableColumn } from './columns';
import { layoutTable, type TableLayout } from './layout';
import { GridView } from './grid-view';
import { ListView, type PhoneRow } from './list-view';
import type { IsoDate } from './period';
import { useTableModel } from './table-model';
import { useTableView } from './use-table-view';
import { isNarrowed, type SortState, type TableViewSchema } from './view';

/** Server mode: the server searches, filters and sorts, and sends the rows a page at a time. */
export interface DataTableServer {
  /** More pages exist after the rows already here (the cursor is not null). */
  hasMore: boolean;
  /** The next page is on its way. */
  loadingMore: boolean;
  /** The next page failed; the table offers a retry. */
  loadMoreFailed?: boolean;
  /** Fetches the next page. Called when the last rows come on screen, and by the retry. */
  onLoadMore: () => void;
  /** How many rows the view has in all, when the server counts them. */
  total?: number;
}

export interface DataTableSelection<T> {
  /**
   * The bulk actions for the ticked rows, in the bar that appears when one is
   * ticked: «اطبع الملصقات», «انقل». `clear` unticks them after the action.
   */
  actions: (rows: T[], clear: () => void) => ReactNode;
}

export interface DataTableProps<T extends RowData> {
  /** The table's name for screen readers: «فواتير اليوم». */
  label: string;
  /** Client mode: every row, in any order. Server mode: the pages loaded so far, as the server sorted them. */
  data: readonly T[];
  columns: readonly TableColumn<T>[];
  /** The view's schema, shared with the FilterBar above the table (defined once, outside the component). */
  schema: TableViewSchema;
  getRowId: (row: T) => string;
  /** A row's name, for its checkbox: «الفاتورة 1024». */
  rowLabel: (row: T) => string;
  /** How a row reads on a phone. */
  phone: PhoneRow<T>;
  /** Opens a row: a click, Enter on the row, or the phone row's button. */
  onRowOpen?: (row: T) => void;
  /** Rows can be ticked, for the bulk actions. */
  selection?: DataTableSelection<T>;
  /** `loading` before the first rows; `error` when they failed. */
  status?: 'ready' | 'loading' | 'error';
  /** What failed and how to fix it, for `status="error"`. */
  error?: { title: string; fix: string };
  onRetry?: () => void;
  /** When there are no rows at all (not when the filters leave none): an EmptyState with the way to the first row. */
  empty?: ReactNode;
  server?: DataTableServer;
  /**
   * Today in the shop, for «اليوم» and «هذا الأسبوع» (`YYYY-MM-DD`). By
   * default the day of <NowProvider>'s clock (the database's in the demo,
   * D25), else of the device's clock when the table mounted.
   */
  today?: IsoDate;
  className?: string;
}

/**
 * A list of records: invoices, devices, customers, movements.
 *
 * - It lays out by its own width, not the window's (./layout.ts): from 45rem
 *   (720px) it is a grid with a sticky header and sortable columns, and
 *   `from` columns join while they fit; narrower, a list of rows with a sort
 *   menu. Beside the sidebar at 1024px the page is 720px: a grid of the
 *   columns that fit there. Either way it is virtualized against the
 *   window, so 2,000 rows scroll like 20.
 * - Its search, sort and filters live in the URL (useTableView), shared with
 *   the FilterBar above it.
 * - Client mode searches, filters and sorts in the browser. Server mode
 *   (`server`) shows the pages a cursor brought, as the server ordered them,
 *   and asks for the next page near the end.
 * - Figures and money sit at the end of their cells, in digits of one width;
 *   IMEIs are ImeiChips, statuses StatusBadges.
 */
export function DataTable<T extends RowData>({
  label,
  data,
  columns,
  schema,
  getRowId,
  rowLabel,
  phone,
  onRowOpen,
  selection,
  status = 'ready',
  error,
  onRetry,
  empty,
  server,
  today,
  className,
}: DataTableProps<T>) {
  const strings = useDesignStrings();
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  // Before the table is measured, and where nothing can measure it (jsdom): the window's breakpoints.
  const windowMd = useBreakpoint('md');
  const windowLg = useBreakpoint('lg');
  const windowXl = useBreakpoint('xl');
  const [view, actions] = useTableView(schema);
  const shopToday = useShopToday(today);

  const table = useTableModel({
    data,
    columns,
    getRowId,
    view,
    schema,
    today: shopToday,
    selectable: Boolean(selection),
    manual: Boolean(server),
  });
  const rows = table.getRowModel().rows;
  const selectedRows = selection ? table.getSelectedRowModel().rows : [];
  const allSelected = selection ? table.getIsAllRowsSelected() : false;
  const someSelected = selection ? table.getIsSomeRowsSelected() : false;
  const clearSelection = () => table.toggleAllRowsSelected(false);

  // The layout drawn last, so a grid at the edge of 45rem stays one (layout.ts).
  const [wasGrid, setWasGrid] = useState(false);
  const selectable = Boolean(selection);
  // The same columns while nothing changes, so the rows on screen are not drawn again.
  const layout = useMemo<TableLayout<T>>(() => {
    if (width === null) {
      return {
        grid: windowMd,
        columns: columns.filter((column) => {
          if (column.hidden) return false;
          if (column.from === 'lg') return windowLg;
          if (column.from === 'xl') return windowXl;
          return true;
        }),
      };
    }
    return layoutTable(columns, { widthRem: width / remInPx(), selectable, wasGrid });
  }, [columns, width, windowMd, windowLg, windowXl, selectable, wasGrid]);
  // Kept while rendering, as React advises for what the last render decided.
  if (layout.grid !== wasGrid) setWasGrid(layout.grid);
  const wide = layout.grid;
  const shown = layout.columns;

  function sortBy(column: TableColumn<T>) {
    const next: SortState =
      view.sort?.id === column.id ? { id: column.id, desc: !view.sort.desc } : { id: column.id, desc: firstSortIsDescending(column.kind) };
    actions.setSort(next);
  }

  const total = server ? server.total : data.length;
  const loadMore = server && server.hasMore && !server.loadingMore && !server.loadMoreFailed ? server.onLoadMore : undefined;

  let body: ReactNode;
  if (status === 'loading') {
    body = (
      <div className="flex justify-center rounded-18 bg-panel py-12">
        <Spinner size="lg" />
      </div>
    );
  } else if (status === 'error') {
    body = (
      <div className="rounded-18 bg-panel">
        <ErrorState
          headingLevel={3}
          title={error?.title ?? strings.table.loadMoreFailed}
          fix={error?.fix ?? ''}
          action={
            onRetry ? (
              <Button icon={<RotateCw />} onClick={onRetry}>
                {strings.table.retry}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  } else if (rows.length === 0 && !isNarrowed(view)) {
    body = <div className="rounded-18 bg-panel">{empty}</div>;
  } else if (rows.length === 0) {
    body = (
      <div className="rounded-18 bg-panel">
        <EmptyState
          headingLevel={3}
          icon={<SearchX />}
          title={strings.table.noResults}
          description={strings.table.noResultsFix}
          action={<Button onClick={actions.clearAll}>{strings.filters.clearAll}</Button>}
        />
      </div>
    );
  } else if (wide) {
    body = (
      <GridView
        label={label}
        rows={rows}
        columns={shown}
        rowLabel={rowLabel}
        selection={selection ? { allSelected, someSelected, toggleAll: (value) => table.toggleAllRowsSelected(value) } : undefined}
        sort={view.sort}
        onSort={sortBy}
        onRowOpen={onRowOpen}
        onEndReached={loadMore}
      />
    );
  } else {
    body = (
      <ListView
        label={label}
        rows={rows}
        phone={phone}
        rowLabel={rowLabel}
        selectable={Boolean(selection)}
        onRowOpen={onRowOpen}
        onEndReached={loadMore}
      />
    );
  }

  const sortable = columns.filter((column) => isSortable(column as TableColumn<unknown>) && !column.hidden);
  const sortValue = view.sort ? `${view.sort.desc ? '-' : ''}${view.sort.id}` : '';

  return (
    <div ref={rootRef} data-slot="data-table" data-layout={wide ? 'grid' : 'list'} className={cn('flex flex-col gap-3', className)}>
      {/* As tall as the phone's sort button; on a grid, only the count's line (none for a list from the server). */}
      <div className={cn('flex items-center justify-between gap-3', !wide && 'min-h-11')}>
        {/* Says how many rows the search and filters leave, when they change. */}
        <p role="status" data-slot="data-table-count" className="text-13 text-ink-2">
          {status === 'ready' && total !== undefined ? strings.table.rowCount(rows.length, total) : null}
        </p>
        {!wide && status === 'ready' && rows.length > 1 && sortable.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonClasses({ variant: 'quiet' })}>
              <ArrowDownUp />
              {strings.table.sort}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={sortValue}
                onValueChange={(value: string) => {
                  const desc = value.startsWith('-');
                  actions.setSort({ id: desc ? value.slice(1) : value, desc });
                }}
              >
                {sortable.flatMap((column) => {
                  const wording = strings.table.sortOrder[sortWording(column.kind)];
                  const orders = firstSortIsDescending(column.kind)
                    ? ([true, false] as const)
                    : ([false, true] as const);
                  return orders.map((desc) => (
                    <DropdownMenuRadioItem key={`${column.id}-${desc}`} value={`${desc ? '-' : ''}${column.id}`}>
                      {strings.table.sortOption(column.header, desc ? wording.descending : wording.ascending)}
                    </DropdownMenuRadioItem>
                  ));
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {body}

      {server && status === 'ready' && rows.length > 0 ? (
        server.loadMoreFailed ? (
          <div role="alert" className="flex flex-col items-center gap-3 py-4 text-center">
            <p className="max-w-prose text-15 text-ink-2">{strings.table.loadMoreFailed}</p>
            <Button icon={<RotateCw />} onClick={server.onLoadMore}>
              {strings.table.retry}
            </Button>
          </div>
        ) : server.loadingMore ? (
          <div className="flex justify-center py-4">
            <Spinner label={strings.table.loadingMore} />
          </div>
        ) : null
      ) : null}

      {selection && selectedRows.length > 0 ? (
        <>
          {/* Room under the last row, so the bar never covers it. */}
          <div aria-hidden className="h-20" />
          <div
            data-slot="data-table-bulk-bar"
            className="fixed inset-x-4 bottom-above-tab-bar z-40 mx-auto flex max-w-dialog items-center gap-2 rounded-18 bg-panel p-2 ps-4 shadow-float lg:bottom-6"
          >
            <p role="status" className="flex-1 text-15 font-semibold">
              {strings.table.selected(selectedRows.length)}
            </p>
            {selection.actions(
              selectedRows.map((row) => row.original),
              clearSelection,
            )}
            <IconButton label={strings.table.clearSelection} icon={<X />} onClick={clearSelection} />
          </div>
        </>
      ) : null}
    </div>
  );
}
