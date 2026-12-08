import { useMemo } from 'react';
import { useRpcQuery } from '@/backend';
import { categoryTree, PATH_SEPARATOR, withAncestors, type CategoryNode } from './catalog';
import type { Category } from './types';

export interface Categories {
  /** The categories in use, as a tree: the filters, and where a product may be filed. */
  tree: readonly CategoryNode[];
  /** The archived categories, by name. */
  archived: readonly Category[];
  /** Every category, archived ones too, to name the category of any product. */
  byId: ReadonlyMap<string, Category>;
  /** «جوالات › آيفون»; null without a category, or before the categories load. */
  path: (id: string | null) => string | null;
  /** A category and those above it (withAncestors). */
  ancestors: (id: string | null) => string[];
  status: 'loading' | 'error' | 'ready';
  error: unknown;
}

/** list_categories, the current and the archived, as the catalog's screens use them. */
export function useCategories(): Categories {
  const current = useRpcQuery<{ categories: Category[] }>('list_categories', {}, { staleTime: 60_000 });
  const archived = useRpcQuery<{ categories: Category[] }>('list_categories', { archived: true }, { staleTime: 60_000 });
  const currentList = current.data?.categories;
  const archivedList = archived.data?.categories;
  const status = current.isPending ? 'loading' : current.isError ? 'error' : 'ready';
  const error = current.error;
  return useMemo(() => {
    const list = currentList ?? [];
    const byId = new Map<string, Category>([...(archivedList ?? []), ...list].map((category) => [category.id, category]));
    const ancestors = (id: string | null) => withAncestors(id, byId);
    return {
      tree: categoryTree(list),
      archived: archivedList ?? [],
      byId,
      path: (id: string | null) => {
        const chain = ancestors(id);
        if (chain.length === 0) return null;
        return chain
          .reverse()
          .map((categoryId) => byId.get(categoryId)?.name ?? '')
          .join(PATH_SEPARATOR);
      },
      ancestors,
      status,
      error,
    };
  }, [currentList, archivedList, status, error]);
}
