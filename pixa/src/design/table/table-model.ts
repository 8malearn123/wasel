import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createSortedRowModel,
  functionalUpdate,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnFiltersState,
  type FilterFn,
  type Row,
  type RowData,
  type RowSelectionState,
  type SortFn,
  type TableFeatures,
  type Updater,
} from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { LOCALE } from '../locale';
import { firstSortIsDescending, isSearchable, isSortable, type TableColumn } from './columns';
import { inRange, resolvePreset, type DateRange, type IsoDate } from './period';
import { normalizeForSearch, normalizeQuery } from './search';
import { periodIsActive, type TableView, type TableViewSchema } from './view';

/** The hidden column that holds each row's searchable text, normalized once. */
export const SEARCH_COLUMN = '__search';

// Arabic collation whatever the app's language: the data (names, products) is Arabic.
const collator = new Intl.Collator(LOCALE, { numeric: true, sensitivity: 'base' });

/** Arabic alphabetical order, numbers inside text by value («فاتورة 9» before «فاتورة 10»). */
const sortCollated: SortFn<TableFeatures, RowData> = (rowA, rowB, columnId) =>
  collator.compare(String(rowA.getValue(columnId) ?? ''), String(rowB.getValue(columnId) ?? ''));

/** The query, already normalized, is in the row's normalized text. */
const filterSearch: FilterFn<TableFeatures, RowData> = (row, columnId, query: string) =>
  String(row.getValue(columnId) ?? '').includes(query);

/** The row's value is one of the picked values. */
const filterOneOf: FilterFn<TableFeatures, RowData> = (row, columnId, values: readonly string[]) =>
  values.includes(String(row.getValue(columnId)));

/** One of the row's values (TableColumn.filterValues) is one of the picked values. */
function filterAnyOf<T extends RowData>(valuesOf: (row: T) => readonly string[]): FilterFn<TableModelFeatures, T> {
  return (row, _columnId, picked: readonly string[]) => valuesOf(row.original).some((value) => picked.includes(value));
}

/** The row's business day is in the range. */
const filterPeriod: FilterFn<TableFeatures, RowData> = (row, columnId, range: DateRange) => {
  const day = row.getValue(columnId);
  return typeof day === 'string' && inRange(day.slice(0, 10), range);
};

export const tableModelFeatures = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  columnVisibilityFeature,
  rowSelectionFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns: { basic: sortFn_basic, collated: sortCollated },
  filterFns: { search: filterSearch, oneOf: filterOneOf, period: filterPeriod },
});

export type TableModelFeatures = typeof tableModelFeatures;
export type TableRow<T extends RowData> = Row<TableModelFeatures, T>;

/** The column filters a view asks for, with «this week» turned into days. */
export function viewToFilters(view: TableView, schema: TableViewSchema, today: IsoDate): ColumnFiltersState {
  const filters: ColumnFiltersState = [];
  const query = normalizeQuery(view.q);
  if (query) filters.push({ id: SEARCH_COLUMN, value: query });
  for (const filter of schema.filters) {
    if (filter.type === 'options') {
      const values = view.options[filter.id];
      if (values?.length) filters.push({ id: filter.id, value: values });
    } else {
      const period = view.periods[filter.id];
      if (!period || !periodIsActive(period)) continue;
      const range: DateRange =
        period.preset === 'custom' ? { from: period.from ?? null, to: period.to ?? null } : resolvePreset(period.preset, today);
      filters.push({ id: filter.id, value: range });
    }
  }
  return filters;
}

export interface TableModelOptions<T extends RowData> {
  data: readonly T[];
  columns: readonly TableColumn<T>[];
  getRowId: (row: T) => string;
  view: TableView;
  schema: TableViewSchema;
  today: IsoDate;
  selectable: boolean;
  /** The server already searched, filtered and sorted the rows. */
  manual: boolean;
}

/**
 * The TanStack table behind a DataTable: rows searched, filtered and sorted
 * as the view says (in the browser, unless `manual`), and the selection.
 * The selection is cleared whenever the search or the filters change, so a
 * bulk action never reaches rows that are no longer on screen.
 */
export function useTableModel<T extends RowData>({ data, columns, getRowId, view, schema, today, selectable, manual }: TableModelOptions<T>) {
  const filterTypes = useMemo(() => new Map(schema.filters.map((filter) => [filter.id, filter.type])), [schema]);

  const tableColumns = useMemo(() => {
    const searchable = columns.filter((column) => isSearchable(column as TableColumn<unknown>));
    const defs: ColumnDef<TableModelFeatures, T, unknown>[] = columns.map((column) => ({
      id: column.id,
      accessorFn: (row: T) => column.value(row),
      enableSorting: isSortable(column as TableColumn<unknown>),
      sortFn: column.kind === 'text' || column.kind === 'status' ? 'collated' : 'basic',
      sortDescFirst: firstSortIsDescending(column.kind),
      sortUndefined: 'last',
      filterFn:
        filterTypes.get(column.id) === 'period' ? 'period' : column.filterValues ? filterAnyOf(column.filterValues) : 'oneOf',
    }));
    defs.push({
      id: SEARCH_COLUMN,
      // Read once per row and cached by the table: the normalized text of every searchable column.
      accessorFn: (row: T) => normalizeForSearch(searchable.map((column) => String(column.value(row) ?? '')).join('\n')),
      enableSorting: false,
      filterFn: 'search',
    });
    return defs;
  }, [columns, filterTypes]);

  const columnVisibility = useMemo(
    () =>
      Object.fromEntries([
        [SEARCH_COLUMN, false],
        ...columns.filter((column) => column.hidden).map((column) => [column.id, false] as const),
      ]),
    [columns],
  );

  const columnFilters = useMemo(() => viewToFilters(view, schema, today), [view, schema, today]);
  const sorting = useMemo(() => (view.sort ? [view.sort] : []), [view.sort]);

  // Selection is local; it starts again when the rows on screen change.
  const filtersKey = JSON.stringify(columnFilters);
  const [selection, setSelection] = useState<{ key: string; rows: RowSelectionState }>({ key: filtersKey, rows: {} });
  const rowSelection = selection.key === filtersKey ? selection.rows : {};
  const onRowSelectionChange = (updater: Updater<RowSelectionState>) =>
    setSelection({ key: filtersKey, rows: functionalUpdate(updater, rowSelection) });

  const table = useTable({
    features: tableModelFeatures,
    data,
    columns: tableColumns,
    getRowId: (row) => getRowId(row),
    state: { sorting, columnFilters, columnVisibility, rowSelection },
    onRowSelectionChange,
    enableRowSelection: selectable,
    enableMultiRowSelection: true,
    manualSorting: manual,
    manualFiltering: manual,
  });

  return table;
}
