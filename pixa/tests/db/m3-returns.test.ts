// M3: returns and the notes (contracts 1.10, 1.11, 1.12, 3.1). A return is
// a credit note on its invoice that brings the devices back by IMEI and
// gives the money back by the tenders that paid; a price correction is a
// credit or debit note; a reissue corrects the buyer. The invariants (1, 2,
// 4, 5, 6, 8, 9, 10, 15) are checked after every test. The parallel cases
// are in concurrency.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addBranch, addMember, command, expectError, newShop, plus, query, setClock, type Shop } from './fixtures.ts';
import { setupTestDb } from './harness.ts';
import { average, item, level, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { createReturn, customer, lineIds, pendingFile } from './m3-fixtures.ts';
import { VAT_VECTORS } from './paths.ts';
import { ADDRESS, amountDue, sell, shiftCash, till, unitStatus, vatShop, type Totals } from './sales-fixtures.ts';

const db = setupTestDb();

/** A shop (not registered for VAT) with a charger (10 at 15.00, sold at 100.00) and two phones at 3,000.00. */
async function stocked(shop?: Shop) {
  const s = shop ?? (await newShop(db()));
  const iphone = (await phone(db(), s)).variantIds[0] ?? '';
  const charger = (await item(db(), s, { price: 10000 })).variantIds[0] ?? '';
  const devices = await receiveDevices(db(), s, iphone, 2);
  await receive(db(), s, [{ variant_id: charger, qty: 10, unit_cost: 1500 }]);
  return { shop: s, iphone, charger, devices };
}

type Returnable = {
  lines: { line_id: string; sold_qty: number; returnable_qty: number; unit_imei: string | null; amount_per_unit: number }[];
  refund_caps: { tender: string; max: number }[];
  window: { days_since: number; window_days: number; expired: boolean };
};
type Doc = {
  document: { id: string; type_code: number; document_no: string; totals: Totals };
  lines: { original_line_id: string | null; disposition: string | null; total: number; unit_id: string | null }[];
  payments: { tender: string; direction: string; amount: number; card_network: string | null }[];
  references: { id: string; document_no: string; type_code: number }[];
  credited: number;
};

const returnable = async (shop: Shop, documentId: string) =>
  (await query<Returnable>(db(), shop.owner, 'get_returnable_lines', shop.shopId, { document_id: documentId })).data;
const doc = async (shop: Shop, documentId: string) =>
  (await query<Doc>(db(), shop.owner, 'get_document', shop.shopId, { document_id: documentId })).data;

describe('create_return', () => {
  it('a partial return brings the device back by its IMEI, refunds cash from the open shift, and reverses the lines', async () => {
    const { shop, iphone, charger, devices } = await stocked();
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 2 }]);
    const invoice = sale.data.document;
    const [deviceLine = '', chargerLine = ''] = await lineIds(db(), invoice.id);
    const soldUnit = sale.data.lines[0]?.unit_id ?? '';
    const soldImei = devices.imeis[devices.unitIds.indexOf(soldUnit)] ?? '';
    expect(await shiftCash(db(), t.shiftId)).toBe(369900);

    const ret = await createReturn(db(), shop, {
      document_id: invoice.id,
      lines: [
        { line_id: deviceLine, qty: 1, imei: soldImei, disposition: 'restock' },
        { line_id: chargerLine, qty: 1, disposition: 'restock' },
      ],
      refunds: [{ tender: 'cash', amount: 359900 }],
      shift_id: t.shiftId,
    });
    expect(ret.data.credit_note).toMatchObject({
      type_code: 381,
      totals: { net_total: 359900, vat_total: 0, amount_due: 359900 },
    });
    expect(ret.data).toMatchObject({ refunded: 359900, loyalty_reversed: 0 });
    expect(ret.data.units).toEqual([expect.objectContaining({ id: soldUnit, status: 'in_stock', branch_id: shop.branchId })]);
    expect(await unitStatus(db(), soldUnit)).toBe('in_stock');
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 9 });
    // The device comes back into the pool at the cost it was sold at.
    expect(await average(db(), iphone)).toEqual({ avg_cost: 300000, qty_basis: 2 });
    expect(await shiftCash(db(), t.shiftId)).toBe(10000);

    // What is left: the second charger, by cash or store credit.
    expect(await returnable(shop, invoice.id)).toEqual({
      lines: [
        expect.objectContaining({ line_id: deviceLine, sold_qty: 1, returnable_qty: 0, unit_imei: soldImei, amount_per_unit: 0 }),
        expect.objectContaining({ line_id: chargerLine, sold_qty: 2, returnable_qty: 1, unit_imei: null, amount_per_unit: 10000 }),
      ],
      refund_caps: [
        { tender: 'cash', max: 10000 },
        { tender: 'store_credit', max: 10000 },
      ],
      window: { days_since: 0, window_days: 7, expired: false },
    });
    // A device is never returned twice.
    await expectError(
      createReturn(db(), shop, {
        document_id: invoice.id,
        lines: [{ line_id: deviceLine, qty: 1, imei: soldImei, disposition: 'restock' }],
        refunds: [{ tender: 'cash', amount: 349900 }],
        shift_id: t.shiftId,
      }),
      'return_qty_exceeds',
      { returnable: 0 },
    );

    // The note and its invoice name each other; the lines say where the goods went.
    const note = await doc(shop, ret.data.credit_note.id);
    expect(note.references).toEqual([{ id: invoice.id, document_no: invoice.document_no, type_code: 388 }]);
    expect(note.lines.map((l) => [l.original_line_id, l.disposition, l.total, l.unit_id])).toEqual([
      [deviceLine, 'restock', 349900, soldUnit],
      [chargerLine, 'restock', 10000, null],
    ]);
    expect(note.payments).toEqual([expect.objectContaining({ tender: 'cash', direction: 'out', amount: 359900 })]);
    const original = await doc(shop, invoice.id);
    expect(original.credited).toBe(359900);
    expect(original.references).toEqual([
      { id: ret.data.credit_note.id, document_no: ret.data.credit_note.document_no, type_code: 381 },
    ]);

    // Back in stock, the device sells again.
    await sell(db(), shop, t, [{ unit_id: soldUnit, qty: 1 }]);
    expect(await unitStatus(db(), soldUnit)).toBe('sold');
  });

  it('the IMEI must be the one sold; a faulty device goes to faulty, a returned one may come back used', async () => {
    const { shop, iphone, devices } = await stocked();
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [
      { variant_id: iphone, qty: 1 },
      { variant_id: iphone, qty: 1 },
    ]);
    const [first = '', second = ''] = await lineIds(db(), sale.data.document.id);
    const units = sale.data.lines.map((l) => l.unit_id ?? '');
    const imeiOf = (unitId: string) => devices.imeis[devices.unitIds.indexOf(unitId)] ?? '';
    const base = { document_id: sale.data.document.id, shift_id: t.shiftId, refunds: [{ tender: 'cash', amount: 349900 }] };
    await expectError(
      createReturn(db(), shop, { ...base, lines: [{ line_id: first, qty: 1, imei: imeiOf(units[1] ?? ''), disposition: 'restock' }] }),
      'imei_mismatch',
    );
    await expectError(
      createReturn(db(), shop, { ...base, lines: [{ line_id: first, qty: 2, imei: imeiOf(units[0] ?? ''), disposition: 'restock' }] }),
      'return_qty_exceeds',
      { returnable: 1 },
    );
    await createReturn(db(), shop, {
      ...base,
      reason: 'defective',
      lines: [{ line_id: first, qty: 1, imei: imeiOf(units[0] ?? ''), disposition: 'faulty' }],
    });
    expect(await unitStatus(db(), units[0] ?? '')).toBe('faulty');
    expect(await level(db(), iphone, shop.branchId)).toMatchObject({ faulty: 1 });
    await createReturn(db(), shop, {
      ...base,
      lines: [{ line_id: second, qty: 1, imei: imeiOf(units[1] ?? ''), disposition: 'restock_as_used' }],
    });
    const [used] = await db().sql<{ status: string; condition: string; specific_cost: number }>(
      `select u.status, u.condition, c.specific_cost::int from app.device_units u join app.unit_costs c on c.unit_id = u.id
        where u.id = $1`,
      [units[1]],
    );
    expect(used).toEqual({ status: 'in_stock', condition: 'used', specific_cost: 300000 });
    expect(await average(db(), iphone)).toEqual({ avg_cost: 300000, qty_basis: 1 });
  });

  it('refunds go back by the tenders that paid, each up to what it paid less what it gave back', async () => {
    const { shop, iphone, charger } = await stocked();
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 1 }], {
      payments: [
        { tender: 'card', amount: 300000, card_network: 'visa' },
        { tender: 'cash', amount: 59900 },
      ],
    });
    const [deviceLine = '', chargerLine = ''] = await lineIds(db(), sale.data.document.id);
    const charge = (refunds: Json[], extra: { [key: string]: Json } = {}) =>
      createReturn(db(), shop, {
        document_id: sale.data.document.id,
        lines: [{ line_id: chargerLine, qty: 1, disposition: 'restock' }],
        refunds,
        ...extra,
      });
    await expectError(charge([{ tender: 'bank_transfer', amount: 10000, reference: 'TR-1' }]), 'tender_not_allowed', {
      tender: 'bank_transfer',
    });
    await expectError(charge([{ tender: 'card', amount: 9000 }]), 'payments_mismatch', { remaining: 1000 });
    await expectError(charge([{ tender: 'cash', amount: 10000 }]), 'shift_required');
    await expectError(charge([{ tender: 'store_credit', amount: 10000 }]), 'customer_required');
    // Another drawer, empty: what the sale's drawer took is not in it.
    const empty = await till(db(), shop);
    await expectError(charge([{ tender: 'cash', amount: 10000 }], { shift_id: empty.shiftId }), 'cash_exceeds_drawer', {
      amount: 10000,
      cash: 0,
    });
    const byCard = await charge([{ tender: 'card', amount: 10000 }]);
    expect((await doc(shop, byCard.data.credit_note.id)).payments).toEqual([
      expect.objectContaining({ tender: 'card', direction: 'out', amount: 10000, card_network: 'visa' }),
    ]);

    const phoneBack = (refunds: Json[]) =>
      createReturn(db(), shop, {
        document_id: sale.data.document.id,
        lines: [{ line_id: deviceLine, qty: 1, disposition: 'restock' }],
        refunds,
        shift_id: t.shiftId,
      });
    await expectError(phoneBack([{ tender: 'card', amount: 300000 }, { tender: 'cash', amount: 49900 }]), 'validation_failed', {
      field: 'refunds[0].amount',
      rule: 'max',
    });
    await phoneBack([{ tender: 'card', amount: 290000 }, { tender: 'cash', amount: 59900 }]);
    expect(await shiftCash(db(), t.shiftId)).toBe(0);
    expect((await returnable(shop, sale.data.document.id)).refund_caps).toEqual([]);
  });

  it('store credit: refunded to the customer, it pays a later sale; never more than the balance', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const { customerId } = await customer(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 3 }], { extra: { customer_id: customerId } });
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    await createReturn(db(), shop, {
      document_id: sale.data.document.id,
      reason: 'exchange',
      lines: [{ line_id: line, qty: 2, disposition: 'restock' }],
      refunds: [{ tender: 'store_credit', amount: 20000 }],
    });
    const balance = async () =>
      (await query<{ store_credit: { balance: number } }>(db(), shop.owner, 'get_customer', shop.shopId, { customer_id: customerId }))
        .data.store_credit.balance;
    expect(await balance()).toBe(20000);
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 3 }], {
        extra: { customer_id: customerId },
        payments: [{ tender: 'store_credit', amount: 30000 }],
      }),
      'store_credit_insufficient',
      { balance: 20000 },
    );
    await expectError(
      sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], { payments: [{ tender: 'store_credit', amount: 10000 }] }),
      'customer_required',
      { field: 'payments[0].tender' },
    );
    await sell(db(), shop, t, [{ variant_id: charger, qty: 3 }], {
      extra: { customer_id: customerId },
      payments: [
        { tender: 'store_credit', amount: 20000 },
        { tender: 'cash', amount: 10000 },
      ],
    });
    expect(await balance()).toBe(0);
    // What a drawer holds is not store credit: the shift took 30,000 + 10,000 in cash.
    expect(await shiftCash(db(), t.shiftId)).toBe(40000);
  });

  it('after the return window, the owner or an approval; a cashier always needs one', async () => {
    const { shop, charger } = await stocked();
    const manager = await addMember(db(), shop, 'manager', { pin: '2468' });
    const other = await addMember(db(), shop, 'manager', { pin: '1357' });
    const cashier = await addMember(db(), shop, 'cashier');
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 4 }]);
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const one = {
      document_id: sale.data.document.id,
      lines: [{ line_id: line, qty: 1, disposition: 'restock' }],
      refunds: [{ tender: 'cash', amount: 10000 }],
      shift_id: t.shiftId,
    };

    await expectError(createReturn(db(), shop, one, { as: cashier.caller }), 'approval_required');
    await createReturn(db(), shop, { ...one, approval: { approver_member_id: manager.memberId, pin: '2468' } }, { as: cashier.caller });

    await setClock(db(), { offset: '10 days' });
    expect((await returnable(shop, sale.data.document.id)).window).toEqual({ days_since: 10, window_days: 7, expired: true });
    await expectError(createReturn(db(), shop, one, { as: manager.caller }), 'return_window_expired', { days: 10, window: 7 });
    await createReturn(db(), shop, { ...one, approval: { approver_member_id: other.memberId, pin: '1357' } }, { as: manager.caller });
    await createReturn(db(), shop, one);
    expect((await returnable(shop, sale.data.document.id)).lines[0]?.returnable_qty).toBe(1);
  });

  it('in another branch (D32): the note, the device and the cash are the returning branch’s', async () => {
    const { shop, iphone, charger, devices } = await stocked();
    const second = await addBranch(db(), shop, 'B02');
    const here = await till(db(), shop);
    const there = await till(db(), shop, { branch: second, float: 400000 });
    const sale = await sell(db(), shop, here, [{ variant_id: iphone, qty: 1 }, { variant_id: charger, qty: 1 }]);
    const [line = '', chargerLine = ''] = await lineIds(db(), sale.data.document.id);
    const unit = sale.data.lines[0]?.unit_id ?? '';
    const ret = await createReturn(
      db(),
      shop,
      {
        document_id: sale.data.document.id,
        lines: [{ line_id: line, qty: 1, imei: devices.imeis[devices.unitIds.indexOf(unit)] ?? '', disposition: 'restock' }],
        refunds: [{ tender: 'cash', amount: 349900 }],
        shift_id: there.shiftId,
      },
      { branch: second },
    );
    expect(ret.data.credit_note.document_no).toMatch(/^B02-/);
    const [row] = await db().sql<{ branch_id: string; shift_id: string }>(
      'select branch_id, shift_id from app.tax_documents where id = $1',
      [ret.data.credit_note.id],
    );
    expect(row).toEqual({ branch_id: second, shift_id: there.shiftId });
    expect(ret.data.units[0]).toMatchObject({ status: 'in_stock', branch_id: second });
    expect(await shiftCash(db(), there.shiftId)).toBe(400000 - 349900);
    expect(await shiftCash(db(), here.shiftId)).toBe(359900);
    // The shift named must be the returning branch's.
    await expectError(
      createReturn(db(), shop, {
        document_id: sale.data.document.id,
        lines: [{ line_id: chargerLine, qty: 1, disposition: 'restock' }],
        refunds: [{ tender: 'cash', amount: 10000 }],
        shift_id: there.shiftId,
      }),
      'not_found',
      { entity: 'shift' },
    );
  });

  it('a return keeps its photos, the caller’s own, in its branch', async () => {
    const { shop, charger } = await stocked();
    const manager = await addMember(db(), shop, 'manager');
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }]);
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const mine = await pendingFile(db(), shop, 'credit_note');
    const theirs = await pendingFile(db(), shop, 'credit_note', { as: manager.caller });
    const base = {
      document_id: sale.data.document.id,
      lines: [{ line_id: line, qty: 1, disposition: 'faulty' }],
      reason: 'defective',
      refunds: [{ tender: 'cash', amount: 10000 }],
      shift_id: t.shiftId,
    };
    await expectError(createReturn(db(), shop, { ...base, attachment_ids: [theirs] }), 'not_found', { entity: 'attachment' });
    const ret = await createReturn(db(), shop, { ...base, attachment_ids: [mine] });
    const [file] = await db().sql<{ entity_id: string; branch_id: string }>(
      'select entity_id, branch_id from app.attachments where id = $1',
      [mine],
    );
    expect(file).toEqual({ entity_id: ret.data.credit_note.id, branch_id: shop.branchId });
    // Used once: not again.
    await expectError(createReturn(db(), shop, { ...base, attachment_ids: [mine] }), 'not_found', { entity: 'attachment' });
  });

  it('who may: returns.create, with the feature; read-only keeps returns and refuses corrections', async () => {
    const { shop, charger } = await stocked();
    const technician = await addMember(db(), shop, 'technician');
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }]);
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const one = {
      document_id: sale.data.document.id,
      lines: [{ line_id: line, qty: 1, disposition: 'restock' }],
      refunds: [{ tender: 'card', amount: 10000 }],
    };
    await expectError(createReturn(db(), shop, one, { as: technician.caller }), 'permission_denied', { perm: 'returns.create' });
    await expectError(
      query(db(), technician.caller, 'get_returnable_lines', shop.shopId, { document_id: sale.data.document.id }),
      'permission_denied',
    );
    await expectError(createReturn(db(), shop, { ...one, refunds: [{ tender: 'cash', amount: 10000 }], shift_id: t.shiftId, extra: 1 }), 'validation_failed', {
      field: 'extra',
    });
    await expectError(
      createReturn(db(), shop, { ...one, refunds: [{ tender: 'cash', amount: 10000 }], shift_id: t.shiftId, reason: 'other' }),
      'reason_required',
    );

    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    // A customer's right outlives the plan: the return goes through.
    await createReturn(db(), shop, { ...one, refunds: [{ tender: 'cash', amount: 10000 }], shift_id: t.shiftId });
    expect((await returnable(shop, sale.data.document.id)).lines[0]?.returnable_qty).toBe(1);
    await expectError(
      command(db(), shop.owner, 'issue_credit_note', shop.shopId, {
        branch_id: shop.branchId,
        document_id: sale.data.document.id,
        lines: [{ line_id: line, amount: 100 }],
        reason_code: 'price_adjustment',
        reason_text: 'تصحيح السعر',
        refunds: [{ tender: 'cash', amount: 100 }],
        shift_id: t.shiftId,
      }),
      'subscription_read_only',
    );
  });
});

describe('the notes', () => {
  it('a price correction credits part of a line, never more than is left of it', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }]);
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const note = (amount: number, extra: { [key: string]: Json } = {}) =>
      command<{ credit_note: { id: string; totals: Totals } }>(db(), shop.owner, 'issue_credit_note', shop.shopId, {
        branch_id: shop.branchId,
        document_id: sale.data.document.id,
        lines: [{ line_id: line, amount }],
        reason_code: 'discount_after_sale',
        reason_text: 'خصم بعد البيع',
        refunds: [{ tender: 'cash', amount }],
        shift_id: t.shiftId,
        ...extra,
      });
    await expectError(note(2500, { reason_text: null }), 'reason_required');
    await expectError(note(20001), 'credit_exceeds_original', { remaining: 20000 });
    const res = await note(2500);
    expect(res.data.credit_note.totals).toMatchObject({ amount_due: 2500, net_total: 2500 });
    await expectError(note(17501), 'credit_exceeds_original', { remaining: 17500 });
    // What a return gives back is what is left of the line.
    expect((await returnable(shop, sale.data.document.id)).lines[0]).toMatchObject({ returnable_qty: 2, amount_per_unit: 8750 });
    const cashier = await addMember(db(), shop, 'cashier');
    await expectError(
      command(db(), cashier.caller, 'issue_credit_note', shop.shopId, {
        branch_id: shop.branchId,
        document_id: sale.data.document.id,
        lines: [{ line_id: line, amount: 100 }],
        reason_code: 'price_adjustment',
        reason_text: 'x',
        refunds: [{ tender: 'card', amount: 100 }],
      }),
      'permission_denied',
      { perm: 'invoices.adjust' },
    );
  });

  it('a debit note charges more, paid like a sale; the day counts it as sales', async () => {
    const { shop, charger } = await stocked();
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }]);
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const debit = (payments: Json[], extra: { [key: string]: Json } = {}) =>
      command<{ debit_note: { id: string; type_code: number; totals: Totals } }>(db(), shop.owner, 'issue_debit_note', shop.shopId, {
        branch_id: shop.branchId,
        document_id: sale.data.document.id,
        lines: [{ line_id: line, description: 'فرق سعر الشاحن', amount: 1500 }, { description: 'رسوم تغليف', amount: 500 }],
        reason_code: 'price_correction',
        reason_text: 'فرق سعر',
        payments,
        ...extra,
      });
    await expectError(debit([{ tender: 'cash', amount: 2000 }]), 'shift_required');
    await expectError(debit([{ tender: 'cash', amount: 1999 }], { shift_id: t.shiftId }), 'payments_mismatch', { remaining: 1 });
    const res = await debit([{ tender: 'cash', amount: 2000 }], { shift_id: t.shiftId });
    expect(res.data.debit_note).toMatchObject({ type_code: 383, totals: { amount_due: 2000 } });
    expect(await shiftCash(db(), t.shiftId)).toBe(12000);
    const today = await query<{ sales: { count: number; amount: number } }>(db(), shop.owner, 'get_today', shop.shopId, {
      branch_id: shop.branchId,
    });
    expect(today.data.sales).toMatchObject({ count: 1, amount: 12000 });
    expect((await doc(shop, res.data.debit_note.id)).references).toEqual([
      { id: sale.data.document.id, document_no: sale.data.document.document_no, type_code: 388 },
    ]);
  });

  it('reissue: a business asks for its tax invoice; a full credit note, then a standard invoice, no stock or money moved', async () => {
    const shop = await vatShop(db());
    const { iphone, devices } = await stocked(shop);
    const t = await till(db(), shop);
    const { customerId } = await customer(db(), shop);
    const sale = await sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }], { extra: { customer_id: customerId } });
    const invoice = sale.data.document;
    const buyer = { name: 'شركة الأفق', vat_number: '300000000000003', address: ADDRESS };
    const reissue = (extra: { [key: string]: Json } = {}) =>
      command<{ credit_note: { id: string; type_code: number; totals: Totals }; invoice: { id: string; subtype: string; totals: Totals } }>(
        db(),
        shop.owner,
        'reissue_invoice',
        shop.shopId,
        { branch_id: shop.branchId, document_id: invoice.id, buyer, ...extra },
      );
    await expectError(reissue({ buyer: { name: 'شركة الأفق' } }), 'buyer_details_required');
    const cash = await shiftCash(db(), t.shiftId);
    const res = await reissue();
    expect(res.data.credit_note).toMatchObject({ type_code: 381, totals: invoice.totals });
    expect(res.data.invoice).toMatchObject({ subtype: 'standard', totals: invoice.totals });
    expect(await shiftCash(db(), t.shiftId)).toBe(cash);
    const unit = sale.data.lines[0]?.unit_id ?? '';
    expect(await unitStatus(db(), unit)).toBe('sold');
    // The replacement points to the original; the transfers between them are not shown.
    const replacement = await doc(shop, res.data.invoice.id);
    expect(replacement.references).toEqual([{ id: invoice.id, document_no: invoice.document_no, type_code: 388 }]);
    expect(replacement.payments).toEqual([]);
    expect((await doc(shop, invoice.id)).credited).toBe(invoice.totals.amount_due);
    // The device's warranty and sale moved to the new invoice.
    const deviceUnit = await query<{ links: { sale_document_id?: string } }>(db(), shop.owner, 'get_unit', shop.shopId, {
      imei: devices.imeis[devices.unitIds.indexOf(unit)] ?? '',
    });
    expect(deviceUnit.data.links.sale_document_id).toBe(res.data.invoice.id);
    // Asked by either invoice or by the IMEI, the warranty is one, the replacement's.
    const asked: { [key: string]: Json }[] = [
      { document_id: invoice.id },
      { document_id: res.data.invoice.id },
      { imei: devices.imeis[devices.unitIds.indexOf(unit)] ?? '' },
    ];
    for (const params of asked) {
      const w = await query<{ items: { unit_id: string; document_id: string; active: boolean }[] }>(db(), shop.owner, 'check_warranty', shop.shopId, params);
      expect(w.data.items).toEqual([expect.objectContaining({ unit_id: unit, document_id: res.data.invoice.id, active: true })]);
    }
    // The day: one sale, no return.
    const today = await query<{ sales: { count: number; amount: number }; returns: { count: number } }>(
      db(),
      shop.owner,
      'get_today',
      shop.shopId,
      { branch_id: shop.branchId },
    );
    expect(today.data).toMatchObject({ sales: { count: 1, amount: invoice.totals.amount_due }, returns: { count: 0 } });
    // Once only: the original is replaced; the replacement has no note yet but is standard and not rejected.
    await expectError(reissue(), 'state_conflict', { state: 'replaced' });
    await expectError(
      command(db(), shop.owner, 'reissue_invoice', shop.shopId, { branch_id: shop.branchId, document_id: res.data.invoice.id, buyer }),
      'state_conflict',
    );
    // Nothing is returned of a replaced invoice; the replacement is.
    expect((await returnable(shop, invoice.id)).lines[0]?.returnable_qty).toBe(0);
    expect((await returnable(shop, res.data.invoice.id)).lines[0]?.returnable_qty).toBe(1);
  });
});

// The shared VAT vectors (contracts 1.7) through a return: each cart sold,
// then returned whole, gives a note of the invoice's numbers to the halala.
describe('create_return reverses the vectors', () => {
  interface Vectors {
    cases: { id: string; lines: { unit_price: number; qty: number; line_discount?: number; tax_category?: string }[]; options: Record<string, unknown>; expected: { totals: Record<string, number> } }[];
  }
  const vectors = JSON.parse(readFileSync(VAT_VECTORS, 'utf8')) as Vectors;

  it.each(vectors.cases.filter((c) => !c.options.prepaid_amount))('$id', async ({ lines, options, expected }) => {
    const shop = await vatShop(db());
    if (options.prices_include_vat === false) {
      await command(db(), shop.owner, 'update_settings', shop.shopId, {
        section: 'sales',
        version: 1,
        values: { prices_include_vat: false },
      });
    }
    const cart: Json[] = [];
    for (const [i, line] of lines.entries()) {
      const product = await command<{ variant_ids: string[] }>(db(), shop.owner, 'create_product', shop.shopId, {
        kind: 'service',
        name: `خدمة ${i + 1}`,
        tracking: 'none',
        variants: [{ identity: 'none', price: line.unit_price, ...(line.tax_category ? { tax_category: line.tax_category } : {}) }],
      });
      cart.push({
        variant_id: product.data.variant_ids[0] ?? '',
        qty: line.qty,
        ...(line.line_discount ? { discount: { kind: 'amount', value: line.line_discount } } : {}),
      });
    }
    const t = await till(db(), shop);
    const docDiscount: { [key: string]: Json } = options.doc_discount
      ? { doc_discount: { kind: 'amount', value: options.doc_discount as number } }
      : {};
    const due = await amountDue(db(), shop, shop.owner, t.branch, { lines: cart, ...docDiscount });
    if (due === 0) return;
    const sale = await sell(db(), shop, t, cart, {
      payments: [{ tender: 'card', amount: due, card_network: 'mada' }],
      extra: docDiscount,
    });
    const ids = await lineIds(db(), sale.data.document.id);
    const ret = await createReturn(db(), shop, {
      document_id: sale.data.document.id,
      lines: ids.map((id, i) => ({ line_id: id, qty: lines[i]?.qty ?? 1, disposition: 'restock' })),
      refunds: [{ tender: 'card', amount: due }],
    });
    const { prepaid_amount: _p, ...totals } = expected.totals;
    expect(ret.data.credit_note.totals).toMatchObject(totals);
    expect(ret.data.credit_note.totals.amount_due).toBe(sale.data.document.totals.amount_due);
  });
});

describe('the ledger and the shift (D32, 3.4)', () => {
  it('a cash refund is its shift’s: in its reports, blind to the cashier until the close; a card refund is in no drawer', async () => {
    const { shop, charger } = await stocked();
    const cashier = await addMember(db(), shop, 'cashier');
    const manager = await addMember(db(), shop, 'manager', { pin: '2468' });
    const t = await till(db(), shop, { as: cashier.caller, float: 5000 });
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 2 }], {
      as: cashier.caller,
      payments: [
        { tender: 'cash', amount: 10000 },
        { tender: 'card', amount: 10000, card_network: 'mada' },
      ],
    });
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    const one = { document_id: sale.data.document.id, lines: [{ line_id: line, qty: 1, disposition: 'restock' }] };
    const ret = await createReturn(
      db(),
      shop,
      {
        ...one,
        refunds: [{ tender: 'cash', amount: 10000 }],
        shift_id: t.shiftId,
        approval: { approver_member_id: manager.memberId, pin: '2468' },
      },
      { as: cashier.caller },
    );
    type Shift = {
      totals_by_tender: { tender: string; in: number | null; out: number | null; expected: number | null }[];
      documents: { type_code: number; count: number; amount: number | null }[];
    };
    const blind = (await query<Shift>(db(), cashier.caller, 'get_shift', shop.shopId, { shift_id: t.shiftId })).data;
    expect(blind.documents).toEqual([
      { type_code: 381, count: 1, amount: null },
      { type_code: 388, count: 1, amount: null },
    ]);
    expect(blind.totals_by_tender.find((x) => x.tender === 'cash')).toMatchObject({ in: null, out: null, expected: null });
    const review = (await query<Shift>(db(), manager.caller, 'get_shift', shop.shopId, { shift_id: t.shiftId })).data;
    expect(review.documents).toEqual([
      { type_code: 381, count: 1, amount: 10000 },
      { type_code: 388, count: 1, amount: 20000 },
    ]);
    expect(review.totals_by_tender.find((x) => x.tender === 'cash')).toMatchObject({ expected: 5000 });

    // A card refund goes through no drawer: it is in the full ledger only.
    const byCard = await createReturn(db(), shop, { ...one, refunds: [{ tender: 'card', amount: 10000 }] });
    const ledger = async (as: typeof shop.owner) =>
      (
        await query<{ items: { id: string; type_code: number; channel: string }[] }>(db(), as, 'list_sales_documents', shop.shopId, {
          branch_id: shop.branchId,
        })
      ).data.items.map((d) => [d.id, d.type_code, d.channel]);
    expect(await ledger(cashier.caller)).toEqual([
      [ret.data.credit_note.id, 381, 'pos'],
      [sale.data.document.id, 388, 'pos'],
    ]);
    expect(await ledger(manager.caller)).toEqual([
      [byCard.data.credit_note.id, 381, 'pos'],
      [ret.data.credit_note.id, 381, 'pos'],
      [sale.data.document.id, 388, 'pos'],
    ]);
    await expectError(query(db(), cashier.caller, 'get_document', shop.shopId, { document_id: byCard.data.credit_note.id }), 'not_found');
    // The shift's sales: its invoices only.
    const shifts = await query<{ items: { id: string; sales: number }[] }>(db(), manager.caller, 'list_shifts', shop.shopId, {});
    expect(shifts.data.items.find((s) => s.id === t.shiftId)?.sales).toBe(20000);
  });
});
