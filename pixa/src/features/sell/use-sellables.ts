import { useMemo } from 'react';
import { useRpcQuery } from '@/backend';
import type { Sellable } from './api';
import { buildIndex, type SellableIndex } from './sellables';

const EMPTY_INDEX = buildIndex([]);

/**
 * What the branch sells (`api.list_sellables`), indexed for the search as
 * the cashier types (./sellables.ts). Kept between visits: it changes when
 * a command does (a sale, a receipt of stock), and is fetched again then.
 */
export function useSellables(): { index: SellableIndex; isPending: boolean; error: unknown; refetch: () => void } {
  const query = useRpcQuery<{ items: Sellable[] }>('list_sellables', {}, { staleTime: 5 * 60_000 });
  const index = useMemo(() => (query.data ? buildIndex(query.data.items) : EMPTY_INDEX), [query.data]);
  const { refetch } = query;
  return {
    index,
    isPending: query.isPending,
    error: query.error,
    refetch: () => {
      void refetch();
    },
  };
}
