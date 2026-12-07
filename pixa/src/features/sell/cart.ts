import type { CartLineInput, LineDiscount, Sellable } from './api';

/**
 * The cart as the cashier builds it: what is sold and how many, the
 * discounts and price changes asked for. Never a price: `api.price_cart`
 * prices it (contracts 1.7), and the screen shows its answer.
 *
 * Pure functions over plain data, so the cart can be kept in this browser
 * (./cart-store.ts) and tested without a screen.
 */

export interface CartLine {
  /** The line's own id, stable while it is in the cart: the screen's key, and the way to its price. */
  id: string;
  variantId: string;
  /** A device sold by itself (scanned by its IMEI, or used): null for a variant's next unit. */
  unitId: string | null;
  qty: number;
  discount: LineDiscount | null;
  /** A price asked for instead of the shelf's, for one piece. */
  priceOverride: number | null;
  /** What shows before the database answers: the sellable's own words. */
  label: string;
  imei: string | null;
  serialNo: string | null;
  condition: string | null;
  grade: string | null;
  /** Serialized lines are one device each: their quantity stays 1. */
  serialized: boolean;
}

export interface Cart {
  lines: CartLine[];
  docDiscount: LineDiscount | null;
  /** The parked cart this one came back from: completing the sale removes it (contracts M2). */
  parkedCartId: string | null;
  parkedLabel: string | null;
}

export const EMPTY_CART: Cart = { lines: [], docDiscount: null, parkedCartId: null, parkedLabel: null };

/** What adding did: a new line, one more on a line, or nothing (the device is in the cart already). */
export type AddOutcome = { kind: 'added'; line: CartLine } | { kind: 'more'; line: CartLine } | { kind: 'already'; line: CartLine };

/** The most of one item a line takes: the database's limit (contracts, CartLineInput). */
export const MAX_QTY = 9999;

export function newLineId(): string {
  return crypto.randomUUID();
}

/**
 * Adds a sellable: a device by itself once only; a variant sold by quantity
 * one more on its line; a sealed device by its variant, a line of its own
 * each (its line's quantity is 1, contracts M2).
 */
export function addSellable(cart: Cart, item: Sellable, id: string = newLineId()): { cart: Cart; outcome: AddOutcome } {
  const serialized = item.unit_id !== null || item.tracking === 'serialized';
  if (item.unit_id !== null) {
    const existing = cart.lines.find((line) => line.unitId === item.unit_id);
    if (existing) return { cart, outcome: { kind: 'already', line: existing } };
  } else if (!serialized) {
    const existing = cart.lines.find((line) => line.unitId === null && line.variantId === item.variant_id);
    if (existing) {
      const line = { ...existing, qty: Math.min(existing.qty + 1, MAX_QTY) };
      return { cart: replaceLine(cart, line), outcome: { kind: 'more', line } };
    }
  }
  const line: CartLine = {
    id,
    variantId: item.variant_id,
    unitId: item.unit_id,
    qty: 1,
    discount: null,
    priceOverride: null,
    label: item.label,
    imei: item.imei1 ?? null,
    serialNo: item.serial_no ?? null,
    condition: item.condition,
    grade: item.grade,
    serialized,
  };
  return { cart: { ...cart, lines: [...cart.lines, line] }, outcome: { kind: 'added', line } };
}

function replaceLine(cart: Cart, line: CartLine): Cart {
  return { ...cart, lines: cart.lines.map((each) => (each.id === line.id ? line : each)) };
}

function updateLine(cart: Cart, id: string, change: (line: CartLine) => CartLine): Cart {
  const line = cart.lines.find((each) => each.id === id);
  return line ? replaceLine(cart, change(line)) : cart;
}

/** A quantity from 1 to MAX_QTY; a device's line stays at 1. */
export function setQty(cart: Cart, id: string, qty: number): Cart {
  return updateLine(cart, id, (line) =>
    line.serialized ? line : { ...line, qty: Math.max(1, Math.min(MAX_QTY, Math.trunc(qty))) },
  );
}

export function removeLine(cart: Cart, id: string): Cart {
  const lines = cart.lines.filter((line) => line.id !== id);
  return lines.length === 0 ? { ...cart, lines, docDiscount: null } : { ...cart, lines };
}

/** A discount of zero is no discount. */
function cleanDiscount(discount: LineDiscount | null): LineDiscount | null {
  return discount === null || discount.value <= 0 ? null : discount;
}

export function setLineDiscount(cart: Cart, id: string, discount: LineDiscount | null): Cart {
  return updateLine(cart, id, (line) => ({ ...line, discount: cleanDiscount(discount) }));
}

export function setPriceOverride(cart: Cart, id: string, price: number | null): Cart {
  return updateLine(cart, id, (line) => ({ ...line, priceOverride: price }));
}

export function setDocDiscount(cart: Cart, discount: LineDiscount | null): Cart {
  return { ...cart, docDiscount: cleanDiscount(discount) };
}

/** How many pieces are in the cart. */
export function pieceCount(cart: Cart): number {
  return cart.lines.reduce((count, line) => count + line.qty, 0);
}

/** The lines as `price_cart`, `park_cart` and `complete_sale` take them. */
export function cartLineInputs(cart: Cart): CartLineInput[] {
  return cart.lines.map((line) => {
    const input: CartLineInput = line.unitId === null ? { variant_id: line.variantId, qty: line.qty } : { unit_id: line.unitId, qty: 1 };
    if (line.discount) input.discount = line.discount;
    if (line.priceOverride !== null) input.price_override = line.priceOverride;
    return input;
  });
}

/**
 * A parked cart back in the till: its lines as they were parked, named
 * from what the till sells here (`list_sellables`) where it can. A line it
 * cannot name shows the database's description once priced.
 */
export function cartFromParked(
  parked: { id: string; label: string | null; items: readonly CartLineInput[] },
  lookup: (input: CartLineInput) => Sellable | undefined,
  makeId: () => string = newLineId,
): Cart {
  const lines = parked.items.map((input): CartLine => {
    const item = lookup(input);
    const unitId = input.unit_id ?? null;
    return {
      id: makeId(),
      variantId: input.variant_id ?? item?.variant_id ?? '',
      unitId,
      qty: unitId === null ? input.qty : 1,
      discount: input.discount ?? null,
      priceOverride: input.price_override ?? null,
      label: item?.label ?? '',
      imei: item?.imei1 ?? null,
      serialNo: item?.serial_no ?? null,
      condition: item?.condition ?? null,
      grade: item?.grade ?? null,
      serialized: unitId !== null || item?.tracking === 'serialized',
    };
  });
  return { lines, docDiscount: null, parkedCartId: parked.id, parkedLabel: parked.label };
}

/*
 * What the browser keeps (./cart-store.ts), read back only when it still
 * has the cart's shape, and only its fields. Written out rather than with
 * zod: the till is a cashier's first screen, and zod would be most of its
 * chunk.
 */
type Fields = Partial<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';
const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function readDiscount(value: unknown): LineDiscount | null | undefined {
  if (value === null) return null;
  if (!isFields(value) || (value.kind !== 'amount' && value.kind !== 'percent') || !isWhole(value.value, 1)) return undefined;
  if (value.reason === undefined) return { kind: value.kind, value: value.value };
  return isText(value.reason) ? { kind: value.kind, value: value.value, reason: value.reason } : undefined;
}

function readLine(value: unknown): CartLine | undefined {
  if (!isFields(value)) return undefined;
  const { id, variantId, unitId, qty, priceOverride, label, imei, serialNo, condition, grade, serialized } = value;
  const discount = readDiscount(value.discount);
  if (!isText(id) || !isText(variantId) || !isTextOrNull(unitId) || !isWhole(qty, 1, MAX_QTY) || discount === undefined) return undefined;
  if (!(priceOverride === null || isWhole(priceOverride, 0)) || !isText(label) || typeof serialized !== 'boolean') return undefined;
  if (!isTextOrNull(imei) || !isTextOrNull(serialNo) || !isTextOrNull(condition) || !isTextOrNull(grade)) return undefined;
  return { id, variantId, unitId, qty, discount, priceOverride, label, imei, serialNo, condition, grade, serialized };
}

/** A cart the browser kept, or null when what it kept is not one. */
export function readStoredCart(value: unknown): Cart | null {
  if (!isFields(value) || !Array.isArray(value.lines)) return null;
  const lines = value.lines.map(readLine);
  const docDiscount = readDiscount(value.docDiscount);
  const { parkedCartId, parkedLabel } = value;
  if (lines.some((line) => line === undefined) || docDiscount === undefined || !isTextOrNull(parkedCartId) || !isTextOrNull(parkedLabel)) return null;
  return { lines: lines.filter((line) => line !== undefined), docDiscount, parkedCartId, parkedLabel };
}
