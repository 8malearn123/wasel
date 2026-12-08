import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { DataTableServer } from './data-table';
import { useTableView } from './use-table-view';
import type { TableView, TableViewSchema } from './view';

/** A page of a list, as every `api.list_*` returns it (contracts §1.6, Paged<T>). */
export interface CursorPage<T> {
  items: T[];
  /** Where the next page starts; null on the last page. */
  next_cursor: string | null;
}

/** Fetches one page of the view. The server searches, filters and sorts. */
export type CursorSource<T> = (request: {
  view: TableView;
  cursor: string | null;
  limit: number;
  signal: AbortSignal;
}) => Promise<CursorPage<T>>;

export interface CursorRows<T> {
  /** Every row of the pages loaded so far, in the server's order. */
  data: T[];
  /** For DataTable's `status`. */
  status: 'loading' | 'error' | 'ready';
  /** Why the first page failed, for the screen to say in its words (DataTable's `error`); null otherwise. */
  error: Error | null;
  /** For DataTable's `server`. */
  server: DataTableServer;
  /** Loads the first page again (after an error). */
  retry: () => void;
}

/**
 * Server mode's rows: the view from the URL goes to the server, pages come
 * back a cursor at a time (contracts §1.6: limit 1–200, 50 by default), and a
 * new search, sort or filter starts again from the first page. The sales
 * ledger uses it; lists that fit in memory use client mode.
 *
 *   const rows = useCursorRows(['sales'], salesSchema, (request) => api.list_sales(request));
 *   <DataTable data={rows.data} status={rows.status} server={rows.server} onRetry={rows.retry} … />
 *
 * The key is the caller's, whole: the cache keeps the pages under it and
 * nothing more. A list of the backend's keys it as useRpcQuery does, with
 * the scope and the actor, so another shop, branch or persona never reads
 * these pages (src/backend/README.md, «The actor»), and fetches through
 * `usePort()`, already bound to the actor, with its `networkMode`:
 *
 *   const port = usePort();
 *   const key = rpcKey('list_sales', withShopScope('list_sales', {}, useShopScope()), useActor());
 *   useCursorRows(key, salesSchema, source, { networkMode: port.networkMode });
 */
export function useCursorRows<T>(
  key: readonly unknown[],
  schema: TableViewSchema,
  source: CursorSource<T>,
  {
    limit = 50,
    networkMode,
  }: {
    limit?: number;
    /** TanStack Query's: 'always' for a source that needs no network (the demo's port). */
    networkMode?: 'online' | 'always';
  } = {},
): CursorRows<T> {
  const [view] = useTableView(schema);
  const query = useInfiniteQuery({
    networkMode,
    queryKey: [...key, view, limit],
    queryFn: ({ pageParam, signal }) => source({ view, cursor: pageParam, limit, signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  });

  const data = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const { fetchNextPage, refetch } = query;
  const failedMore = query.isFetchNextPageError;

  return {
    data,
    status: query.isPending ? 'loading' : query.isError && !failedMore ? 'error' : 'ready',
    error: query.isError && !failedMore ? query.error : null,
    server: {
      hasMore: query.hasNextPage,
      loadingMore: query.isFetchingNextPage,
      loadMoreFailed: failedMore,
      onLoadMore: () => void fetchNextPage(),
    },
    retry: () => void refetch(),
  };
}
