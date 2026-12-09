import { useCallback, useSyncExternalStore } from 'react';
import { useActiveBranch, useFrameSession } from '@/app/session';
import { local } from '@/lib/storage';
import { EMPTY_CART, readStoredCart, type Cart } from './cart';

/**
 * The cart in this browser, for one member in one branch of one shop
 * (localStorage, `pixa2:sell:cart:<shop>:<branch>:<member>`): a reload, a
 * switch to «المعلّقة» and back, or the frame's exit keep it. Another
 * member on the same device, or another branch, has a cart of its own.
 */
const listeners = new Set<() => void>();
const cache = new Map<string, Cart>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function cartKey(shopId: string, branchId: string, memberId: string): string {
  return `sell:cart:${shopId}:${branchId}:${memberId}`;
}

/** The kept cart, when what is kept parses and is one. */
function parseStored(raw: string | null): Cart | null {
  if (raw === null) return null;
  try {
    return readStoredCart(JSON.parse(raw));
  } catch {
    // Not JSON: written by something else, or cut short.
    return null;
  }
}

export function readCart(key: string): Cart {
  const cached = cache.get(key);
  if (cached) return cached;
  const stored = parseStored(local.get(key)) ?? EMPTY_CART;
  cache.set(key, stored);
  return stored;
}

export function writeCart(key: string, cart: Cart): void {
  cache.set(key, cart);
  if (cart.lines.length === 0 && cart.parkedCartId === null) local.remove(key);
  else local.setJSON(key, cart);
  for (const listener of listeners) listener();
}

/** The scope's key, or null while there is no shop, branch or member to keep a cart for. */
export function useCartKey(): string | null {
  const session = useFrameSession();
  const { branch } = useActiveBranch();
  const active = session.active;
  if (!active || !branch) return null;
  return cartKey(active.shop_id, branch.id, active.member_id);
}

export type CartUpdate = Cart | ((cart: Cart) => Cart);

/** The member's cart here, and a way to change it. */
export function useCart(): [Cart, (update: CartUpdate) => void] {
  const key = useCartKey();
  const cart = useSyncExternalStore(subscribe, () => (key === null ? EMPTY_CART : readCart(key)));
  const update = useCallback(
    (change: CartUpdate) => {
      if (key === null) return;
      writeCart(key, typeof change === 'function' ? change(readCart(key)) : change);
    },
    [key],
  );
  return [cart, update];
}
