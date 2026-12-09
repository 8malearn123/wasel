import { keepPreviousData } from '@tanstack/react-query';
import { useRpcQuery } from '@/backend';
import type { PricedCart, PricedLine } from './api';
import { cartLineInputs, type Cart } from './cart';
import type { planInput } from './payments';
import { asParams } from './rpc';

export interface LineError {
  key: string;
  details: Record<string, unknown>;
}

export interface PricedView {
  /** The database's answer for the cart as it is now: what «ادفع» and «أكمل البيع» may use. */
  current: PricedCart | undefined;
  /** The last answer, kept on screen while the next is asked (it may be for the cart before a change). */
  shown: PricedCart | undefined;
  /** Each line's price, by the line's id: from `shown`, where it is still that line's. */
  line: (id: string) => PricedLine | undefined;
  /** What stops a line from being sold here (contracts M2, price_cart `line_errors`). */
  lineError: (id: string) => LineError | undefined;
  /** Asking: a line just added has no price yet, and the totals are the last answer's. */
  pending: boolean;
  /** The whole cart was refused (a discount above a line's value, an archived item). */
  error: unknown;
}

/**
 * The cart as `api.price_cart` prices it: every number on the cart, and in
 * «الدفع» with the tenders, comes from here (contracts 1.7). A new line
 * shows at once with «يُسعَّر» until its price arrives; the totals stay on
 * screen, marked pending, in the meantime.
 */
export function usePricedCart(cart: Cart, payments?: ReturnType<typeof planInput>): PricedView {
  const lines = cartLineInputs(cart);
  const params: Record<string, unknown> = { lines };
  if (cart.docDiscount) params.doc_discount = cart.docDiscount;
  if (payments) params.payments = payments;
  const query = useRpcQuery<PricedCart>('price_cart', asParams(params), {
    enabled: lines.length > 0,
    placeholderData: keepPreviousData,
    // A price is the database's now: never kept past the next change of anything.
    staleTime: 0,
  });
  const shown = lines.length > 0 ? query.data : undefined;
  const current = query.isPlaceholderData ? undefined : shown;

  // An answer for the cart before a change still names the lines it priced in the same places:
  // a line keeps its price there only while it is the same item.
  function indexOf(id: string): number | undefined {
    const index = cart.lines.findIndex((line) => line.id === id);
    if (index < 0 || !shown) return undefined;
    if (current) return index;
    const priced = shown.lines[index];
    const line = cart.lines[index];
    if (!priced || !line) return undefined;
    const same = line.unitId === null ? priced.unit_id === null && priced.variant_id === line.variantId : priced.unit_id === line.unitId;
    return same && priced.qty === line.qty ? index : undefined;
  }

  return {
    current,
    shown,
    line: (id) => {
      const index = indexOf(id);
      return index === undefined ? undefined : shown?.lines[index];
    },
    lineError: (id) => {
      const index = indexOf(id);
      if (index === undefined) return undefined;
      const found = shown?.line_errors.find((error) => error.line_no === index + 1);
      return found ? { key: found.key, details: found.details } : undefined;
    },
    pending: lines.length > 0 && (current === undefined || query.isFetching) && !query.isError,
    error: query.error,
  };
}
