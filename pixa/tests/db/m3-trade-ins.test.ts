// M3: buying used devices from customers, and refurbishing them (contracts
// 3.9, M3). The seller by the number of an ID, never an image of it
// (invariant 15); the offer from the price table less its deductions; the
// purchase on its own (cash from the shift, store credit, a transfer) or as
// part of a sale, where its credit pays first and what is left is the
// seller's; the device comes in used at the price paid, as itself when the
// shop sold it before, and its history shows it. The parallel cases are in
// concurrency.test.ts.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addBranch, addMember, command, expectError, newShop, plus, query, setClock, uuid, type Member, type Shop } from './fixtures.ts';
import { asUser, setupTestDb, type Caller } from './harness.ts';
import { average, badLuhn, imei, item, level, phone, receive, receiveDevices, type UnitSummary } from './inventory-fixtures.ts';
import { assessedTradeIn, CLEAR_CHECKS, createReturn, customer, DECLARED, lineIds, nationalId, pendingFile } from './m3-fixtures.ts';
import { sell, shiftCash, till, unitStatus } from './sales-fixtures.ts';

const db = setupTestDb();

const count = async (sql: string, params: unknown[]) => (await db().sql<{ n: number }>(sql, params))[0]?.n;

/** A shop (not registered for VAT) with an iPhone variant (sold at 3,499.00) and chargers (10 at 15.00, sold at 100.00). */
async function stocked(shop?: Shop) {
  const s = shop ?? (await newShop(db()));
  const iphone = (await phone(db(), s)).variantIds[0] ?? '';
  const charger = (await item(db(), s, { price: 10000 })).variantIds[0] ?? '';
  await receive(db(), s, [{ variant_id: charger, qty: 10, unit_cost: 1500 }]);
  return { shop: s, iphone, charger };
}

type Accepted = { unit: UnitSummary; purchase_no: string; paid: number };
type TradeInView = {
  trade_in: {
    status: string;
    offer: number | null;
    agreed_price: number | null;
    matrix_price: number | null;
    payout_method: string | null;
    payout_reference: string | null;
    purchase_no: string | null;
    sale_id: string | null;
    existing_unit_id: string | null;
    needs_refurbishment: boolean | null;
    version: number;
  };
  seller: { customer_id: string; name: string | null; id_type: string; id_number: string };
  checks: Json;
  photos: string[];
  signature_id: string | null;
  unit_id: string | null;
};
type Lifeline = { type: string; cost_delta: number | null; document: { type: string; id: string; no: string } | null }[];

const view = async (shop: Shop, tradeInId: string, as?: Caller) =>
  (await query<TradeInView>(db(), as ?? shop.owner, 'get_trade_in', shop.shopId, { trade_in_id: tradeInId })).data;

const lifeline = async (shop: Shop, unitId: string, as?: Caller) =>
  (await query<{ lifeline: Lifeline }>(db(), as ?? shop.owner, 'get_unit', shop.shopId, { unit_id: unitId })).data.lifeline;

/** accept_trade_in in the shop's first branch (or `branch`). */
function accept(shop: Shop, tradeInId: string, params: { [key: string]: Json }, options: { as?: Caller; branch?: string } = {}) {
  return command<Accepted>(db(), options.as ?? shop.owner, 'accept_trade_in', shop.shopId, {
    branch_id: options.branch ?? shop.branchId,
    trade_in_id: tradeInId,
    ...params,
  });
}

/** A member with a role made of these permissions (the built-in ones are in fixtures). */
async function custom(shop: Shop, permissions: string[]): Promise<Member> {
  const role = await command<{ role_id: string }>(db(), shop.owner, 'create_role', shop.shopId, {
    name: 'دور ' + uuid().slice(0, 8),
    permissions: permissions.map((key) => ({ key, mode: 'allow' })),
  });
  const userId = uuid();
  const [row] = await db().sql<{ id: string }>(
    `insert into app.memberships (shop_id, user_id, role_id, display_name, all_branches, active)
     values ($1, $2, $3, 'مجدد', true, true) returning id`,
    [shop.shopId, userId, role.data.role_id],
  );
  return { memberId: row?.id ?? '', userId, caller: asUser(userId, 'مجدد') };
}

describe('the price table and the quote', () => {
  it('set_trade_in_prices per variant and grade; the quote takes off a weak battery and each missing accessory', async () => {
    const { shop, iphone, charger } = await stocked();
    const cashier = await addMember(db(), shop, 'cashier');
    const accountant = await addMember(db(), shop, 'accountant');
    const prices = (rows: Json[], extra: { [key: string]: Json } = {}, as?: Caller) =>
      command<{ rows: number }>(db(), as ?? shop.owner, 'set_trade_in_prices', shop.shopId, { rows, ...extra });
    const a = { variant_id: iphone, grade: 'A', price: 200000 };
    expect((await prices([a, { variant_id: iphone, grade: 'B', price: 150000 }])).data).toEqual({ rows: 2 });
    await expectError(prices([a], {}, cashier.caller), 'permission_denied', { perm: 'trade_in.prices' });
    await expectError(prices([{ ...a, price: 10000001 }]), 'amount_out_of_range', { field: 'rows[0].price', max: 10000000 });
    await expectError(prices([{ ...a, variant_id: charger }]), 'not_found', { entity: 'variant', field: 'rows[0].variant_id' });
    await expectError(prices([a, { ...a, price: 1 }]), 'validation_failed', { field: 'rows[1].grade', rule: 'duplicate' });
    await expectError(prices([]), 'validation_failed', { field: 'rows' });

    type Quote = { matrix_price: number | null; deductions: { reason: string; amount: number }[]; suggested: number | null };
    const quote = async (params: { [key: string]: Json }, as?: Caller) =>
      (await query<Quote>(db(), as ?? cashier.caller, 'get_trade_in_quote', shop.shopId, { variant_id: iphone, ...params })).data;
    expect(await quote({ grade: 'A', battery_health_pct: 80 })).toEqual({ matrix_price: 200000, deductions: [], suggested: 200000 });
    // 10% for a battery under 80%; 2% for each accessory missing, the same one counted once.
    expect(await quote({ grade: 'A', battery_health_pct: 79, missing_accessories: ['الشاحن', 'العلبة', ' الشاحن '] })).toEqual({
      matrix_price: 200000,
      deductions: [
        { reason: 'battery', amount: 20000 },
        { reason: 'missing_accessories', amount: 8000 },
      ],
      suggested: 172000,
    });
    // Five at most.
    expect((await quote({ grade: 'B', missing_accessories: ['1', '2', '3', '4', '5', '6', '7'] })).deductions).toEqual([
      { reason: 'missing_accessories', amount: 15000 },
    ]);
    expect(await quote({ grade: 'C' })).toEqual({ matrix_price: null, deductions: [], suggested: null });
    await expectError(quote({ grade: 'A', variant_id: charger }), 'not_found', { entity: 'variant' });
    await expectError(quote({ grade: 'A', battery_health_pct: 101 }), 'validation_failed', { field: 'battery_health_pct' });
    await expectError(quote({ grade: 'A', missing_accessories: 'الشاحن' }), 'validation_failed', { field: 'missing_accessories' });
    await expectError(quote({ grade: 'A' }, accountant.caller), 'permission_denied', { perm: 'trade_in.create' });

    // replace_all: the table is what is sent, nothing else.
    expect((await prices([{ variant_id: iphone, grade: 'B', price: 140000 }], { replace_all: true })).data.rows).toBe(1);
    expect((await quote({ grade: 'A' })).matrix_price).toBeNull();
    expect((await quote({ grade: 'B' })).matrix_price).toBe(140000);
    expect((await prices([], { replace_all: true })).data.rows).toBe(0);
    expect((await quote({ grade: 'B' })).matrix_price).toBeNull();
  });
});

describe('start_trade_in', () => {
  it('the seller by the type and number of an ID, never an image of it', async () => {
    const { shop, iphone } = await stocked();
    const { customerId } = await customer(db(), shop);
    const start = (params: { [key: string]: Json }) =>
      command<{ trade_in_id: string; trade_in_no: string; existing_unit_id: string | null }>(db(), shop.owner, 'start_trade_in', shop.shopId, {
        branch_id: shop.branchId,
        seller_customer_id: customerId,
        seller_id: { type: 'national_id', number: '1012345678' },
        device: { imei1: imei(), variant_id: iphone },
        ...params,
      });
    await expectError(start({ seller_id: null }), 'seller_id_required', { field: 'seller_id' });
    await expectError(start({ seller_id: { type: 'national_id' } }), 'seller_id_required', { field: 'seller_id.number' });
    await expectError(start({ seller_id: { number: '1012345678' } }), 'seller_id_required', { field: 'seller_id.type' });
    for (const key of ['image', 'photo_id', 'front', 'scan_attachment_id']) {
      await expectError(start({ seller_id: { type: 'national_id', number: '1012345678', [key]: 'x' } }), 'id_image_forbidden', {
        field: `seller_id.${key}`,
      });
    }
    await expectError(start({ seller_id: { type: 'iqama', number: '1012345678' } }), 'validation_failed', {
      field: 'seller_id.number',
      rule: 'format',
    });
    await expectError(start({ seller_id: { type: 'national_id', number: '101234567' } }), 'validation_failed', {
      field: 'seller_id.number',
    });
    // The number as typed: Arabic digits, spaces, dashes, lower case.
    const typed: [Json, string][] = [
      [{ type: 'national_id', number: '١٠١٢٣٤٥٦٧٨' }, '1012345678'],
      [{ type: 'iqama', number: '2 012-345 678' }, '2012345678'],
      [{ type: 'passport', number: 'p 1234-567' }, 'P1234567'],
    ];
    for (const [sellerId, number] of typed) {
      const res = await start({ seller_id: sellerId });
      expect(res.data.trade_in_no).toMatch(/^TI-\d+$/);
      expect(await count('select count(*)::int as n from app.trade_ins where id = $1 and seller_id_number = $2', [res.data.trade_in_id, number])).toBe(1);
    }
    // No file of a trade-in may be an ID: only photos, evidence and the seller's signature.
    for (const kind of ['document', 'id_document']) {
      await expectError(pendingFile(db(), shop, 'trade_in', { kind }), 'id_image_forbidden');
    }
    const photo = await pendingFile(db(), shop, 'trade_in');
    const withPhoto = await start({ photo_attachment_ids: [photo] });
    expect((await view(shop, withPhoto.data.trade_in_id)).photos).toEqual([photo]);
    await expectError(start({ photo_attachment_ids: [photo] }), 'not_found', { entity: 'attachment' });
    // The table has no column an image could go in.
    const columns = await db().sql<{ name: string }>(
      `select column_name as name from information_schema.columns where table_schema = 'app' and table_name = 'trade_ins'`,
    );
    expect(columns.filter((c) => /image|photo|scan|picture|file/.test(c.name))).toEqual([]);
  });

  it('the device by its codes: one the shop holds is not bought; one it sold comes back as itself', async () => {
    const { shop, iphone } = await stocked();
    const { customerId } = await customer(db(), shop);
    const start = (device: Json) =>
      command<{ trade_in_id: string; existing_unit_id: string | null }>(db(), shop.owner, 'start_trade_in', shop.shopId, {
        branch_id: shop.branchId,
        seller_customer_id: customerId,
        seller_id: { type: 'national_id', number: nationalId() },
        device,
      });
    await expectError(start({}), 'validation_failed', { field: 'device.imei1', rule: 'required' });
    await expectError(start({ imei1: badLuhn(imei()) }), 'imei_invalid', { field: 'device.imei1' });
    await expectError(start({ imei1: imei(), imei2: badLuhn(imei()) }), 'imei_invalid', { field: 'device.imei2' });
    await expectError(start({ imei2: imei() }), 'validation_failed', { field: 'device.imei1', rule: 'required' });
    await expectError(start({ imei1: imei(), variant_id: uuid() }), 'not_found', { entity: 'variant', field: 'device.variant_id' });
    // An old phone known by its description alone.
    expect((await start({ description: 'جوال قديم بلا ملصق' })).data.existing_unit_id).toBeNull();

    const held = await receiveDevices(db(), shop, iphone, 2);
    await expectError(start({ imei1: held.imeis[0] ?? '' }), 'unit_not_available', { status: 'in_stock', unit_id: held.unitIds[0] });
    const t = await till(db(), shop);
    await sell(db(), shop, t, [{ unit_id: held.unitIds[1] ?? '', qty: 1 }], { extra: { customer_id: customerId } });
    const back = await start({ imei1: held.imeis[1] ?? '' });
    expect(back.data.existing_unit_id).toBe(held.unitIds[1]);
    await expectError(start({ imei1: held.imeis[1] ?? '', variant_id: (await phone(db(), shop, { name: 'Galaxy S24' })).variantIds[0] ?? '' }), 'validation_failed', {
      field: 'device.variant_id',
      rule: 'mismatch',
    });
  });
});

describe('assess_trade_in', () => {
  it('the checks, the grade and the offer: a locked or reported device is not bought; the version guards it', async () => {
    const { shop, iphone } = await stocked();
    await command(db(), shop.owner, 'set_trade_in_prices', shop.shopId, { rows: [{ variant_id: iphone, grade: 'A', price: 200000 }] });
    const { customerId } = await customer(db(), shop);
    const started = await command<{ trade_in_id: string }>(db(), shop.owner, 'start_trade_in', shop.shopId, {
      branch_id: shop.branchId,
      seller_customer_id: customerId,
      seller_id: { type: 'national_id', number: nationalId() },
      device: { imei1: imei() },
    });
    const id = started.data.trade_in_id;
    const assess = (params: { [key: string]: Json }) =>
      command<{ status: string; offer: number; matrix_price: number | null }>(db(), shop.owner, 'assess_trade_in', shop.shopId, {
        branch_id: shop.branchId,
        trade_in_id: id,
        version: 1,
        variant_id: iphone,
        grade: 'A',
        battery_health_pct: 75,
        checks: CLEAR_CHECKS,
        needs_refurbishment: false,
        declarations: DECLARED,
        ...params,
      });
    await expectError(assess({ checks: { ...CLEAR_CHECKS, find_my_off: false, blocklist: 'flagged' } }), 'device_lock_active', {
      checks: ['find_my_off', 'blocklist'],
    });
    await expectError(assess({ checks: { ...CLEAR_CHECKS, frp_off: false, mdm_free: false } }), 'device_lock_active', {
      checks: ['frp_off', 'mdm_free'],
    });
    await expectError(assess({ declarations: { ownership: false, data_erased: true } }), 'ownership_declaration_required', {
      field: 'declarations.ownership',
    });
    await expectError(assess({ version: 2 }), 'version_conflict', { entity: 'trade_in', version: 1 });
    await expectError(assess({ offer: 10000001 }), 'amount_out_of_range', { field: 'offer' });
    await expectError(assess({ accessories: [''] }), 'validation_failed', { field: 'accessories[0]' });
    // A carrier lock and an unknown blocklist are not locks; the offer defaults to the table's, less the battery.
    const first = await assess({ checks: { ...CLEAR_CHECKS, carrier_unlocked: false, blocklist: 'unknown' }, accessories: ['العلبة'] });
    expect(first.data).toEqual({ status: 'assessed', offer: 180000, matrix_price: 200000 });
    // Again, at its new version, with the offer agreed at the counter.
    expect((await assess({ version: 2, offer: 170000, needs_refurbishment: true })).data).toEqual({
      status: 'assessed',
      offer: 170000,
      matrix_price: 200000,
    });
    const seen = await view(shop, id);
    expect(seen.trade_in).toMatchObject({ status: 'assessed', offer: 170000, matrix_price: 200000, needs_refurbishment: true, version: 3 });
    // No price in the table and none given: someone must name it.
    await expectError(assess({ version: 3, grade: 'C' }), 'validation_failed', { field: 'offer', rule: 'required' });

    const technician = await addMember(db(), shop, 'technician');
    await expectError(
      command(db(), technician.caller, 'cancel_trade_in', shop.shopId, { branch_id: shop.branchId, trade_in_id: id }),
      'reason_required',
    );
    await command(db(), technician.caller, 'cancel_trade_in', shop.shopId, { branch_id: shop.branchId, trade_in_id: id, reason: 'غيّر رأيه' });
    await expectError(assess({ version: 4 }), 'state_conflict', { entity: 'trade_in', state: 'canceled' });
    await expectError(accept(shop, id, { payout: { method: 'store_credit' } }), 'state_conflict', { state: 'canceled' });
    expect((await view(shop, id)).trade_in.status).toBe('canceled');
  });
});

describe('accept_trade_in', () => {
  it('cash from the shift: the device comes in used at the price paid, and its history shows where from', async () => {
    const { shop, iphone } = await stocked();
    const t = await till(db(), shop, { float: 200000 });
    const ti = await assessedTradeIn(db(), shop, iphone, { offer: 120000 });
    const drawer = await shiftCash(db(), t.shiftId);
    const cash = (params: { [key: string]: Json } = {}) => accept(shop, ti.tradeInId, { payout: { method: 'cash' }, shift_id: t.shiftId, ...params });
    await expectError(cash({ shift_id: null }), 'shift_required', { field: 'shift_id' });
    await expectError(cash({ agreed_price: drawer + 1 }), 'cash_exceeds_drawer');
    await expectError(cash({ payout: { method: 'cash', reference: 'TRX-1' } }), 'validation_failed', { field: 'payout.reference', rule: 'unexpected' });
    await expectError(cash({ payout: { method: 'bank_transfer' } }), 'validation_failed', { field: 'payout.reference', rule: 'required' });
    await expectError(cash({ agreed_price: 10000001 }), 'amount_out_of_range', { field: 'agreed_price' });

    const res = await cash({ agreed_price: 110000 });
    expect(res.data).toMatchObject({
      paid: 110000,
      unit: { imei1: ti.imei, variant_id: iphone, condition: 'used', grade: 'A', status: 'in_stock', branch_id: shop.branchId, cost: 110000 },
    });
    expect(res.data.purchase_no).toMatch(/^PV-\d+$/);
    expect(await shiftCash(db(), t.shiftId)).toBe(drawer - 110000);
    expect(
      await count(`select count(*)::int as n from app.cash_movements where trade_in_id = $1 and type = 'trade_in_payout' and amount = 110000`, [
        ti.tradeInId,
      ]),
    ).toBe(1);
    // A purchase voucher, not a tax document.
    expect(await count('select count(*)::int as n from app.tax_documents where shop_id = $1', [shop.shopId])).toBe(0);
    expect(await level(db(), iphone, shop.branchId)).toMatchObject({ on_hand: 1 });
    // A used device's own cost: the price paid, no input VAT.
    expect(await count('select count(*)::int as n from app.unit_costs where unit_id = $1 and specific_cost = 110000', [res.data.unit.id])).toBe(1);
    expect((await view(shop, ti.tradeInId)).trade_in).toMatchObject({
      status: 'completed',
      agreed_price: 110000,
      payout_method: 'cash',
      purchase_no: res.data.purchase_no,
    });
    await expectError(cash(), 'state_conflict', { entity: 'trade_in', state: 'completed' });

    // Its history: bought from a customer, at what it cost (cost.view only); then sold.
    const buyer = await customer(db(), shop);
    const sale = await sell(db(), shop, t, [{ unit_id: res.data.unit.id, qty: 1 }], { extra: { customer_id: buyer.customerId } });
    expect((await lifeline(shop, res.data.unit.id)).map((e) => [e.type, e.cost_delta, e.document?.no ?? null])).toEqual([
      ['bought_from_customer', 110000, res.data.purchase_no],
      ['sold', null, expect.any(String)],
    ]);
    const cashier = await addMember(db(), shop, 'cashier');
    expect((await lifeline(shop, res.data.unit.id, cashier.caller)).map((e) => e.cost_delta)).toEqual([null, null]);
    expect(sale.data.lines[0]?.unit_id).toBe(res.data.unit.id);
  });

  it('store credit for the seller, or a transfer the shop makes and records', async () => {
    const { shop, iphone, charger } = await stocked();
    const credit = await assessedTradeIn(db(), shop, iphone, { offer: 90000 });
    const paid = await accept(shop, credit.tradeInId, { payout: { method: 'store_credit' } });
    expect(paid.data.paid).toBe(90000);
    const file = await query<{ store_credit: { balance: number; ledger: { delta: number; reason: string; trade_in_no: string }[] } }>(
      db(),
      shop.owner,
      'get_customer',
      shop.shopId,
      { customer_id: credit.customerId },
    );
    expect(file.data.store_credit).toEqual({
      balance: 90000,
      ledger: [expect.objectContaining({ delta: 90000, reason: 'trade_in', trade_in_no: paid.data.purchase_no })],
    });
    // The credit then pays part of a sale: price_cart plans it, for the customer only.
    const t = await till(db(), shop);
    const planned = await query<{ payment: { payments: { tender: string; amount: number }[]; remaining: number } }>(
      db(),
      shop.owner,
      'price_cart',
      shop.shopId,
      {
        branch_id: shop.branchId,
        lines: [{ variant_id: charger, qty: 1 }],
        customer_id: credit.customerId,
        payments: [{ tender: 'store_credit' }],
      },
    );
    expect(planned.data.payment).toMatchObject({ payments: [{ tender: 'store_credit', amount: 10000 }], remaining: 0 });
    await expectError(
      query(db(), shop.owner, 'price_cart', shop.shopId, {
        branch_id: shop.branchId,
        lines: [{ variant_id: charger, qty: 1 }],
        payments: [{ tender: 'cash', amount: 100 }, { tender: 'store_credit' }],
      }),
      'customer_required',
      { field: 'payments[1].tender' },
    );
    const sale = await sell(db(), shop, t, [{ variant_id: charger, qty: 1 }], {
      payments: [{ tender: 'store_credit', amount: 10000 }],
      extra: { customer_id: credit.customerId },
    });
    expect(sale.data.document.totals.amount_due).toBe(10000);

    const transfer = await assessedTradeIn(db(), shop, iphone, { offer: 50000 });
    await accept(shop, transfer.tradeInId, { payout: { method: 'bank_transfer', reference: 'TRX-2027-001' } });
    expect((await view(shop, transfer.tradeInId)).trade_in).toMatchObject({ payout_method: 'bank_transfer', payout_reference: 'TRX-2027-001' });
    expect(await count('select count(*)::int as n from app.cash_movements where trade_in_id = $1', [transfer.tradeInId])).toBe(0);
    expect(await count('select count(*)::int as n from app.store_credit_ledger where trade_in_id = $1', [transfer.tradeInId])).toBe(0);
  });

  it("above the accepter's limit, an approval; a technician does not buy", async () => {
    const { shop, iphone } = await stocked();
    const cashier = await addMember(db(), shop, 'cashier');
    const technician = await addMember(db(), shop, 'technician');
    const manager = await addMember(db(), shop, 'manager', { pin: '2468' });
    const t = await till(db(), shop, { as: cashier.caller, float: 500000 });
    const as = { as: cashier.caller };
    const atLimit = await assessedTradeIn(db(), shop, iphone, { offer: 100000, as: cashier.caller });
    await accept(shop, atLimit.tradeInId, { payout: { method: 'cash' }, shift_id: t.shiftId }, as);
    const over = await assessedTradeIn(db(), shop, iphone, { offer: 150000, as: cashier.caller });
    await expectError(accept(shop, over.tradeInId, { payout: { method: 'cash' }, shift_id: t.shiftId }, as), 'approval_required', {
      perm: 'trade_in.accept',
      limit: 100000,
      requested: 150000,
    });
    // Agreed lower, within the limit.
    const lower = await assessedTradeIn(db(), shop, iphone, { offer: 150000, as: cashier.caller });
    await accept(shop, lower.tradeInId, { payout: { method: 'cash' }, shift_id: t.shiftId, agreed_price: 95000 }, as);
    await expectError(
      accept(shop, over.tradeInId, { payout: { method: 'cash' }, shift_id: t.shiftId, approval: { approver_member_id: manager.memberId, pin: '0000' } }, as),
      'approval_invalid',
    );
    const approved = await accept(
      shop,
      over.tradeInId,
      { payout: { method: 'cash' }, shift_id: t.shiftId, approval: { approver_member_id: manager.memberId, pin: '2468' } },
      as,
    );
    expect(approved.data.paid).toBe(150000);
    const tech = await assessedTradeIn(db(), shop, iphone, { offer: 1000, as: technician.caller });
    await expectError(accept(shop, tech.tradeInId, { payout: { method: 'store_credit' } }, { as: technician.caller }), 'permission_denied', {
      perm: 'trade_in.accept',
    });
  });
});

describe('a trade-in pays part of a sale', () => {
  it('its credit pays first; price_cart says what is left to pay; the device comes in, the trade-in completes with the sale', async () => {
    const { shop, iphone } = await stocked();
    await receiveDevices(db(), shop, iphone, 1);
    const t = await till(db(), shop);
    const ti = await assessedTradeIn(db(), shop, iphone, { offer: 100000 });
    const other = await customer(db(), shop);
    const cart = { lines: [{ variant_id: iphone, qty: 1 }] };
    type Priced = {
      totals: { amount_due: number };
      trade_in_credit: number;
      trade_in_applied: number;
      trade_in_surplus: number;
      to_pay: number;
      approvals_needed: Json[];
      payment: { payments: { tender: string; due: number; amount: number }[]; paid: number; remaining: number; over: number };
    };
    const price = async (params: { [key: string]: Json }, as?: Caller) =>
      (await query<Priced>(db(), as ?? shop.owner, 'price_cart', shop.shopId, { branch_id: shop.branchId, ...cart, ...params })).data;
    expect(await price({ customer_id: ti.customerId, trade_in_ids: [ti.tradeInId], payments: [{ tender: 'card' }] })).toMatchObject({
      totals: { amount_due: 349900 },
      trade_in_credit: 100000,
      trade_in_applied: 100000,
      trade_in_surplus: 0,
      to_pay: 249900,
      approvals_needed: [],
      // The tenders pay what the trade-in leaves.
      payment: { payments: [{ tender: 'card', due: 249900, amount: 249900 }], paid: 249900, remaining: 0, over: 0 },
    });
    await expectError(price({ trade_in_ids: [ti.tradeInId] }), 'customer_required', { field: 'trade_in_ids' });
    await expectError(price({ customer_id: other.customerId, trade_in_ids: [ti.tradeInId] }), 'validation_failed', {
      field: 'trade_in_ids',
      rule: 'mismatch',
    });
    await expectError(price({ customer_id: ti.customerId, trade_in_ids: [uuid()] }), 'not_found', { entity: 'trade_in' });
    // Over a cashier's limit, the screen knows an approval is coming.
    const cashier = await addMember(db(), shop, 'cashier');
    const big = await assessedTradeIn(db(), shop, iphone, { offer: 150000 });
    expect((await price({ customer_id: big.customerId, trade_in_ids: [big.tradeInId] }, cashier.caller)).approvals_needed).toEqual([
      { perm: 'trade_in.accept', limit: 100000, requested: 150000 },
    ]);

    const extra = { customer_id: ti.customerId, trade_in_ids: [ti.tradeInId] };
    await expectError(sell(db(), shop, t, cart.lines, { payments: [{ tender: 'cash', amount: 249899 }], extra }), 'payments_mismatch', {
      remaining: 1,
    });
    await expectError(sell(db(), shop, t, cart.lines, { payments: [{ tender: 'cash', amount: 249900 }], extra: { trade_in_ids: [ti.tradeInId] } }), 'customer_required', {
      field: 'trade_in_ids',
    });
    const sale = await sell(db(), shop, t, cart.lines, { payments: [{ tender: 'cash', amount: 249900 }], extra });
    expect(sale.data).toMatchObject({ document: { totals: { amount_due: 349900 } }, trade_in_surplus_paid: 0 });
    expect(await shiftCash(db(), t.shiftId)).toBe(249900);
    const doc = await query<{ payments: { tender: string; amount: number; direction: string }[]; customer: { id: string } }>(
      db(),
      shop.owner,
      'get_document',
      shop.shopId,
      { document_id: sale.data.document.id },
    );
    expect(doc.data.payments.map((p) => [p.tender, p.amount, p.direction]).sort()).toEqual([
      ['cash', 249900, 'in'],
      ['trade_in', 100000, 'in'],
    ]);
    expect(doc.data.customer).toMatchObject({ id: ti.customerId });
    const done = await view(shop, ti.tradeInId);
    expect(done.trade_in).toMatchObject({ status: 'completed', payout_method: 'sale', sale_id: sale.data.sale_id, agreed_price: 100000 });
    expect(await unitStatus(db(), done.unit_id ?? '')).toBe('in_stock');
    expect((await lifeline(shop, done.unit_id ?? '')).map((e) => e.type)).toEqual(['bought_from_customer']);
    // Once only.
    await expectError(sell(db(), shop, t, [{ variant_id: iphone, qty: 1 }], { payments: [], extra }), 'state_conflict', {
      entity: 'trade_in',
      state: 'completed',
    });
    // The day counts the sale whole: the trade-in is a tender.
    const today = await query<{ sales: { count: number; amount: number } }>(db(), shop.owner, 'get_today', shop.shopId, { branch_id: shop.branchId });
    expect(today.data.sales).toMatchObject({ count: 1, amount: 349900 });
  });

  it("what is left of its credit is the seller's: cash from the drawer, or store credit", async () => {
    const { shop, iphone, charger } = await stocked();
    const t = await till(db(), shop, { float: 100000 });
    const before = await shiftCash(db(), t.shiftId);
    const one = [{ variant_id: charger, qty: 1 }];
    const ti = await assessedTradeIn(db(), shop, iphone, { offer: 50000 });
    const extra = { customer_id: ti.customerId, trade_in_ids: [ti.tradeInId] };
    await expectError(sell(db(), shop, t, one, { payments: [], extra }), 'validation_failed', { field: 'trade_in_surplus', rule: 'required' });
    await expectError(sell(db(), shop, t, one, { payments: [{ tender: 'cash', amount: 1 }], extra: { ...extra, trade_in_surplus: 'cash' } }), 'payments_mismatch', {
      remaining: -1,
    });
    const inCash = await sell(db(), shop, t, one, { payments: [], extra: { ...extra, trade_in_surplus: 'cash' } });
    expect(inCash.data.trade_in_surplus_paid).toBe(40000);
    expect(await shiftCash(db(), t.shiftId)).toBe(before - 40000);

    const second = await assessedTradeIn(db(), shop, iphone, { offer: 30000 });
    const asCredit = await sell(db(), shop, t, one, {
      payments: [],
      extra: { customer_id: second.customerId, trade_in_ids: [second.tradeInId], trade_in_surplus: 'store_credit' },
    });
    expect(asCredit.data.trade_in_surplus_paid).toBe(20000);
    expect(await shiftCash(db(), t.shiftId)).toBe(before - 40000);
    const ledger = await db().sql<{ delta: number; reason: string }>(
      'select delta::int, reason from app.store_credit_ledger where customer_id = $1',
      [second.customerId],
    );
    expect(ledger).toEqual([{ delta: 20000, reason: 'trade_in_surplus' }]);
    // A surplus in cash needs the cash in the drawer.
    const empty = await till(db(), shop);
    const third = await assessedTradeIn(db(), shop, iphone, { offer: 30000 });
    await expectError(
      sell(db(), shop, empty, one, { payments: [], extra: { customer_id: third.customerId, trade_in_ids: [third.tradeInId], trade_in_surplus: 'cash' } }),
      'cash_exceeds_drawer',
    );
  });
});

describe('the device the shop sold comes back as itself (3.9)', () => {
  it('its sale ends, its warranty is voided, its history goes on: received, sold, bought back, sold again', async () => {
    const { shop, iphone } = await stocked();
    const devices = await receiveDevices(db(), shop, iphone, 1);
    const unit = devices.unitIds[0] ?? '';
    const t = await till(db(), shop);
    const first = await customer(db(), shop);
    const sale = await sell(db(), shop, t, [{ unit_id: unit, qty: 1 }], { extra: { customer_id: first.customerId } });
    const ti = await assessedTradeIn(db(), shop, iphone, { customerId: first.customerId, imei: devices.imeis[0] ?? '', offer: 200000 });
    expect(ti.existingUnitId).toBe(unit);
    const bought = await accept(shop, ti.tradeInId, { payout: { method: 'store_credit' } });
    expect(bought.data.unit).toMatchObject({ id: unit, condition: 'used', status: 'in_stock', cost: 200000 });
    const [ended] = await db().sql<{ ended_by: string; returned: boolean }>(
      'select ended_by, returned_at is not null as returned from app.unit_sales where unit_id = $1',
      [unit],
    );
    expect(ended).toEqual({ ended_by: 'trade_in', returned: true });
    const [warranty] = await db().sql<{ void_reason: string }>('select void_reason from app.warranties where unit_id = $1', [unit]);
    expect(warranty?.void_reason).toBe('trade_in');
    const firstFile = await query<{ devices: Json[] }>(db(), shop.owner, 'get_customer', shop.shopId, { customer_id: first.customerId });
    expect(firstFile.data.devices).toEqual([]);
    // Returned no more: it is not theirs to return.
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    await expectError(
      createReturn(db(), shop, {
        document_id: sale.data.document.id,
        lines: [{ line_id: line, qty: 1, imei: devices.imeis[0] ?? '', disposition: 'restock' }],
        refunds: [{ tender: 'cash', amount: 349900 }],
        shift_id: t.shiftId,
      }),
      'return_qty_exceeds',
    );

    const second = await customer(db(), shop);
    const resold = await sell(db(), shop, t, [{ unit_id: unit, qty: 1 }], { extra: { customer_id: second.customerId } });
    expect((await lifeline(shop, unit)).map((e) => e.type)).toEqual(['received', 'sold', 'bought_from_customer', 'sold']);
    const check = await query<{ items: { document_id: string; active: boolean }[] }>(db(), shop.owner, 'check_warranty', shop.shopId, {
      imei: devices.imeis[0] ?? '',
    });
    expect(check.data.items).toEqual([
      expect.objectContaining({ document_id: resold.data.document.id, active: true }),
      expect.objectContaining({ document_id: sale.data.document.id, active: false }),
    ]);
  });
});

describe('the seller and the lists', () => {
  it('get_trade_in shows the ID number whole to who may buy, its last four to the rest; each branch sees its own', async () => {
    const { shop, iphone } = await stocked();
    const b2 = await addBranch(db(), shop, 'B02');
    const technician = await addMember(db(), shop, 'technician');
    const cashier = await addMember(db(), shop, 'cashier');
    const otherTech = await addMember(db(), shop, 'technician', { branches: [b2] });
    const manager = await addMember(db(), shop, 'manager');
    const { customerId } = await customer(db(), shop, { name: 'عميل الاستبدال' });
    const ti = await assessedTradeIn(db(), shop, iphone, { customerId });
    const [row] = await db().sql<{ n: string }>('select seller_id_number as n from app.trade_ins where id = $1', [ti.tradeInId]);
    const number = row?.n ?? '';
    for (const as of [shop.owner, cashier.caller, manager.caller]) {
      expect((await view(shop, ti.tradeInId, as)).seller).toEqual({ customer_id: customerId, name: 'عميل الاستبدال', id_type: 'national_id', id_number: number });
    }
    expect((await view(shop, ti.tradeInId, technician.caller)).seller.id_number).toBe('******' + number.slice(-4));
    await expectError(query(db(), otherTech.caller, 'get_trade_in', shop.shopId, { trade_in_id: ti.tradeInId }), 'not_found', {
      entity: 'trade_in',
    });

    const there = await assessedTradeIn(db(), shop, iphone, { branch: b2 });
    type Listed = { items: { id: string; status: string; seller_name: string | null; branch_id: string }[]; next_cursor: string | null };
    const list = async (as: Caller, params: { [key: string]: Json } = {}) =>
      (await query<Listed>(db(), as, 'list_trade_ins', shop.shopId, params)).data;
    expect((await list(technician.caller)).items.map((x) => x.id)).toEqual([ti.tradeInId]);
    expect((await list(otherTech.caller)).items.map((x) => x.id)).toEqual([there.tradeInId]);
    expect((await list(manager.caller)).items.map((x) => x.id)).toEqual([there.tradeInId, ti.tradeInId]);
    expect((await list(manager.caller, { branch_id: b2 })).items.map((x) => x.id)).toEqual([there.tradeInId]);
    expect((await list(manager.caller, { status: 'completed' })).items).toEqual([]);
    expect((await list(technician.caller)).items[0]).toMatchObject({ seller_name: 'عميل الاستبدال', status: 'assessed' });
    const page = await list(manager.caller, { page: { limit: 1 } });
    expect((await list(manager.caller, { page: { limit: 1, cursor: page.next_cursor } })).items.map((x) => x.id)).toEqual([ti.tradeInId]);
    await expectError(list(manager.caller, { from: '2027-01-02', to: '2027-01-01' }), 'validation_failed', { field: 'to' });
    const accountant = await addMember(db(), shop, 'accountant');
    await expectError(list(accountant.caller), 'permission_denied', { perm: 'trade_in.create' });
  });
});

describe('refurbishment', () => {
  it('a trade-in that needs it goes straight in; the parts leave stock at their average and add to its cost', async () => {
    const { shop, iphone } = await stocked();
    const screen = (await item(db(), shop, { kind: 'part', name: 'شاشة آيفون 15', price: 60000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: screen, qty: 2, unit_cost: 25000 }]);
    const ti = await assessedTradeIn(db(), shop, iphone, { offer: 90000, needsRefurbishment: true, grade: 'C' });
    const bought = await accept(shop, ti.tradeInId, { payout: { method: 'store_credit' } });
    const unit = bought.data.unit.id;
    expect(bought.data.unit.status).toBe('in_repair');
    expect(await level(db(), iphone, shop.branchId)).toMatchObject({ on_hand: 0 });

    type Finished = { unit: UnitSummary; cost_added: number | null };
    const finish = (params: { [key: string]: Json }, as?: Caller) =>
      command<Finished>(db(), as ?? shop.owner, 'finish_refurbishment', shop.shopId, {
        branch_id: shop.branchId,
        unit_id: unit,
        grade: 'A',
        price: 249900,
        ...params,
      });
    await expectError(finish({ parts: [{ variant_id: screen, qty: 3 }] }), 'insufficient_stock');
    await expectError(finish({ parts: [{ variant_id: iphone, qty: 1 }] }), 'not_found', { entity: 'variant', field: 'parts[0].variant_id' });
    await expectError(finish({ parts: [{ variant_id: screen, qty: 1 }, { variant_id: screen, qty: 1 }] }), 'validation_failed', {
      field: 'parts[1].variant_id',
      rule: 'duplicate',
    });
    await expectError(finish({ price: 10000001 }), 'amount_out_of_range', { field: 'price' });
    const technician = await addMember(db(), shop, 'technician');
    await expectError(finish({}, technician.caller), 'permission_denied', { perm: 'inventory.adjust' });
    // Who may adjust stock without seeing cost finishes it without the cost.
    const refurbisher = await custom(shop, ['inventory.view', 'inventory.adjust']);
    const done = await finish({ parts: [{ variant_id: screen, qty: 1 }] }, refurbisher.caller);
    expect(done.data).toMatchObject({ unit: { id: unit, status: 'in_stock', condition: 'refurbished', grade: 'A', price: 249900 }, cost_added: null });
    expect(await level(db(), screen, shop.branchId)).toMatchObject({ on_hand: 1 });
    expect(await level(db(), iphone, shop.branchId)).toMatchObject({ on_hand: 1 });
    const [cost] = await db().sql<{ c: number }>('select specific_cost::int as c from app.unit_costs where unit_id = $1', [unit]);
    expect(cost?.c).toBe(115000);
    expect((await lifeline(shop, unit)).map((e) => [e.type, e.cost_delta])).toEqual([
      ['bought_from_customer', 90000],
      ['refurbished', 25000],
    ]);
    await expectError(finish({}), 'state_conflict', { entity: 'unit', state: 'in_stock' });
    // Back on sale.
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ unit_id: unit, qty: 1 }]);
    expect(sale.data.document.totals.amount_due).toBe(249900);
  });

  it('a used device in stock, or one a return brought back faulty; never a new one off the shelf; in its own branch', async () => {
    const { shop, iphone } = await stocked();
    const b2 = await addBranch(db(), shop, 'B02');
    const fresh = await receiveDevices(db(), shop, iphone, 2);
    const used = await receiveDevices(db(), shop, iphone, 1, { condition: 'used', cost: 150000, price: 199900 });
    const start = (unitId: string, branch?: string) =>
      command<{ unit: UnitSummary }>(db(), shop.owner, 'start_refurbishment', shop.shopId, {
        branch_id: branch ?? shop.branchId,
        unit_id: unitId,
        note: 'تغيير البطارية',
      });
    await expectError(start(fresh.unitIds[0] ?? ''), 'state_conflict', { entity: 'unit', state: 'in_stock' });
    await expectError(start(used.unitIds[0] ?? '', b2), 'unit_wrong_branch', { unit_id: used.unitIds[0] });
    await expectError(start(uuid()), 'not_found', { entity: 'unit' });
    expect((await start(used.unitIds[0] ?? '')).data.unit).toMatchObject({ status: 'in_repair' });
    await expectError(start(used.unitIds[0] ?? ''), 'state_conflict', { state: 'in_repair' });
    await command(db(), shop.owner, 'finish_refurbishment', shop.shopId, {
      branch_id: shop.branchId,
      unit_id: used.unitIds[0] ?? '',
      grade: 'B',
      price: 189900,
      condition: 'used',
    });
    expect(await unitStatus(db(), used.unitIds[0] ?? '')).toBe('in_stock');

    // A new device a customer returned faulty: repaired, it is sold refurbished, at its own cost.
    const t = await till(db(), shop);
    const sale = await sell(db(), shop, t, [{ unit_id: fresh.unitIds[1] ?? '', qty: 1 }]);
    const [line = ''] = await lineIds(db(), sale.data.document.id);
    await createReturn(db(), shop, {
      document_id: sale.data.document.id,
      lines: [{ line_id: line, qty: 1, imei: fresh.imeis[1] ?? '', disposition: 'faulty' }],
      refunds: [{ tender: 'cash', amount: 349900 }],
      shift_id: t.shiftId,
    });
    expect(await unitStatus(db(), fresh.unitIds[1] ?? '')).toBe('faulty');
    await start(fresh.unitIds[1] ?? '');
    const done = await command<{ unit: UnitSummary; cost_added: number }>(db(), shop.owner, 'finish_refurbishment', shop.shopId, {
      branch_id: shop.branchId,
      unit_id: fresh.unitIds[1] ?? '',
      grade: 'A',
      price: 299900,
    });
    expect(done.data).toMatchObject({ unit: { status: 'in_stock', condition: 'refurbished', cost: 300000 }, cost_added: 0 });
    // It left the pool of new devices at their average.
    expect(await average(db(), iphone)).toEqual({ avg_cost: 300000, qty_basis: 1 });
  });
});

describe('who may, and a lapsed plan', () => {
  it('trade_in.create starts and assesses; the feature is checked; read-only refuses every trade-in command', async () => {
    const { shop, iphone } = await stocked();
    const accountant = await addMember(db(), shop, 'accountant');
    const { customerId } = await customer(db(), shop);
    const params = {
      branch_id: shop.branchId,
      seller_customer_id: customerId,
      seller_id: { type: 'national_id', number: nationalId() },
      device: { imei1: imei(), variant_id: iphone },
    };
    await expectError(command(db(), accountant.caller, 'start_trade_in', shop.shopId, params), 'permission_denied', { perm: 'trade_in.create' });
    const ti = await assessedTradeIn(db(), shop, iphone, { customerId });
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    await expectError(command(db(), shop.owner, 'start_trade_in', shop.shopId, params), 'subscription_read_only');
    await expectError(accept(shop, ti.tradeInId, { payout: { method: 'store_credit' } }), 'subscription_read_only');
    await expectError(
      command(db(), shop.owner, 'cancel_trade_in', shop.shopId, { branch_id: shop.branchId, trade_in_id: ti.tradeInId, reason: 'x' }),
      'subscription_read_only',
    );
    // The reads go on.
    expect((await view(shop, ti.tradeInId)).trade_in.status).toBe('assessed');
    expect((await query<{ items: Json[] }>(db(), shop.owner, 'list_trade_ins', shop.shopId, {})).data.items).toHaveLength(1);
  });
});
