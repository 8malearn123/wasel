import { useMemo } from 'react';
import { useActiveBranch } from '@/app/session';
import { useRpcQuery } from '@/backend';
import type { ShopBranch } from './types';

export interface BranchName {
  id: string;
  name: string;
}

/** The shop's branches as the inventory screens need them (D32). */
export interface Branches {
  /** Every branch of the shop, to name the branch of any device or document. */
  all: readonly BranchName[];
  /** The member's own: a list's branch filter (the database takes no other), and the documents that open. */
  mine: readonly BranchName[];
  /** The branch the member works in now. */
  activeId: string | null;
  /** A branch's name; empty while the shop's branches load. */
  name: (id: string) => string;
  /** One of the member's branches: its documents open (D32). */
  isMine: (id: string) => boolean;
}

/**
 * The shop's branches from get_shop, which any member may read, and the
 * member's own from the session. Until get_shop answers, the member's.
 */
export function useBranches(): Branches {
  const { branch, branches } = useActiveBranch();
  const shop = useRpcQuery<{ branches: ShopBranch[] }>('get_shop', {}, { staleTime: 5 * 60_000 });
  const shopBranches = shop.data?.branches;
  return useMemo(() => {
    const mine = branches.map(({ id, name }) => ({ id, name }));
    const all = shopBranches ? [...shopBranches].sort((a, b) => a.ordinal - b.ordinal).map(({ id, name }) => ({ id, name })) : mine;
    const names = new Map([...all, ...mine].map((item) => [item.id, item.name]));
    const mineIds = new Set(mine.map((item) => item.id));
    return {
      all,
      mine,
      activeId: branch?.id ?? null,
      name: (id: string) => names.get(id) ?? '',
      isMine: (id: string) => mineIds.has(id),
    };
  }, [branch, branches, shopBranches]);
}
