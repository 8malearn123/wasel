import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { defaultView, parseView, writeView, type PeriodValue, type SortState, type TableView, type TableViewSchema } from './view';

export interface TableViewActions {
  setQuery: (q: string) => void;
  setSort: (sort: SortState | null) => void;
  /** Picks or unpicks one value of an options filter. */
  toggleOption: (filterId: string, value: string) => void;
  /** The one value of a `single` options filter, or null for none. */
  pickOption: (filterId: string, value: string | null) => void;
  /** A period filter's value; null for «all days». */
  setPeriod: (filterId: string, value: PeriodValue | null) => void;
  /** Removes one filter (all its values). */
  clearFilter: (filterId: string) => void;
  /** Removes the search and every filter; the sort stays. */
  clearAll: () => void;
  /** Removes every filter; the search and the sort stay. */
  clearFilters: () => void;
}

/**
 * The view of a list, read from and written to the URL's search params. Every
 * component that shows or changes the view (DataTable, FilterBar) calls it
 * with the same schema; the URL keeps them in step.
 *
 * Changes replace the history entry instead of adding one, so Back leaves
 * the list instead of undoing filters one at a time.
 *
 * Define the schema once, outside the component: it is compared by identity.
 */
export function useTableView(schema: TableViewSchema): [TableView, TableViewActions] {
  const [params, setParams] = useSearchParams();
  const serialized = params.toString();
  // Parse once per URL, not once per render.
  const view = useMemo(() => parseView(new URLSearchParams(serialized), schema), [serialized, schema]);

  const update = useCallback(
    (change: (view: TableView) => TableView) => {
      setParams(
        (current) => {
          const next = change(parseView(current, schema));
          return writeView(current, next, schema);
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setParams, schema],
  );

  const actions = useMemo<TableViewActions>(
    () => ({
      setQuery: (q) => update((current) => ({ ...current, q })),
      setSort: (sort) => update((current) => ({ ...current, sort })),
      toggleOption: (filterId, value) =>
        update((current) => {
          const picked = current.options[filterId] ?? [];
          const values = picked.includes(value) ? picked.filter((item) => item !== value) : [...picked, value];
          return { ...current, options: { ...current.options, [filterId]: values } };
        }),
      pickOption: (filterId, value) =>
        update((current) => {
          const options = { ...current.options };
          if (value === null) delete options[filterId];
          else options[filterId] = [value];
          return { ...current, options };
        }),
      setPeriod: (filterId, value) =>
        update((current) => {
          const periods = { ...current.periods };
          if (value) periods[filterId] = value;
          else delete periods[filterId];
          return { ...current, periods };
        }),
      clearFilter: (filterId) =>
        update((current) => {
          const options = { ...current.options };
          const periods = { ...current.periods };
          delete options[filterId];
          delete periods[filterId];
          return { ...current, options, periods };
        }),
      clearAll: () => update((current) => ({ ...defaultView(schema), sort: current.sort })),
      clearFilters: () => update((current) => ({ ...current, options: {}, periods: {} })),
    }),
    [update, schema],
  );

  return [view, actions];
}
