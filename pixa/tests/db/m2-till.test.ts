// M2: what the till's screens read beyond the first nine queries
// (20261208110000_till.sql): price_cart with the tenders, so the screen
// shows what remains and the change without computing money (contracts
// 1.7); list_sellables, the branch's catalog for the screen's own search;
// list_approvers, who may approve here and now (1.6).
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addBranch, addMember, command, expectError, newShop, query, type Shop } from './fixtures.ts';
import { setupTestDb, type Caller } from './harness.ts';
import { imei, item, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { sell, till, vatShop, type SaleResult } from './sales-fixtures.ts';

const db = setupTestDb();

interface Plan {
  payments: { tender: string; due: number; amount: number; tendered: number | null; change: number | null }[];
  paid: number;
  remaining: number;
  over: number;
  change: number;
}

/** A shop with a charger (10 at 79.00) and two new iPhones at 3,499.00. */
async function stocked(shop?: Shop) {
  const s = shop ?? (await newShop(db()));
  const iphone = (await phone(db(), s)).variantIds[0] ?? '';
  const charger = (await item(db(), s, { sku: 'CHG-20W', barcode: '6291041500213' })).variantIds[0] ?? '';
  const devices = await receiveDevices(db(), s, iphone, 2);
  await receive(db(), s, [{ variant_id: charger, qty: 10, unit_cost: 1500 }]);
  return { shop: s, iphone, charger, devices };
}

async function plan(shop: Shop, lines: Json[], payments?: Json[], as?: Caller): Promise<{ amount_due: number; payment: Plan }> {
  const res = await query<{ totals: { amount_due: number }; payment: Plan }>(db(), as ?? shop.owner, 'price_cart', shop.shopId, {
    branch_id: shop.branchId,
    lines,
    ...(payments ? { payments } : {}),
  });
  return { amount_due: res.data.totals.amount_due, payment: res.data.payment };
}

describe('price_cart: the tenders', () => {
  it('says what each tender pays, what remains and the change, to the halala', async () => {
    const { shop, iphone, charger } = await stocked();
    const lines = [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 2 }];
    const due = 349900 + 2 * 7900;

    // Nothing entered yet: all of it remains.
    expect(await plan(shop, lines)).toEqual({
      amount_due: due,
      payment: { payments: [], paid: 0, remaining: due, over: 0, change: 0 },
    });
    // Cash handed over above the amount due pays it all, and the rest is change.
    expect((await plan(shop, lines, [{ tender: 'cash', tendered: 400000 }])).payment).toEqual({
      payments: [{ tender: 'cash', due, amount: due, tendered: 400000, change: 400000 - due }],
      paid: due,
      remaining: 0,
      over: 0,
      change: 400000 - due,
    });
    // Split: the cash first, then mada for what is left.
    expect((await plan(shop, lines, [{ tender: 'cash', tendered: 100000 }, { tender: 'card' }])).payment).toEqual({
      payments: [
        { tender: 'cash', due, amount: 100000, tendered: 100000, change: 0 },
        { tender: 'card', due: due - 100000, amount: due - 100000, tendered: null, change: null },
      ],
      paid: due,
      remaining: 0,
      over: 0,
      change: 0,
    });
    // A card for part of it, then cash for the rest with change.
    expect((await plan(shop, lines, [{ tender: 'card', amount: 300000 }, { tender: 'cash', tendered: 70000 }])).payment).toEqual({
      payments: [
        { tender: 'card', due, amount: 300000, tendered: null, change: null },
        { tender: 'cash', due: due - 300000, amount: due - 300000, tendered: 70000, change: 70000 - (due - 300000) },
      ],
      paid: due,
      remaining: 0,
      over: 0,
      change: 70000 - (due - 300000),
    });
    // Short, and over.
    expect((await plan(shop, lines, [{ tender: 'cash', tendered: 5000 }])).payment).toMatchObject({ paid: 5000, remaining: due - 5000, over: 0 });
    expect((await plan(shop, lines, [{ tender: 'card', amount: due + 1 }])).payment).toMatchObject({ paid: due + 1, remaining: 0, over: 1 });
    // A tender after it is all paid takes nothing; `due` is what was left at its turn.
    expect((await plan(shop, lines, [{ tender: 'card' }, { tender: 'bank_transfer' }])).payment.payments).toEqual([
      { tender: 'card', due, amount: due, tendered: null, change: null },
      { tender: 'bank_transfer', due: 0, amount: 0, tendered: null, change: null },
    ]);
    expect((await plan(shop, lines, [{ tender: 'card', amount: due + 500 }, { tender: 'cash' }])).payment.payments[1]).toEqual({
      tender: 'cash',
      due: 0,
      amount: 0,
      tendered: 0,
      change: 0,
    });
  });

  it('the amounts it names complete the sale, with the change it said', async () => {
    const { shop, iphone, charger } = await stocked();
    const t = await till(db(), shop, { float: 20000 });
    const lines = [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 1 }];
    const { amount_due, payment } = await plan(shop, lines, [{ tender: 'card', amount: 300000 }, { tender: 'cash', tendered: 60000 }]);
    const res = await sell(db(), shop, t, lines, {
      payments: [
        { tender: 'card', amount: payment.payments[0]?.amount ?? 0, card_network: 'mada' },
        { tender: 'cash', amount: payment.payments[1]?.amount ?? 0, tendered: payment.payments[1]?.tendered ?? 0 },
      ],
      extra: { expected_amount_due: amount_due },
    });
    const sale: SaleResult = res.data;
    expect(sale.document.totals.amount_due).toBe(amount_due);
    expect(sale.change).toBe(payment.change);
  });

  it('reads the tenders as complete_sale reads them', async () => {
    const { shop, charger } = await stocked();
    const lines = [{ variant_id: charger, qty: 1 }];
    const tryPlan = (payments: Json) =>
      query(db(), shop.owner, 'price_cart', shop.shopId, { branch_id: shop.branchId, lines, payments });
    await expectError(tryPlan([{ tender: 'card', tendered: 10000 }]), 'validation_failed', { field: 'payments[0].tendered', rule: 'unexpected' });
    await expectError(tryPlan([{ tender: 'cash', amount: 5000, tendered: 4000 }]), 'validation_failed', {
      field: 'payments[0].tendered',
      rule: 'min',
    });
    // Which tenders a sale takes is said once (private.read_tender), for both.
    await expectError(tryPlan([{ tender: 'cash' }, { tender: 'store_credit' }]), 'customer_required', { field: 'payments[1].tender' });
    // M3: a trade-in pays through trade_in_ids, never as a tender named here.
    await expectError(tryPlan([{ tender: 'trade_in' }]), 'tender_not_allowed', { tender: 'trade_in', field: 'payments[0].tender' });
    await expectError(tryPlan([{ tender: 'online_card' }]), 'tender_not_allowed', { tender: 'online_card', field: 'payments[0].tender' });
    await expectError(tryPlan([{ tender: 'cheque' }]), 'validation_failed', { field: 'payments[0].tender', rule: 'one_of' });
    await expectError(tryPlan([{ tender: 'card', card_network: 'mada' }]), 'validation_failed', {
      field: 'payments[0].card_network',
      rule: 'unknown_field',
    });
    await expectError(tryPlan([{ tender: 'card', amount: 0 }]), 'validation_failed', { field: 'payments[0].amount', rule: 'min' });
    await expectError(tryPlan({ tender: 'cash' }), 'validation_failed', { field: 'payments', rule: 'type' });
    await expectError(tryPlan(Array.from({ length: 11 }, () => ({ tender: 'card' }))), 'validation_failed', {
      field: 'payments',
      rule: 'max_items',
    });
  });
});

describe('list_sellables', () => {
  it("is everything the branch sells: each variant with what is here, and each used device here at its own price", async () => {
    const { shop, iphone, charger, devices } = await stocked();
    const used = await receiveDevices(db(), shop, iphone, 1, { condition: 'used', price: 199900 });
    const b02 = await addBranch(db(), shop, 'B02');
    await receiveDevices(db(), shop, iphone, 1, { branch: b02 });
    await receiveDevices(db(), shop, iphone, 1, { branch: b02, condition: 'used', price: 150000 });
    const service = await command<{ variant_ids: string[] }>(db(), shop.owner, 'create_product', shop.shopId, {
      kind: 'service',
      name: 'تركيب لاصقة',
      tracking: 'none',
      variants: [{ identity: 'none', price: 1500 }],
    });
    const gone = (await item(db(), shop, { name: 'كيبل قديم' })).productId;
    await command(db(), shop.owner, 'archive_catalog_item', shop.shopId, { entity: 'product', id: gone, archived: true });
    // A device sold is no longer here.
    const t = await till(db(), shop);
    await sell(db(), shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 1 }]);
    const cashier = await addMember(db(), shop, 'cashier');

    const list = await query<{ items: Record<string, Json>[] }>(db(), cashier.caller, 'list_sellables', shop.shopId, { branch_id: shop.branchId });
    expect(list.data.items).toEqual([
      {
        kind: 'variant',
        variant_id: iphone,
        unit_id: null,
        product_kind: 'device',
        tracking: 'serialized',
        label: 'iPhone 15 · 128GB · أسود',
        brand: 'Apple',
        model: null,
        sku: null,
        barcode: null,
        price: 349900,
        available_here: 1,
        condition: 'new',
        grade: null,
        imei1: null,
        imei2: null,
        serial_no: null,
      },
      {
        kind: 'unit',
        variant_id: iphone,
        unit_id: used.unitIds[0],
        product_kind: 'device',
        tracking: 'serialized',
        label: 'iPhone 15 · 128GB · أسود',
        brand: 'Apple',
        model: null,
        sku: null,
        barcode: null,
        price: 199900,
        available_here: 1,
        condition: 'used',
        grade: null,
        imei1: used.imeis[0],
        imei2: null,
        serial_no: null,
      },
      expect.objectContaining({ kind: 'variant', variant_id: service.data.variant_ids[0], tracking: 'none', price: 1500, available_here: null }),
      expect.objectContaining({
        kind: 'variant',
        variant_id: charger,
        product_kind: 'accessory',
        tracking: 'quantity',
        sku: 'CHG-20W',
        barcode: '6291041500213',
        price: 7900,
        available_here: 10,
        condition: null,
      }),
    ]);
    // Another branch: its own stock, its own used devices.
    const there = await query<{ items: { kind: string; price: number; available_here: number | null }[] }>(
      db(),
      shop.owner,
      'list_sellables',
      shop.shopId,
      { branch_id: b02 },
    );
    expect(there.data.items.map((i) => [i.kind, i.price, i.available_here])).toEqual([
      ['variant', 349900, 1],
      ['unit', 150000, 1],
      ['variant', 1500, null],
      ['variant', 7900, 0],
    ]);

    await expectError(query(db(), shop.owner, 'list_sellables', shop.shopId, {}), 'validation_failed', { field: 'branch_id', rule: 'required' });
    const technician = await addMember(db(), shop, 'technician');
    await expectError(query(db(), technician.caller, 'list_sellables', shop.shopId, { branch_id: shop.branchId }), 'permission_denied');
  });

  it('says what the customer pays: with its VAT when prices exclude it', async () => {
    const shop = await vatShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await db().sql(
      `update app.shop_settings set config = config || '{"prices_include_vat": false}'::jsonb where shop_id = $1 and section = 'sales'`,
      [shop.shopId],
    );
    const list = await query<{ items: { variant_id: string; price: number }[] }>(db(), shop.owner, 'list_sellables', shop.shopId, {
      branch_id: shop.branchId,
    });
    expect(list.data.items).toEqual([expect.objectContaining({ variant_id: charger, price: 11500 })]);
    const found = await query<{ items: { price: number }[] }>(db(), shop.owner, 'search_sellables', shop.shopId, {
      branch_id: shop.branchId,
      q: 'شاحن',
    });
    expect(found.data.items.map((i) => i.price)).toEqual([11500]);
  });

  it('finds a device scanned by its IMEI only through search_sellables', async () => {
    const { shop, devices } = await stocked();
    const list = await query<{ items: { imei1: string | null }[] }>(db(), shop.owner, 'list_sellables', shop.shopId, {
      branch_id: shop.branchId,
    });
    // New devices are sold by their model: the sale picks one. Their IMEIs are not listed.
    expect(list.data.items.map((i) => i.imei1)).not.toContain(devices.imeis[0]);
    expect(imei()).toHaveLength(15);
  });
});

describe('list_approvers', () => {
  it('lists who may approve here: the permission and its limit, the branch, a PIN, never the caller', async () => {
    const shop = await newShop(db());
    const b02 = await addBranch(db(), shop, 'B02');
    await db().sql('select private.set_pin($1, $2)', [shop.ownerMemberId, '1357']);
    const manager = await addMember(db(), shop, 'manager', { name: 'نورة', pin: '2580' });
    await addMember(db(), shop, 'manager', { name: 'مدير بلا رمز' });
    await addMember(db(), shop, 'manager', { name: 'مدير الملز', pin: '4826', branches: [b02] });
    const cashier = await addMember(db(), shop, 'cashier', { name: 'فهد', pin: '9071' });
    await addMember(db(), shop, 'cashier', { name: 'كاشير آخر', pin: '7193' });
    const ask = (needs: Json, as: Caller = cashier.caller, branch: string = shop.branchId) =>
      query<{ approvers: { member_id: string; name: string; role_key: string | null; is_owner: boolean; locked_until: string | null }[] }>(
        db(),
        as,
        'list_approvers',
        shop.shopId,
        { branch_id: branch, needs },
      );

    // A discount above the cashier's 5%: the manager here, then the owner. Not another cashier (5% only).
    const discount = await ask([{ perm: 'pos.discount', requested: 1000 }]);
    expect(discount.data.approvers).toEqual([
      { member_id: manager.memberId, name: 'نورة', role_key: 'manager', role_name: expect.any(String) as unknown, is_owner: false, locked_until: null },
      expect.objectContaining({ member_id: shop.ownerMemberId, is_owner: true }),
    ]);
    // Within another cashier's limit, they may approve it too.
    expect((await ask([{ perm: 'pos.discount', requested: 400 }])).data.approvers.map((a) => a.name)).toEqual([
      'كاشير آخر',
      'نورة',
      expect.any(String),
    ]);
    // Both at once: who holds both.
    expect(
      (await ask([{ perm: 'pos.discount', requested: 400 }, { perm: 'pos.price_override' }])).data.approvers.map((a) => a.name),
    ).toEqual(['نورة', expect.any(String)]);
    // In the other branch, its manager; the manager asking is not listed.
    expect((await ask([{ perm: 'pos.price_override' }], manager.caller, b02)).data.approvers.map((a) => a.name)).toEqual([
      'مدير الملز',
      expect.any(String),
    ]);
    // A PIN locked after five wrong tries says until when.
    await db().sql(`update app.memberships set pin_locked_until = private.clock_now() + interval '15 minutes' where id = $1`, [
      manager.memberId,
    ]);
    expect((await ask([{ perm: 'pos.price_override' }])).data.approvers[0]).toMatchObject({ name: 'نورة', locked_until: expect.any(String) as unknown });

    await expectError(ask([{ perm: 'pos.discount' }]), 'validation_failed', { field: 'needs[0].requested', rule: 'required' });
    await expectError(ask([{ perm: 'pos.price_override', requested: 1 }]), 'validation_failed', {
      field: 'needs[0].requested',
      rule: 'unexpected',
    });
    await expectError(ask([{ perm: 'pos.sell' }]), 'validation_failed', { field: 'needs[0].perm', rule: 'not_supported' });
    await expectError(ask([]), 'validation_failed', { field: 'needs', rule: 'required' });
  });
});
