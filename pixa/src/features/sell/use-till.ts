import { useCallback, useSyncExternalStore } from 'react';
import { useRpcQuery } from '@/backend';
import { useActiveBranch, useFrameSession } from '@/app/session';
import { local } from '@/lib/storage';
import type { PosContext } from './api';

/**
 * The till: the branch's drawers, the one this device sells from, and its
 * shift (`api.get_pos_context`). The drawer is remembered in this browser
 * for the branch (`pixa2:sell:register:<shop>:<branch>`); the first time,
 * the till takes a drawer with an open shift, else the first.
 */
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export interface Till {
  /** The branch's drawers, from the first answer. */
  context: PosContext | undefined;
  registers: PosContext['registers'];
  /** The drawer this device sells from: null when the branch has none. */
  registerId: string | null;
  registerName: string;
  /** Its shift that is not closed: open, or counted (then no sale until it closes). */
  shift: PosContext['open_shift'];
  choose: (registerId: string) => void;
  isPending: boolean;
  error: unknown;
  refetch: () => void;
}

export function useTill(): Till {
  const session = useFrameSession();
  const { branch } = useActiveBranch();
  const key = session.active && branch ? `sell:register:${session.active.shop_id}:${branch.id}` : null;
  const stored = useSyncExternalStore(subscribe, () => (key === null ? null : local.get(key)));

  // The drawers first, then the context of the one chosen (its shift).
  const all = useRpcQuery<PosContext>('get_pos_context', {}, { enabled: key !== null });
  const registers = all.data?.registers ?? [];
  const chosen =
    registers.find((register) => register.id === stored) ??
    registers.find((register) => register.open_shift_id !== null) ??
    registers[0] ??
    null;
  const own = useRpcQuery<PosContext>('get_pos_context', { register_id: chosen?.id }, { enabled: chosen !== null });

  const choose = useCallback(
    (registerId: string) => {
      if (key === null) return;
      local.set(key, registerId);
      for (const listener of listeners) listener();
    },
    [key],
  );

  const context = own.data ?? all.data;
  const { refetch: refetchAll } = all;
  const { refetch: refetchOwn } = own;
  return {
    context,
    registers,
    registerId: chosen?.id ?? null,
    registerName: chosen?.name ?? '',
    shift: chosen === null ? null : (own.data?.open_shift ?? null),
    choose,
    isPending: all.isPending || (chosen !== null && own.isPending),
    error: all.error ?? own.error,
    refetch: () => {
      void refetchAll();
      void refetchOwn();
    },
  };
}
