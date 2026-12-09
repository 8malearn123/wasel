import { describe, expect, it } from 'vitest';
import type { Sellable } from './api';
import {
  addSellable,
  cartFromParked,
  cartLineInputs,
  EMPTY_CART,
  pieceCount,
  readStoredCart,
  removeLine,
  setDocDiscount,
  setLineDiscount,
  setPriceOverride,
  setQty,
  type Cart,
} from './cart';

const charger: Sellable = {
  kind: 'variant',
  variant_id: 'v-charger',
  unit_id: null,
  product_kind: 'accessory',
  tracking: 'quantity',
  label: 'شاحن أبل 20 واط',
  price: 7900,
  available_here: 25,
  condition: null,
  grade: null,
};
const sealed: Sellable = {
  kind: 'variant',
  variant_id: 'v-ip15',
  unit_id: null,
  product_kind: 'device',
  tracking: 'serialized',
  label: 'iPhone 15 · 128GB · أسود',
  price: 349900,
  available_here: 4,
  condition: 'new',
  grade: null,
};
const used: Sellable = {
  kind: 'unit',
  variant_id: 'v-ip13',
  unit_id: 'u-ip13',
  product_kind: 'device',
  tracking: 'serialized',
  label: 'iPhone 13 · 128GB · أبيض',
  price: 189900,
  available_here: 1,
  condition: 'used',
  grade: 'A',
  imei1: '353328117310001',
  imei2: null,
  serial_no: null,
};

let ids = 0;
const nextId = () => `line-${++ids}`;

function add(cart: Cart, item: Sellable) {
  return addSellable(cart, item, nextId());
}

describe('the cart', () => {
  it('adds an accessory once, then one more on its line', () => {
    const first = add(EMPTY_CART, charger);
    expect(first.outcome.kind).toBe('added');
    const second = add(first.cart, charger);
    expect(second.outcome.kind).toBe('more');
    expect(second.cart.lines).toHaveLength(1);
    expect(second.cart.lines[0]?.qty).toBe(2);
    expect(pieceCount(second.cart)).toBe(2);
  });

  it('gives each sealed device a line of its own, and a device by itself only once', () => {
    let cart = add(add(EMPTY_CART, sealed).cart, sealed).cart;
    expect(cart.lines.map((line) => [line.variantId, line.qty])).toEqual([
      ['v-ip15', 1],
      ['v-ip15', 1],
    ]);
    cart = add(cart, used).cart;
    const again = add(cart, used);
    expect(again.outcome.kind).toBe('already');
    expect(again.cart).toBe(cart);
    expect(cart.lines[2]).toMatchObject({ unitId: 'u-ip13', imei: '353328117310001', condition: 'used', grade: 'A', serialized: true });
  });

  it('keeps a device line at one, and a quantity between 1 and 9,999', () => {
    let cart = add(add(EMPTY_CART, charger).cart, used).cart;
    const [chargerLine, usedLine] = cart.lines;
    cart = setQty(cart, chargerLine?.id ?? '', 3);
    cart = setQty(cart, usedLine?.id ?? '', 2);
    expect(cart.lines.map((line) => line.qty)).toEqual([3, 1]);
    expect(setQty(cart, chargerLine?.id ?? '', 0).lines[0]?.qty).toBe(1);
    expect(setQty(cart, chargerLine?.id ?? '', 20_000).lines[0]?.qty).toBe(9999);
  });

  it('sends lines as price_cart and complete_sale take them, a device by its id alone', () => {
    let cart = add(add(add(EMPTY_CART, charger).cart, sealed).cart, used).cart;
    const [chargerLine, sealedLine] = cart.lines;
    cart = setLineDiscount(cart, chargerLine?.id ?? '', { kind: 'percent', value: 1000 });
    cart = setPriceOverride(cart, sealedLine?.id ?? '', 339900);
    cart = setDocDiscount(cart, { kind: 'amount', value: 500 });
    expect(cartLineInputs(cart)).toEqual([
      { variant_id: 'v-charger', qty: 1, discount: { kind: 'percent', value: 1000 } },
      { variant_id: 'v-ip15', qty: 1, price_override: 339900 },
      { unit_id: 'u-ip13', qty: 1 },
    ]);
    expect(cart.docDiscount).toEqual({ kind: 'amount', value: 500 });
  });

  it('drops a discount of zero, and the document discount with the last line', () => {
    let cart = add(EMPTY_CART, charger).cart;
    const id = cart.lines[0]?.id ?? '';
    cart = setLineDiscount(cart, id, { kind: 'amount', value: 0 });
    expect(cart.lines[0]?.discount).toBeNull();
    cart = setDocDiscount(cart, { kind: 'percent', value: 500 });
    cart = removeLine(cart, id);
    expect(cart).toEqual({ ...EMPTY_CART, lines: [] });
  });

  it('brings a parked cart back, named from what is sold here', () => {
    const cart = cartFromParked(
      {
        id: 'parked-1',
        label: 'زبون يعود بعد قليل',
        items: [
          { variant_id: 'v-charger', qty: 2, discount: { kind: 'amount', value: 300 } },
          { unit_id: 'u-ip13', qty: 1 },
          { variant_id: 'v-gone', qty: 1 },
        ],
      },
      (input) => [charger, used].find((item) => (input.unit_id ? item.unit_id === input.unit_id : item.variant_id === input.variant_id)),
      nextId,
    );
    expect(cart.parkedCartId).toBe('parked-1');
    expect(cart.parkedLabel).toBe('زبون يعود بعد قليل');
    expect(cart.lines.map((line) => [line.label, line.qty, line.serialized])).toEqual([
      ['شاحن أبل 20 واط', 2, false],
      ['iPhone 13 · 128GB · أبيض', 1, true],
      ['', 1, false],
    ]);
    expect(cartLineInputs(cart)[0]).toEqual({ variant_id: 'v-charger', qty: 2, discount: { kind: 'amount', value: 300 } });
  });

  it('keeps only a cart of its own shape in the browser, and only its fields', () => {
    const { cart: one, outcome } = add(EMPTY_CART, used);
    const cart = setDocDiscount(setLineDiscount(one, outcome.line.id, { kind: 'percent', value: 500, reason: 'وفاء' }), { kind: 'amount', value: 1000 });
    expect(cart.lines[0]?.discount).toEqual({ kind: 'percent', value: 500, reason: 'وفاء' });
    expect(readStoredCart(JSON.parse(JSON.stringify(cart)))).toEqual(cart);
    expect(readStoredCart({ ...cart, lines: cart.lines.map((line) => ({ ...line, extra: true })), more: 1 })).toEqual(cart);
    expect(readStoredCart({ lines: [{ id: 'x' }] })).toBeNull();
    expect(readStoredCart({ ...cart, lines: cart.lines.map((line) => ({ ...line, qty: 0 })) })).toBeNull();
    expect(readStoredCart({ ...cart, docDiscount: { kind: 'free', value: 1 } })).toBeNull();
    expect(readStoredCart([])).toBeNull();
    expect(readStoredCart(null)).toBeNull();
  });
});
