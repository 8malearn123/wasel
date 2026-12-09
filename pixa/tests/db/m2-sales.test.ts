// M2: the sale (contracts 3.2, 1.7, 1.10, 1.12). One transaction issues the
// invoice, records the payments, takes the stock out and keeps the day's
// numbers; the invariants (1, 2, 4, 5, 6, 8, 9) are checked after every
// test by private.invariant_violations(). The parallel cases are in
// concurrency.test.ts.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addBranch, addMember, command, expectError, newShop, plus, query, setClock, uuid, type Shop } from './fixtures.ts';
import { setupTestDb, type Caller } from './harness.ts';
import { average, item, level, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import {
  ADDRESS,
  amountDue,
  openShift,
  register,
  sell,
  shiftCash,
  till,
  unitStatus,
  vatShop,
  type SaleResult,
  type Till,
  type Totals,
} from './sales-fixtures.ts';

const db = setupTestDb();

/** A shop with a charger (10 at 15.00) and a phone (2 new devices at 3,000.00). */
async function stocked(shop?: Shop) {
  const s = shop ?? (await newShop(db()));
  const iphone = (await phone(db(), s)).variantIds[0] ?? '';
  const charger = (await item(db(), s, { price: 10000 })).variantIds[0] ?? '';
  const devices = await receiveDevices(db(), s, iphone, 2);
  await receive(db(), s, [{ variant_id: charger, qty: 10, unit_cost: 1500 }]);
  return { shop: s, iphone, charger, devices };
}

const count = async (sql: string, params: unknown[]) => (await db().sql<{ n: number }>(sql, params))[0]?.n;

describe('complete_sale', () => {
  it('a split payment pays to the halala; stock, shift and the day move together', async () => {
    const shop = await newShop(db());
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    const charger = (await item(db(), shop)).variantIds[0] ?? '';
    const devices = await receiveDevices(db(), shop, iphone, 2);
    await receive(db(), shop, [{ variant_id: charger, qty: 10, unit_cost: 1500 }]);
    const t = await till(db(), shop, { float: 50000 });

    const res = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 2 }], {
      payments: [
        { tender: 'cash', amount: 65700, tendered: 70000 },
        { tender: 'card', amount: 300000, card_network: 'mada' },
      ],
    });
    const sale: SaleResult = res.data;
    expect(sale.document).toMatchObject({
      type_code: 388,
      subtype: 'simplified',
      document_no: 'B01-000001',
      icv: 1,
      zatca_status: 'not_applicable',
      printable: true,
      totals: { gross: 365700, net_total: 365700, vat_total: 0, amount_due: 365700 },
    });
    expect(sale.change).toBe(4300);
    expect(sale.receipt_queued).toBe(false);
    expect(sale.lines.map((l) => [l.qty, l.unit_price, l.total, l.tax_category])).toEqual([
      [1, 349900, 349900, 'O'],
      [2, 7900, 15800, 'O'],
    ]);
    // One device of the model went, the other stays.
    const sold = sale.lines[0]?.unit_id ?? '';
    expect(devices.unitIds).toContain(sold);
    expect(await Promise.all(devices.unitIds.map((id) => unitStatus(db(), id)))).toEqual(
      devices.unitIds.map((id) => (id === sold ? 'sold' : 'in_stock')),
    );
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 8 });
    expect(await average(db(), iphone)).toEqual({ avg_cost: 300000, qty_basis: 1 });
    expect(await shiftCash(db(), t.shiftId)).toBe(50000 + 65700);

    const doc = await query<{
      payments: { tender: string; amount: number; tendered: number | null; change: number | null }[];
      lines: { cost_at_sale: number | null }[];
      sale: { channel: string; register_name: string; cashier: string };
      seller: { name: string; branch: { code: string } };
    }>(db(), shop.owner, 'get_document', shop.shopId, { document_id: sale.document.id });
    expect(doc.data.payments).toEqual([
      expect.objectContaining({ tender: 'cash', amount: 65700, tendered: 70000, change: 4300 }),
      expect.objectContaining({ tender: 'card', amount: 300000, tendered: null, change: null }),
    ]);
    expect(doc.data.lines.map((l) => l.cost_at_sale)).toEqual([300000, 3000]);
    expect(doc.data.sale).toMatchObject({ channel: 'pos', cashier: 'صاحب المحل' });
    expect(doc.data.seller).toMatchObject({ name: 'محل الاختبار', branch: { code: 'B01' } });

    const today = await query<{ sales: { count: number; amount: number }; by_tender: { tender: string; amount: number }[] }>(
      db(),
      shop.owner,
      'get_today',
      shop.shopId,
      { branch_id: shop.branchId },
    );
    expect(today.data.sales).toMatchObject({ count: 1, amount: 365700 });
    expect(today.data.by_tender).toEqual([
      { tender: 'cash', amount: 65700 },
      { tender: 'card', amount: 300000 },
    ]);
  });

  it('the payments equal the amount due, to the halala', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const lines = [{ variant_id: charger, qty: 1 }];
    const pay = (payments: Json[]) => sell(db(), shop, t, lines, { payments });
    await expectError(pay([{ tender: 'cash', amount: 9999 }]), 'payments_mismatch', { remaining: 1 });
    await expectError(pay([{ tender: 'cash', amount: 10001 }]), 'payments_mismatch', { remaining: -1 });
    await expectError(pay([{ tender: 'card', amount: 4000, card_network: 'visa' }, { tender: 'cash', amount: 5999 }]), 'payments_mismatch', {
      remaining: 1,
    });
    await expectError(pay([]), 'payments_mismatch', { remaining: 10000 });
    // What the customer hands over is not what is paid.
    await expectError(pay([{ tender: 'cash', amount: 10000, tendered: 9000 }]), 'validation_failed', {
      field: 'payments[0].tendered',
      rule: 'min',
    });
    await expectError(pay([{ tender: 'card', amount: 10000 }]), 'validation_failed', {
      field: 'payments[0].card_network',
      rule: 'required',
    });
    await expectError(pay([{ tender: 'card', amount: 10000, card_network: 'mada', tendered: 10000 }]), 'validation_failed', {
      field: 'payments[0].tendered',
      rule: 'unexpected',
    });
    await expectError(pay([{ tender: 'bank_transfer', amount: 10000 }]), 'validation_failed', {
      field: 'payments[0].reference',
      rule: 'required',
    });
    await expectError(pay([{ tender: 'online_card', amount: 10000 }]), 'tender_not_allowed', { tender: 'online_card' });
    await expectError(pay([{ tender: 'store_credit', amount: 10000 }]), 'customer_required');
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 10 });

    // Three tenders, exact.
    const res = await pay([
      { tender: 'cash', amount: 3333, tendered: 5000 },
      { tender: 'card', amount: 3333, card_network: 'visa' },
      { tender: 'bank_transfer', amount: 3334, reference: 'TRX-1' },
    ]);
    expect(res.data.change).toBe(1667);
    const rows = await db().sql<{ tender: string; amount: number; shift_id: string }>(
      'select tender, amount::int, shift_id from app.payments where document_id = $1 order by seq',
      [res.data.document.id],
    );
    expect(rows).toEqual([
      { tender: 'cash', amount: 3333, shift_id: t.shiftId },
      { tender: 'card', amount: 3333, shift_id: t.shiftId },
      { tender: 'bank_transfer', amount: 3334, shift_id: t.shiftId },
    ]);
    const [doc] = await db().sql<{ payment_means: string[] }>('select payment_means from app.tax_documents where id = $1', [
      res.data.document.id,
    ]);
    expect(doc?.payment_means).toEqual(['10', '42', '48']);
  });

  it('a double tap: the same key replays the sale; another key cannot sell the device again', async () => {
    const { shop, devices } = await stocked();
    const t = await till(db(), shop);
    const key = uuid();
    const lines = [{ unit_id: devices.unitIds[0] ?? '' }].map((l) => ({ ...l, qty: 1 }));
    const payments = [{ tender: 'cash', amount: 349900 }];
    const first = await sell(db(), shop, t, lines, { key, payments });
    const again = await sell(db(), shop, t, lines, { key, payments });
    expect(again.data).toEqual(first.data);
    expect(again.meta.replayed).toBe(true);
    expect(await count('select count(*)::int as n from app.sales where shop_id = $1', [shop.shopId])).toBe(1);
    await expectError(sell(db(), shop, t, lines, { payments }), 'unit_not_available', {
      status: 'sold',
      unit_id: devices.unitIds[0],
    });
    // The same key with another cart is a conflict, not a second sale.
    await expectError(sell(db(), shop, t, [{ unit_id: devices.unitIds[1] ?? '', qty: 1 }], { key, payments }), 'idempotency_conflict');
    expect(await unitStatus(db(), devices.unitIds[1] ?? '')).toBe('in_stock');
  });

  it('a failed sale leaves nothing behind: no stock out, no number, no payment, no day', async () => {
    const { shop, charger, devices } = await stocked();
    const t = await till(db(), shop, { float: 1000 });
    await db().exec(`
      create or replace function private.test_fail_payment() returns trigger
      language plpgsql set search_path = '' as $$
      begin
        raise exception using errcode = 'P0001', message = 'state_conflict', detail = '{"test": true}';
      end $$;
      create trigger test_fail_payment before insert on app.payments for each row
        when (new.shop_id = '${shop.shopId}'::uuid) execute function private.test_fail_payment();`);
    try {
      await expectError(
        sell(db(), shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 1 }, { variant_id: charger, qty: 3 }]),
        'state_conflict',
        { test: true },
      );
    } finally {
      await db().exec(`drop trigger test_fail_payment on app.payments; drop function private.test_fail_payment();`);
    }
    expect(await unitStatus(db(), devices.unitIds[0] ?? '')).toBe('in_stock');
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 10 });
    expect(await count('select count(*)::int as n from app.tax_documents where shop_id = $1', [shop.shopId])).toBe(0);
    expect(await count('select count(*)::int as n from app.daily_stats where shop_id = $1', [shop.shopId])).toBe(0);
    expect(await shiftCash(db(), t.shiftId)).toBe(1000);
    // The number it took is given back.
    const res = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]);
    expect(res.data.document.document_no).toBe('B01-000001');
  });

  it("every sale needs the drawer's open shift, whatever the tender", async () => {
    const { shop, charger } = await stocked();
    const registerId = await register(db(), shop);
    const bare: Till = { registerId, shiftId: '', branch: shop.branchId };
    const refused = { register_id: registerId };
    await expectError(sell(db(), shop, bare, [{ variant_id: charger, qty: 1 }]), 'shift_required', refused);
    // Card and transfer too: the count at the shift's close covers them.
    await expectError(
      sell(db(), shop, bare, [{ variant_id: charger, qty: 1 }], { payments: [{ tender: 'card', amount: 10000, card_network: 'mada' }] }),
      'shift_required',
      refused,
    );
    await expectError(
      sell(db(), shop, bare, [{ variant_id: charger, qty: 1 }], {
        payments: [{ tender: 'bank_transfer', amount: 10000, reference: 'TRX-1' }],
      }),
      'shift_required',
      refused,
    );
    expect(await count('select count(*)::int as n from app.sales where shop_id = $1', [shop.shopId])).toBe(0);
    // Once a shift is open, the drawer's sales are its, card or cash.
    const opened = await openShift(db(), shop, registerId);
    const later = await sell(db(), shop, bare, [{ variant_id: charger, qty: 1 }], {
      payments: [{ tender: 'card', amount: 10000, card_network: 'mada' }],
    });
    const [withShift] = await db().sql<{ shift_id: string | null }>('select shift_id from app.sales where id = $1', [
      later.data.sale_id,
    ]);
    expect(withShift?.shift_id).toBe(opened.shift_id);
    // A shift of another drawer is not this drawer's.
    const other = await till(db(), shop);
    await expectError(sell(db(), shop, bare, [{ variant_id: charger, qty: 1 }], { extra: { shift_id: other.shiftId } }), 'not_found', {
      entity: 'shift',
    });
  });

  it('a counted shift sells nothing until it is closed, and a closed one nothing', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    await command(db(), shop.owner, 'submit_shift_count', shop.shopId, {
      branch_id: shop.branchId,
      shift_id: t.shiftId,
      counts: [{ tender: 'cash', counted: 0 }],
    });
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]), 'shift_counted', { shift_id: t.shiftId });
    await command(db(), shop.owner, 'close_shift', shop.shopId, { branch_id: shop.branchId, shift_id: t.shiftId, float_kept: 0 });
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { shift_id: t.shiftId } }), 'shift_closed', {
      shift_id: t.shiftId,
    });
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]), 'shift_required');
  });

  it("the drawer and the devices are the branch's", async () => {
    const { shop, charger, iphone } = await stocked();
    const t = await till(db(), shop);
    const b02 = await addBranch(db(), shop, 'B02');
    const there = await receiveDevices(db(), shop, iphone, 1, { branch: b02 });
    await expectError(sell(db(), shop, { ...t, branch: b02 }, [{ variant_id: charger, qty: 1 }]), 'not_found', { entity: 'register' });
    await expectError(sell(db(), shop, t, [{ unit_id: there.unitIds[0] ?? '', qty: 1 }]), 'unit_wrong_branch', {
      branch: 'B02',
      line_no: 1,
    });
    // An inactive drawer sells nothing.
    const quiet = await register(db(), shop);
    await command(db(), shop.owner, 'save_register', shop.shopId, { register_id: quiet, name: 'مغلق', active: false });
    await expectError(sell(db(), shop, { ...t, registerId: quiet }, [{ variant_id: charger, qty: 1 }]), 'state_conflict', {
      entity: 'register',
      state: 'inactive',
    });
  });

  it('stock: what is not here is not sold, line by line', async () => {
    const { shop, charger, iphone, devices } = await stocked();
    const t = await till(db(), shop);
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 11 }]), 'insufficient_stock', {
      available: 10,
      variant_id: charger,
      line_no: 1,
    });
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 6 }, { variant_id: charger, qty: 5 }]),
      'insufficient_stock',
      { available: 4, line_no: 2 },
    );
    // Two devices: the named one and one picked; a third line finds none.
    await expectError(
      sell(db(), shop, t, [
        { unit_id: devices.unitIds[0] ?? '', qty: 1 },
        { variant_id: iphone, qty: 1 },
        { variant_id: iphone, qty: 1 },
      ]),
      'insufficient_stock',
      { available: 0, variant_id: iphone, line_no: 3 },
    );
    await expectError(sell(db(), shop, t, [{ variant_id: iphone, qty: 2 }]), 'validation_failed', { field: 'lines[0].qty', rule: 'max' });
    await expectError(sell(db(), shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 2 }]), 'validation_failed', {
      field: 'lines[0].qty',
      rule: 'max',
    });
    await expectError(
      sell(db(), shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 1 }, { unit_id: devices.unitIds[0] ?? '', qty: 1 }]),
      'validation_failed',
      { field: 'lines[1].unit_id', rule: 'duplicate' },
    );
    await expectError(sell(db(), shop, t, []), 'cart_empty');
    await expectError(sell(db(), shop, t, [{ variant_id: uuid(), qty: 1 }]), 'not_found', { entity: 'variant' });
    // Both devices, named and picked, in one sale.
    const res = await sell(db(), shop, t, [{ unit_id: devices.unitIds[1] ?? '', qty: 1 }, { variant_id: iphone, qty: 1 }]);
    expect(res.data.lines.map((l) => l.unit_id)).toEqual([devices.unitIds[1], devices.unitIds[0]]);
    expect(await average(db(), iphone)).toEqual({ avg_cost: 300000, qty_basis: 0 });
  });

  it('a new device sold by its model is the oldest one here', async () => {
    const shop = await newShop(db());
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    // One device received each hour; their ids say nothing of their age.
    const now = new Date().toISOString();
    const received: string[] = [];
    for (const hour of [1, 2, 3]) {
      await setClock(db(), { frozenAt: plus(now, hour * 3_600_000) });
      received.push((await receiveDevices(db(), shop, iphone, 1)).unitIds[0] ?? '');
    }
    await setClock(db(), { frozenAt: plus(now, 4 * 3_600_000) });
    const t = await till(db(), shop);
    const res = await sell(db(), shop, t, [
      { variant_id: iphone, qty: 1 },
      { variant_id: iphone, qty: 1 },
      { variant_id: iphone, qty: 1 },
    ]);
    expect(res.data.lines.map((l) => l.unit_id)).toEqual(received);
  });

  it('a used device sells at its own price and cost, outside the average', async () => {
    const { shop, iphone } = await stocked();
    const used = await receiveDevices(db(), shop, iphone, 1, { condition: 'used', cost: 150000, price: 199900 });
    const t = await till(db(), shop);
    const res = await sell(db(), shop, t, [{ unit_id: used.unitIds[0] ?? '', qty: 1 }]);
    expect(res.data.lines[0]).toMatchObject({ unit_price: 199900, total: 199900 });
    const [cost] = await db().sql<{ unit_cost: number }>(
      'select c.unit_cost::int from app.line_costs c join app.tax_document_lines l on l.id = c.line_id where l.document_id = $1',
      [res.data.document.id],
    );
    expect(cost?.unit_cost).toBe(150000);
    expect(await average(db(), iphone)).toEqual({ avg_cost: 300000, qty_basis: 2 });
  });

  it("discounts: within the cashier's limit, above it with a manager's PIN, never above the line", async () => {
    const { shop, charger } = await stocked();
    const manager = await addMember(db(), shop, 'manager', { pin: '2468' });
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop, { as: cashier.caller });
    const as = cashier.caller;
    const line = (discount: Json) => [{ variant_id: charger, qty: 1, discount }];
    const approval = { approver_member_id: manager.memberId, pin: '2468' };

    const within = await sell(db(), shop, t, line({ kind: 'percent', value: 500, reason: 'عميل دائم' }), { as });
    expect(within.data.document.totals).toMatchObject({ gross: 10000, discount_total: 500, amount_due: 9500 });
    const [kept] = await db().sql<{ discount_reason: string }>('select discount_reason from app.tax_document_lines where document_id = $1', [
      within.data.document.id,
    ]);
    expect(kept?.discount_reason).toBe('عميل دائم');

    await expectError(sell(db(), shop, t, line({ kind: 'percent', value: 600 }), { as }), 'approval_required', {
      perm: 'pos.discount',
      limit: 500,
      requested: 600,
    });
    // An amount counts by its share of the line, rounded up.
    await expectError(sell(db(), shop, t, line({ kind: 'amount', value: 501 }), { as }), 'approval_required', { requested: 501 });
    // Both discounts on one line compound: 5% and 5% is 9.75%.
    await expectError(
      sell(db(), shop, t, line({ kind: 'percent', value: 500 }), { as, extra: { doc_discount: { kind: 'percent', value: 500 } } }),
      'approval_required',
      { requested: 975 },
    );
    const key = uuid();
    const approved = await sell(db(), shop, t, line({ kind: 'percent', value: 600 }), { as, key, extra: { approval } });
    expect(approved.data.document.totals.amount_due).toBe(9400);
    const rows = await db().sql<{ perm_key: string; requested_value: number; limit_value: number }>(
      'select perm_key, requested_value::int, limit_value::int from app.approvals where idempotency_key = $1',
      [key],
    );
    expect(rows).toEqual([{ perm_key: 'pos.discount', requested_value: 600, limit_value: 500 }]);

    // The document's amount counts by its share of the lines, as a line's does.
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { as, extra: { doc_discount: { kind: 'amount', value: 501 } } }),
      'approval_required',
      { perm: 'pos.discount', limit: 500, requested: 501 },
    );
    const byAmount = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { as, extra: { doc_discount: { kind: 'amount', value: 500 } } });
    expect(byAmount.data.document.totals.amount_due).toBe(9500);

    await expectError(sell(db(), shop, t, line({ kind: 'amount', value: 10001 }), { payments: [] }), 'discount_invalid', { line: 1 });
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { payments: [], extra: { doc_discount: { kind: 'amount', value: 10001 } } }),
      'discount_invalid',
    );
    // However large: refused as a discount, never an internal error.
    const huge = { kind: 'amount', value: 10 ** 15 };
    await expectError(sell(db(), shop, t, line(huge), { payments: [] }), 'discount_invalid', { line: 1 });
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { payments: [], extra: { doc_discount: huge } }),
      'discount_invalid',
      { field: 'doc_discount' },
    );
    await expectError(
      query(db(), shop.owner, 'price_cart', shop.shopId, { branch_id: shop.branchId, lines: [{ variant_id: charger, qty: 1 }], doc_discount: huge }),
      'discount_invalid',
      { field: 'doc_discount' },
    );
    // The owner has no limit; a whole line may be given away.
    const free = await sell(db(), shop, t, line({ kind: 'percent', value: 10000, reason: 'هدية' }));
    expect(free.data.document.totals.amount_due).toBe(0);
  });

  it('a changed price needs pos.price_override: the cashier asks for it', async () => {
    const { shop, charger } = await stocked();
    const manager = await addMember(db(), shop, 'manager', { pin: '2468' });
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop, { as: cashier.caller });
    const as = cashier.caller;
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1, price_override: 9000 }], { as }), 'approval_required', {
      perm: 'pos.price_override',
    });
    // The shelf price again is no change.
    await sell(db(), shop, t, [{ variant_id: charger, qty: 1, price_override: 10000 }], { as });
    const res = await sell(db(), shop, t, [{ variant_id: charger, qty: 2, price_override: 9000 }], {
      as,
      extra: { approval: { approver_member_id: manager.memberId, pin: '2468' } },
    });
    expect(res.data.lines[0]).toMatchObject({ unit_price: 9000, total: 18000 });
    await sell(db(), shop, t, [{ variant_id: charger, qty: 1, price_override: 12000 }]);
    // 100,000.00 at most, for the owner too.
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1, price_override: 10000001 }], { payments: [] }), 'amount_out_of_range', {
      max: 10000000,
    });
  });

  it('the screen states what it charges: price_changed when it differs', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { expected_amount_due: 9000 } }), 'price_changed', {
      expected: 9000,
      actual: 10000,
    });
    await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { extra: { expected_amount_due: 10000 } });
  });

  it('what arrives with M3 and M10 is refused as the contract refuses what is missing', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const lines = [{ variant_id: charger, qty: 1 }];
    await expectError(sell(db(), shop, t, lines, { extra: { customer_id: uuid() } }), 'not_found', { entity: 'customer' });
    await expectError(sell(db(), shop, t, lines, { extra: { coupon_code: 'EID10' } }), 'coupon_invalid', {
      code: 'EID10',
      reason: 'not_found',
    });
    await expectError(sell(db(), shop, t, lines, { extra: { redeem_points: 100 } }), 'customer_required', { field: 'redeem_points' });
    await expectError(sell(db(), shop, t, lines, { extra: { trade_in_ids: [uuid()] } }), 'customer_required', { field: 'trade_in_ids' });
  });

  it("a standard invoice needs the buyer's details, and by default a customer (M3)", async () => {
    const { shop, charger } = await stocked(await vatShop(db()));
    const t = await till(db(), shop);
    const lines = [{ variant_id: charger, qty: 1 }];
    const buyer = { name: 'شركة الأفق', vat_number: '300000000000003', address: ADDRESS };
    await expectError(sell(db(), shop, t, lines, { extra: { invoice: { subtype: 'standard', buyer } } }), 'customer_required', {
      field: 'invoice.subtype',
    });
    await command(db(), shop.owner, 'update_settings', shop.shopId, {
      section: 'sales',
      version: 1,
      values: { require_customer_for_standard: false },
    });
    await expectError(sell(db(), shop, t, lines, { extra: { invoice: { subtype: 'standard' } } }), 'buyer_details_required', {
      field: 'invoice.buyer',
    });
    await expectError(
      sell(db(), shop, t, lines, { extra: { invoice: { subtype: 'standard', buyer: { name: 'شركة الأفق', vat_number: '300000000000003' } } } }),
      'buyer_details_required',
      { field: 'invoice.buyer.address' },
    );
    await expectError(sell(db(), shop, t, lines, { extra: { invoice: { subtype: 'simplified', buyer } } }), 'validation_failed', {
      field: 'invoice.buyer',
      rule: 'unexpected',
    });
    const res = await sell(db(), shop, t, lines, { extra: { invoice: { subtype: 'standard', buyer } } });
    expect(res.data.document).toMatchObject({ subtype: 'standard', zatca_status: 'simulated', printable: true });
    const doc = await query<{ buyer: { name: string; vat_number: string } }>(db(), shop.owner, 'get_document', shop.shopId, {
      document_id: res.data.document.id,
    });
    expect(doc.data.buyer).toMatchObject({ name: 'شركة الأفق', vat_number: '300000000000003' });
  });
});

describe('a VAT-registered shop (1.10)', () => {
  it('issues tax invoices: VAT inside the price, numbered, hashed, chained, with a QR', async () => {
    const { shop, iphone, charger } = await stocked(await vatShop(db()));
    const t = await till(db(), shop);
    const first = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }]);
    expect(first.data.lines[0]).toMatchObject({ amount: 349900, net: 304261, vat: 45639, total: 349900, tax_category: 'S', vat_rate_bp: 1500 });
    expect(first.data.document).toMatchObject({ document_no: 'B01-000001', icv: 1, zatca_status: 'simulated', printable: true });
    const second = await sell(db(), shop, t, [{ variant_id: charger, qty: 3 }]);
    expect(second.data.document).toMatchObject({ document_no: 'B01-000002', icv: 2, totals: { amount_due: 30000 } });
    const chain = await db().sql<{ icv: number; first: boolean; linked: boolean }>(
      `select z.icv::int,
              z.pih = private.initial_pih() as first,
              z.pih is not distinct from (select p.invoice_hash from app.zatca_documents p
                                           where p.issuing_unit_id = z.issuing_unit_id and p.icv = z.icv - 1) as linked
         from app.zatca_documents z where z.shop_id = $1 order by z.icv`,
      [shop.shopId],
    );
    expect(chain).toEqual([
      { icv: 1, first: true, linked: false },
      { icv: 2, first: false, linked: true },
    ]);
    const doc = await query<{ zatca: { status: string; qr_tlv: string; attempts: number } }>(db(), shop.owner, 'get_document', shop.shopId, {
      document_id: first.data.document.id,
    });
    expect(doc.data.zatca).toMatchObject({ status: 'simulated', attempts: 1 });
    // Search gives the same status, the code for the app to name.
    const found = await query<{ results: { title: string; status: string | null }[] }>(db(), shop.owner, 'search_global', shop.shopId, {
      q: 'B01-000001',
      types: ['document'],
    });
    expect(found.data.results.map((r) => [r.title, r.status])).toEqual([['B01-000001', 'simulated']]);
    // Tags 1 to 5 of phase 1, and the hash as tag 6.
    const tags: number[] = [];
    const qr = Buffer.from(doc.data.zatca.qr_tlv, 'base64');
    for (let i = 0; i < qr.length; i += 2 + (qr[i + 1] ?? 0)) tags.push(qr[i] ?? 0);
    expect(tags).toEqual([1, 2, 3, 4, 5, 6]);
    // An issued document never changes (invariant 4).
    await expect(db().sql(`update app.tax_documents set amount_due = 1 where id = $1`, [first.data.document.id])).rejects.toThrow();
    await expect(db().sql(`delete from app.payments where document_id = $1`, [first.data.document.id])).rejects.toThrow();
  });

  it("a sale's rows only grow: none changes or goes, and a device's sale link and a ZATCA attempt keep who they are", async () => {
    const { shop, iphone, charger } = await stocked(await vatShop(db()));
    const t = await till(db(), shop, { float: 5000 });
    const res = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 1 }]);
    await command(db(), shop.owner, 'submit_shift_count', shop.shopId, {
      branch_id: shop.branchId,
      shift_id: t.shiftId,
      counts: [{ tender: 'cash', counted: 5000 + res.data.document.totals.amount_due }],
    });
    const doc = res.data.document.id;
    const sale = res.data.sale_id;
    const lines = 'select id from app.tax_document_lines where document_id = $1';
    const changes: [string, string][] = [
      [`update app.tax_documents set buyer_snapshot = '{}' where id = $1`, doc],
      ['delete from app.tax_documents where id = $1', doc],
      [`update app.tax_document_lines set description = 'شاحن' where document_id = $1`, doc],
      ['delete from app.tax_document_lines where document_id = $1', doc],
      [`update app.line_costs set unit_cost = 0, cost = 0 where line_id in (${lines})`, doc],
      [`delete from app.line_costs where line_id in (${lines})`, doc],
      [`update app.sales set completed_at = completed_at - interval '1 day' where id = $1`, sale],
      ['delete from app.sales where id = $1', sale],
      ['update app.payments set amount = amount + 1 where document_id = $1', doc],
      ['update app.cash_movements set amount = amount + 1 where shift_id = $1', t.shiftId],
      ['delete from app.cash_movements where shift_id = $1', t.shiftId],
      [`update app.shift_counts set counted = '{"cash": 0}' where shift_id = $1`, t.shiftId],
      ['delete from app.shift_counts where shift_id = $1', t.shiftId],
      // Only a return may touch the link, once (M3).
      ['update app.unit_sales set sale_id = gen_random_uuid() where sale_id = $1', sale],
      ['delete from app.unit_sales where sale_id = $1', sale],
      // The attempt's state moves; its identity and hashes do not.
      ['update app.zatca_documents set uuid = gen_random_uuid() where document_id = $1', doc],
      [`update app.zatca_documents set pih = 'x' where document_id = $1`, doc],
      [`update app.zatca_documents set invoice_hash = 'x' where document_id = $1`, doc],
      ['delete from app.zatca_documents where document_id = $1', doc],
    ];
    for (const [sql, id] of changes) {
      await expect(db().sql(sql, [id]), sql).rejects.toMatchObject({ message: 'document_immutable' });
    }
  });

  it('a payment added after the invoice is refused at commit (invariant 6)', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const res = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], {
      payments: [{ tender: 'card', amount: 10000, card_network: 'mada' }],
    });
    const doc = res.data.document.id;
    await expect(
      db().sql(
        `insert into app.payments (shop_id, branch_id, document_id, shift_id, direction, tender, amount, card_network, member_id)
         select shop_id, branch_id, document_id, shift_id, 'in', 'card', 1, 'mada', member_id from app.payments where document_id = $1`,
        [doc],
      ),
    ).rejects.toMatchObject({ message: 'payments_mismatch' });
    expect(await count('select count(*)::int as n from app.payments where document_id = $1', [doc])).toBe(1);
  });

  it('a unit that signs queues the document for ZATCA; one that does not is not ready', async () => {
    const { shop, charger } = await stocked(await vatShop(db()));
    const t = await till(db(), shop);
    await db().sql(`update app.issuing_units set egs_status = 'active' where shop_id = $1 and code = 'B01'`, [shop.shopId]);
    const res = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]);
    expect(res.data.document).toMatchObject({ zatca_status: 'queued', printable: false });
    expect(
      await count(`select count(*)::int as n from app.outbox where shop_id = $1 and kind = 'zatca_sign' and payload ->> 'document_id' = $2`, [
        shop.shopId,
        res.data.document.id,
      ]),
    ).toBe(1);
    await db().sql(`update app.issuing_units set egs_status = 'not_onboarded' where shop_id = $1 and code = 'B01'`, [shop.shopId]);
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]), 'issuing_unit_not_ready', {
      branch: 'B01',
      egs_status: 'not_onboarded',
    });
  });

  it('a shop whose profile lacks what the invoice prints issues none', async () => {
    const shop = await newShop(db(), { vat_registered: true, vat_number: '310123456700003' });
    await db().sql(`update app.issuing_units set egs_status = 'simulated' where shop_id = $1`, [shop.shopId]);
    const { charger } = await stocked(shop);
    const t = await till(db(), shop);
    await expectError(sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]), 'shop_profile_incomplete', {
      missing: ['legal_name', 'cr_number', 'address'],
    });
  });

  it('a shop not registered for VAT numbers its documents without ZATCA', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const res = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]);
    expect(res.data.document).toMatchObject({ zatca_status: 'not_applicable', printable: true, totals: { vat_total: 0 } });
    expect(await count('select count(*)::int as n from app.zatca_documents where shop_id = $1', [shop.shopId])).toBe(0);
  });
});

describe('parked carts (3.2)', () => {
  it('park, list, complete from the cart, discard: no stock held', async () => {
    const { shop, charger } = await stocked();
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop, { as: cashier.caller });
    const park = (label: string) =>
      command<{ parked_cart_id: string }>(db(), cashier.caller, 'park_cart', shop.shopId, {
        branch_id: shop.branchId,
        lines: [{ variant_id: charger, qty: 2, discount: { kind: 'percent', value: 500 } }],
        label,
      });
    const a = (await park('أبو فهد')).data.parked_cart_id;
    const b = (await park('ينتظر')).data.parked_cart_id;
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 10, reserved: 0 });
    const listed = await query<{ carts: { id: string; label: string; lines: number; items: Json[]; by: string }[] }>(
      db(),
      cashier.caller,
      'list_parked_carts',
      shop.shopId,
      { branch_id: shop.branchId },
    );
    expect(listed.data.carts.map((c) => c.label).sort()).toEqual(['أبو فهد', 'ينتظر']);
    const cart = listed.data.carts.find((c) => c.id === a);
    expect(cart).toMatchObject({ lines: 1, by: 'cashier', items: [{ variant_id: charger, qty: 2, discount: { kind: 'percent', value: 500 } }] });

    const sold = await sell(db(), shop, t, cart?.items ?? [], { as: cashier.caller, extra: { parked_cart_id: a } });
    expect(sold.data.document.totals.amount_due).toBe(19000);
    const [sale] = await db().sql<{ parked_cart_id: string }>('select parked_cart_id from app.sales where id = $1', [sold.data.sale_id]);
    expect(sale?.parked_cart_id).toBe(a);
    // Completed once: the cart is gone.
    await expectError(sell(db(), shop, t, cart?.items ?? [], { as: cashier.caller, extra: { parked_cart_id: a } }), 'not_found', {
      entity: 'parked_cart',
    });
    await command(db(), cashier.caller, 'discard_parked_cart', shop.shopId, { branch_id: shop.branchId, parked_cart_id: b });
    await expectError(
      command(db(), cashier.caller, 'discard_parked_cart', shop.shopId, { branch_id: shop.branchId, parked_cart_id: b }),
      'not_found',
      { entity: 'parked_cart' },
    );
    const after = await query<{ carts: Json[] }>(db(), cashier.caller, 'list_parked_carts', shop.shopId, { branch_id: shop.branchId });
    expect(after.data.carts).toEqual([]);
  });

  it('a cart is checked against the catalog, not the stock', async () => {
    const { shop, charger } = await stocked();
    const res = await command<{ parked_cart_id: string }>(db(), shop.owner, 'park_cart', shop.shopId, {
      branch_id: shop.branchId,
      lines: [{ variant_id: charger, qty: 50 }],
    });
    expect(res.data.parked_cart_id).toBeTruthy();
    await expectError(
      command(db(), shop.owner, 'park_cart', shop.shopId, { branch_id: shop.branchId, lines: [{ variant_id: uuid(), qty: 1 }] }),
      'not_found',
      { entity: 'variant' },
    );
    await expectError(
      command(db(), shop.owner, 'park_cart', shop.shopId, { lines: [{ variant_id: charger, qty: 1 }] }),
      'validation_failed',
      { field: 'branch_id', rule: 'required' },
    );
  });
});

describe('price_cart', () => {
  it('prices as the sale will, and lists what is not available and what needs an approval', async () => {
    const { shop, charger, iphone, devices } = await stocked(await vatShop(db()));
    const cashier = await addMember(db(), shop, 'cashier');
    const price = (as: typeof cashier.caller, params: { [key: string]: Json }) =>
      query<{
        lines: { line_no: number; total: number; net: number; vat: number }[];
        totals: Totals;
        line_errors: { line_no: number; key: string; details: Json }[];
        approvals_needed: { perm: string; limit: number | null; requested: number | null }[];
        coupon: Json;
      }>(db(), as, 'price_cart', shop.shopId, { branch_id: shop.branchId, ...params });
    const r = await price(cashier.caller, {
      lines: [
        { variant_id: charger, qty: 12, discount: { kind: 'percent', value: 600 } },
        { unit_id: devices.unitIds[0] ?? '', qty: 1, price_override: 340000 },
        { variant_id: iphone, qty: 1 },
        { variant_id: iphone, qty: 1 },
      ],
      coupon_code: 'EID10',
    });
    expect(r.data.line_errors).toEqual([
      { line_no: 1, key: 'insufficient_stock', details: { available: 10, variant_id: charger, line_no: 1 } },
      { line_no: 4, key: 'insufficient_stock', details: { available: 0, variant_id: iphone, line_no: 4 } },
    ]);
    expect(r.data.approvals_needed).toEqual([
      { perm: 'pos.discount', limit: 500, requested: 600 },
      { perm: 'pos.price_override', limit: null, requested: null },
    ]);
    expect(r.data.coupon).toEqual({ code: 'EID10', valid: false, reason: 'not_found', discount: 0 });
    expect(r.data.totals.amount_due).toBe(120000 - 7200 + 340000 + 349900 * 2);

    // The same cart, sold, costs the same.
    const t = await till(db(), shop);
    const lines: Json[] = [{ variant_id: charger, qty: 3, discount: { kind: 'amount', value: 777 } }, { variant_id: iphone, qty: 1 }];
    const priced = await price(shop.owner, { lines, doc_discount: { kind: 'percent', value: 250 } });
    const sold = await sell(db(), shop, t, lines, { extra: { doc_discount: { kind: 'percent', value: 250 } } });
    expect(priced.data.totals).toMatchObject(sold.data.document.totals);
    expect(sold.data.lines.map((l) => [l.net, l.vat, l.total])).toEqual(priced.data.lines.map((l) => [l.net, l.vat, l.total]));
    expect(await amountDue(db(), shop, shop.owner, shop.branchId, { lines: [{ variant_id: charger, qty: 1 }] })).toBe(10000);

    await expectError(price(cashier.caller, { lines: [{ variant_id: charger, qty: 1 }], customer_id: uuid() }), 'not_found', {
      entity: 'customer',
    });
    await expectError(query(db(), shop.owner, 'price_cart', shop.shopId, { lines: [{ variant_id: charger, qty: 1 }] }), 'validation_failed', {
      field: 'branch_id',
      rule: 'required',
    });
    const technician = await addMember(db(), shop, 'technician');
    await expectError(price(technician.caller, { lines: [{ variant_id: charger, qty: 1 }] }), 'permission_denied');
  });
});

describe('the till', () => {
  it('search_sellables: a scanned IMEI anywhere, a SKU or barcode exactly, text by name', async () => {
    const shop = await newShop(db());
    const iphone = (await phone(db(), shop)).variantIds[0] ?? '';
    const charger = (await item(db(), shop, { name: 'شاحن سريع', sku: 'CHG-20W', barcode: '6291041500213' })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 4, unit_cost: 1500 }]);
    const here = await receiveDevices(db(), shop, iphone, 2);
    const used = await receiveDevices(db(), shop, iphone, 1, { condition: 'used', price: 199900 });
    const b02 = await addBranch(db(), shop, 'B02');
    const there = await receiveDevices(db(), shop, iphone, 1, { branch: b02 });
    const search = async (q: string) =>
      (
        await query<{ items: { kind: string; variant_id: string; unit_id: string | null; price: number; available_here: number | null }[] }>(
          db(),
          shop.owner,
          'search_sellables',
          shop.shopId,
          { branch_id: shop.branchId, q },
        )
      ).data.items;

    expect(await search(there.imeis[0] ?? '')).toEqual([
      expect.objectContaining({ kind: 'unit', unit_id: there.unitIds[0], available_here: 0, price: 349900 }),
    ]);
    expect(await search(here.imeis[0] ?? '')).toEqual([expect.objectContaining({ kind: 'unit', unit_id: here.unitIds[0], available_here: 1 })]);
    expect(await search('chg-20w')).toEqual([
      expect.objectContaining({ kind: 'variant', variant_id: charger, unit_id: null, price: 7900, available_here: 4 }),
    ]);
    expect((await search('6291041500213')).map((i) => i.variant_id)).toEqual([charger]);
    expect(await search('iphone')).toEqual([
      expect.objectContaining({ kind: 'variant', variant_id: iphone, available_here: 2 }),
      expect.objectContaining({ kind: 'unit', unit_id: used.unitIds[0], price: 199900, available_here: 1 }),
    ]);
  });

  it('get_pos_context: the drawers, the shift, the limits and the receipt', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop, { as: cashier.caller });
    const idle = await register(db(), shop, { name: 'درج احتياطي' });
    const b02 = await addBranch(db(), shop, 'B02');
    const elsewhere = await register(db(), shop, { branch: b02 });
    const ctx = await query<{
      registers: { id: string; open_shift_id: string | null }[];
      open_shift: { id: string; status: string; opened_by: string } | null;
      tenders: string[];
      my_limits: Record<string, Json>;
      vat_registered: boolean;
      prices_include_vat: boolean;
      receipt: { paper: string; shop: { trade_name: string }; branch: { code: string } };
    }>(db(), cashier.caller, 'get_pos_context', shop.shopId, { branch_id: shop.branchId, register_id: t.registerId });
    expect(ctx.data.registers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: t.registerId, open_shift_id: t.shiftId }),
        expect.objectContaining({ id: idle, open_shift_id: null }),
      ]),
    );
    // With the drawer every shop starts with.
    expect(ctx.data.registers).toHaveLength(3);
    expect(ctx.data.open_shift).toMatchObject({ id: t.shiftId, status: 'open', opened_by: 'cashier' });
    // M3 adds store credit, the customer's (trade-ins pay through trade_in_ids).
    expect(ctx.data.tenders).toEqual(['cash', 'card', 'bank_transfer', 'store_credit']);
    expect(ctx.data.my_limits).toMatchObject({ discount_bp: 500, price_override: 'approval', cash_move: 50000 });
    expect(ctx.data).toMatchObject({ vat_registered: false, prices_include_vat: true });
    expect(ctx.data.receipt).toMatchObject({ paper: '80mm', shop: { trade_name: 'محل الاختبار' }, branch: { code: 'B01' } });
    const owner = await query<{ my_limits: Record<string, Json> }>(db(), shop.owner, 'get_pos_context', shop.shopId, { branch_id: shop.branchId });
    expect(owner.data.my_limits).toMatchObject({ discount_bp: null, price_override: 'allow', cash_move: null });
    await expectError(
      query(db(), shop.owner, 'get_pos_context', shop.shopId, { branch_id: shop.branchId, register_id: elsewhere }),
      'not_found',
      { entity: 'register' },
    );
  });
});

describe('the ledger: documents', () => {
  it("sales.view_all reads every document; pos.sell those of shifts not closed", async () => {
    const { shop, charger } = await stocked();
    const manager = await addMember(db(), shop, 'manager');
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop, { as: cashier.caller });
    const one = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { as: cashier.caller });
    const two = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }], { as: cashier.caller });
    type Item = { id: string; document_no: string; channel: string; totals: Totals };
    const list = async (as: typeof cashier.caller, params: { [key: string]: Json } = {}) =>
      (await query<{ items: Item[]; next_cursor: string | null }>(db(), as, 'list_sales_documents', shop.shopId, params)).data;

    expect((await list(cashier.caller)).items.map((d) => d.document_no)).toEqual(['B01-000002', 'B01-000001']);
    expect((await list(manager.caller, { q: '000001' })).items.map((d) => d.id)).toEqual([one.data.document.id]);
    expect((await list(manager.caller, { shift_id: t.shiftId, type_codes: [388], channels: ['pos'] })).items).toHaveLength(2);
    const page = await list(manager.caller, { page: { limit: 1 } });
    expect(page.items.map((d) => d.id)).toEqual([two.data.document.id]);
    const rest = await list(manager.caller, { page: { limit: 1, cursor: page.next_cursor } });
    expect(rest.items.map((d) => d.id)).toEqual([one.data.document.id]);

    const byNo = await query<{ document: { id: string }; lines: { cost_at_sale: number | null }[] }>(
      db(),
      cashier.caller,
      'get_document',
      shop.shopId,
      { document_no: 'b01-000002' },
    );
    expect(byNo.data.document.id).toBe(two.data.document.id);
    // Costs need cost.view.
    expect(byNo.data.lines.map((l) => l.cost_at_sale)).toEqual([null]);

    await command(db(), cashier.caller, 'submit_shift_count', shop.shopId, {
      branch_id: shop.branchId,
      shift_id: t.shiftId,
      counts: [{ tender: 'cash', counted: 30000 }],
    });
    await command(db(), cashier.caller, 'close_shift', shop.shopId, { branch_id: shop.branchId, shift_id: t.shiftId, float_kept: 0 });
    expect((await list(cashier.caller)).items).toEqual([]);
    await expectError(query(db(), cashier.caller, 'get_document', shop.shopId, { document_id: one.data.document.id }), 'not_found', {
      entity: 'document',
    });
    expect((await list(manager.caller)).items).toHaveLength(2);

    const found = await query<{ results: { type: string; id: string; title: string }[] }>(db(), manager.caller, 'search_global', shop.shopId, {
      q: '000002',
      types: ['document'],
    });
    // For people, the branch's name; the status is the code, zatca_status as the document's summary has it.
    expect(found.data.results).toEqual([
      { type: 'document', id: two.data.document.id, title: 'B01-000002', subtitle: 'الفرع الرئيسي', status: 'not_applicable', branch_id: shop.branchId },
    ]);
    const hidden = await query<{ results: Json[] }>(db(), cashier.caller, 'search_global', shop.shopId, { q: '000002', types: ['document'] });
    expect(hidden.data.results).toEqual([]);
  });
});

describe('send_receipt', () => {
  it('spends one message credit and queues the message', async () => {
    const { shop, charger } = await stocked();
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop, { as: cashier.caller });
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { as: cashier.caller });
    const send = (params: { [key: string]: Json }) =>
      command<{ message_id: string; credits_left: number }>(db(), cashier.caller, 'send_receipt', shop.shopId, {
        branch_id: shop.branchId,
        document_id: sale.data.document.id,
        channel: 'whatsapp',
        ...params,
      });
    await expectError(send({}), 'validation_failed', { field: 'phone', rule: 'required' });
    const sent = await send({ phone: '0551234567' });
    expect(sent.data.credits_left).toBe(49);
    const [message] = await db().sql<{ to_phone: string; status: string; kind: string }>(
      'select to_phone, status, kind from app.messages where id = $1',
      [sent.data.message_id],
    );
    expect(message).toEqual({ to_phone: '+966551234567', status: 'queued', kind: 'utility' });
    expect(
      await count(`select count(*)::int as n from app.outbox where kind = 'receipt_message' and payload ->> 'message_id' = $1`, [
        sent.data.message_id,
      ]),
    ).toBe(1);
    await db().sql(`insert into app.message_credit_ledger (shop_id, delta, reason) values ($1, -49, 'adjustment')`, [shop.shopId]);
    await expectError(send({ phone: '0551234567' }), 'message_credits_insufficient', { balance: 0 });
    const other = await newShop(db());
    await expectError(
      command(db(), other.owner, 'send_receipt', other.shopId, {
        document_id: sale.data.document.id,
        channel: 'whatsapp',
        phone: '0551234567',
      }),
      'not_found',
      { entity: 'document' },
    );
  });

  it('goes only where get_document shows the document', async () => {
    const { shop, charger } = await stocked();
    const cashier = await addMember(db(), shop, 'cashier');
    const technician = await addMember(db(), shop, 'technician');
    const manager = await addMember(db(), shop, 'manager');
    const t = await till(db(), shop, { as: cashier.caller });
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { as: cashier.caller });
    const documentId = sale.data.document.id;
    const send = (as: Caller) =>
      command(db(), as, 'send_receipt', shop.shopId, {
        branch_id: shop.branchId,
        document_id: documentId,
        channel: 'whatsapp',
        phone: '0551234567',
      });
    const hidden = { entity: 'document', id: documentId };
    // messages.send alone reads no document.
    await expectError(send(technician.caller), 'not_found', hidden);
    await send(cashier.caller);
    // Once the shift is closed, the cashier no longer reads its documents; sales.view_all does.
    const own = { branch_id: shop.branchId, shift_id: t.shiftId };
    await command(db(), cashier.caller, 'submit_shift_count', shop.shopId, { ...own, counts: [{ tender: 'cash', counted: 10000 }] });
    await command(db(), cashier.caller, 'close_shift', shop.shopId, { ...own, float_kept: 0 });
    await expectError(query(db(), cashier.caller, 'get_document', shop.shopId, { document_id: documentId }), 'not_found', hidden);
    await expectError(send(cashier.caller), 'not_found', hidden);
    await send(manager.caller);
    expect(await count('select count(*)::int as n from app.messages where shop_id = $1', [shop.shopId])).toBe(2);
  });

  it("a message naming a document is the document's branch's", async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]);
    const b02 = await addBranch(db(), shop, 'B02');
    const insert = (branch: string | null) =>
      db().sql(
        `insert into app.messages (shop_id, branch_id, channel, kind, template, to_phone, params, document_id, status)
         values ($1, $2, 'whatsapp', 'utility', 'receipt', '+966551234567', '{}', $3, 'queued')`,
        [shop.shopId, branch, sale.data.document.id],
      );
    // Without a branch it would be the whole shop's; with another branch, that branch's.
    await expect(insert(null)).rejects.toMatchObject({ code: '23514' });
    await expect(insert(b02)).rejects.toMatchObject({ code: '23503' });
    await insert(shop.branchId);
  });
});
