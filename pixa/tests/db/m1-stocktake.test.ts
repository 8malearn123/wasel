// M1, stocktakes and imports (docs/contracts.md 3.8 and section 4, M1).
// A stocktake records the difference, never a new quantity (invariant 3);
// only stocktake.apply applies it. Imports check every row and commit all
// or nothing.
import { describe, expect, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { addBranch, addMember, command, expectError, newShop, query, type Shop } from './fixtures.ts';
import type { Caller } from './harness.ts';
import { average, badLuhn, category, evidence, imei, item, level, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { setupTestDb } from './harness.ts';

const db = setupTestDb();

type Started = { stocktake_id: string; stocktake_no: string; expected_lines: number };

async function start(shop: Shop, as: Caller, scope: Json = { kind: 'all' }, extra: { [key: string]: Json } = {}): Promise<Started> {
  const res = await command<Started>(db(), as, 'start_stocktake', shop.shopId, { branch_id: shop.branchId, scope, ...extra });
  return res.data;
}

function record(shop: Shop, as: Caller, stocktakeId: string, input: { counts?: Json[]; scans?: Json[] }, branch = shop.branchId) {
  return command<{ counted_lines: number; unexpected: { imei: string | null; serial_no: string | null; unit_id: string | null }[] }>(
    db(),
    as,
    'record_stocktake_counts',
    shop.shopId,
    { branch_id: branch, stocktake_id: stocktakeId, ...input },
  );
}

function submit(shop: Shop, as: Caller, stocktakeId: string) {
  return command<{ variances: number; missing_units: number; unexpected_units: number }>(db(), as, 'submit_stocktake', shop.shopId, {
    branch_id: shop.branchId,
    stocktake_id: stocktakeId,
  });
}

function apply(shop: Shop, as: Caller, stocktakeId: string, resolutions: Json[]) {
  return command<{ adjustment_id: string; adjustment_no: string; movements: number; value_delta: number | null }>(
    db(),
    as,
    'apply_stocktake',
    shop.shopId,
    { branch_id: shop.branchId, stocktake_id: stocktakeId, resolutions },
  );
}

type Line = {
  id: string;
  variant_id: string;
  label: string;
  tracking: string;
  expected: number | null;
  counted: number | null;
  variance: number | null;
  missing_unit_ids: string[];
  found_unit_ids: string[];
  unexpected_imeis: string[];
  value_delta: number | null;
};
type Stocktake = {
  stocktake: { status: string; blind: boolean; unexpected: { imei: string | null; unit_id: string | null }[]; adjustment: { no: string } | null };
  lines: Line[];
};

async function read(shop: Shop, as: Caller, stocktakeId: string): Promise<Stocktake> {
  return (await query<Stocktake>(db(), as, 'get_stocktake', shop.shopId, { stocktake_id: stocktakeId })).data;
}

/** A shop with 20 chargers at 15.00 and 3 new phones at 3,000.00. */
async function stockedShop() {
  const shop = await newShop(db());
  const manager = await addMember(db(), shop, 'manager');
  const cashier = await addMember(db(), shop, 'cashier');
  const charger = (await item(db(), shop)).variantIds[0] ?? '';
  await receive(db(), shop, [{ variant_id: charger, qty: 20, unit_cost: 1500 }]);
  const phoneVariant = (await phone(db(), shop)).variantIds[0] ?? '';
  const { unitIds, imeis } = await receiveDevices(db(), shop, phoneVariant, 3, { cost: 300000 });
  return { shop, manager, cashier, charger, phoneVariant, unitIds, imeis };
}

describe('a blind stocktake', () => {
  it('counters count without seeing; the manager sees the differences and applies them', async () => {
    const { shop, manager, cashier, charger, phoneVariant, unitIds, imeis } = await stockedShop();
    const st = await start(shop, cashier.caller);
    expect(st).toMatchObject({ stocktake_no: 'ST-000001', expected_lines: 2 });

    const stranger = imei();
    const rec = await record(shop, cashier.caller, st.stocktake_id, {
      counts: [{ variant_id: charger, qty: 18 }],
      scans: [{ imei: imeis[0] ?? '' }, { imei: imeis[1] ?? '' }, { imei: imeis[1] ?? '' }, { imei: stranger }],
    });
    expect(rec.data).toEqual({ counted_lines: 2, unexpected: [{ imei: stranger, serial_no: null, unit_id: null }] });

    // While counting: the count so far, never what is expected.
    const counting = await read(shop, cashier.caller, st.stocktake_id);
    expect(counting.lines.map((l) => [l.label, l.expected, l.counted, l.variance])).toEqual([
      ['iPhone 15 · 128GB · أسود', null, 2, null],
      ['شاحن 20 واط', null, 18, null],
    ]);
    expect(counting.stocktake.unexpected).toEqual([{ imei: stranger, serial_no: null, unit_id: null }]);
    const managerView = await read(shop, manager.caller, st.stocktake_id);
    expect(managerView.lines.map((l) => l.expected)).toEqual([3, 20]);

    const sub = await submit(shop, cashier.caller, st.stocktake_id);
    expect(sub.data).toEqual({ variances: 2, missing_units: 1, unexpected_units: 1 });
    await expectError(record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: charger, qty: 20 }] }), 'state_conflict', {
      state: 'submitted',
    });

    // Still hidden from the counter; shown to the manager, with its value.
    const hidden = await read(shop, cashier.caller, st.stocktake_id);
    expect(hidden.lines.map((l) => [l.counted, l.expected, l.variance, l.missing_unit_ids, l.value_delta])).toEqual([
      [2, null, null, [], null],
      [18, null, null, [], null],
    ]);
    const shown = await read(shop, manager.caller, st.stocktake_id);
    expect(shown.lines.map((l) => [l.counted, l.expected, l.variance, l.missing_unit_ids, l.value_delta])).toEqual([
      [2, 3, -1, [unitIds[2]], -300000],
      [18, 20, -2, [], -3000],
    ]);
    const [phoneLine, chargerLine] = shown.lines as [Line, Line];

    // Only stocktake.apply applies, with a reason for every difference.
    await expectError(apply(shop, cashier.caller, st.stocktake_id, []), 'permission_denied', { perm: 'stocktake.apply' });
    await expectError(apply(shop, manager.caller, st.stocktake_id, []), 'adjustment_reason_required');
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [{ line_id: chargerLine.id, reason: 'damaged' }]),
      'adjustment_reason_required',
      { line_id: phoneLine.id },
    );
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [
        { line_id: chargerLine.id, reason: 'damaged' },
        { line_id: phoneLine.id, reason: 'lost' },
      ]),
      'evidence_required',
      { reason: 'lost' },
    );
    const file = await evidence(db(), shop, manager.caller);
    const applied = await apply(shop, manager.caller, st.stocktake_id, [
      { line_id: chargerLine.id, reason: 'damaged' },
      { line_id: phoneLine.id, reason: 'stolen', attachment_ids: [file] },
    ]);
    expect(applied.data).toMatchObject({ adjustment_no: 'ADJ-000001', movements: 2, value_delta: -303000 });

    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 18 });
    expect(await level(db(), phoneVariant, shop.branchId)).toMatchObject({ on_hand: 2 });
    expect(await average(db(), charger)).toEqual({ avg_cost: 1500, qty_basis: 18 });
    expect(await average(db(), phoneVariant)).toEqual({ avg_cost: 300000, qty_basis: 2 });
    const [missing] = await db().sql<{ status: string }>('select status from app.device_units where id = $1', [unitIds[2]]);
    expect(missing?.status).toBe('written_off');
    const moves = await db().sql<{ reason: string; qty: number }>(
      `select reason, qty from app.stock_movements where doc_id = $1 order by reason`,
      [applied.data.adjustment_id],
    );
    expect(moves).toEqual([
      { reason: 'damaged', qty: -2 },
      { reason: 'stolen', qty: -1 },
    ]);

    // Applied: everyone who counts sees the result, and it cannot change.
    const after = await read(shop, cashier.caller, st.stocktake_id);
    expect(after.stocktake).toMatchObject({ status: 'applied', adjustment: { no: 'ADJ-000001' } });
    expect(after.lines.map((l) => l.variance)).toEqual([-1, -2]);
    const listed = await query<{ items: { stocktake_no: string; status: string; variances: number }[] }>(
      db(),
      cashier.caller,
      'list_stocktakes',
      shop.shopId,
      { branch_id: shop.branchId },
    );
    expect(listed.data.items).toEqual([expect.objectContaining({ stocktake_no: 'ST-000001', status: 'applied', variances: 2 })]);
    await expectError(apply(shop, manager.caller, st.stocktake_id, []), 'state_conflict', { state: 'applied' });
    await expectError(
      command(db(), manager.caller, 'cancel_stocktake', shop.shopId, {
        branch_id: shop.branchId, stocktake_id: st.stocktake_id, reason: 'x',
      }),
      'state_conflict',
    );
  });

  it('a written-off device scanned is found, and comes back in stock', async () => {
    const shop = await newShop(db());
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const { unitIds, imeis } = await receiveDevices(db(), shop, v, 2);
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'lost', lines: [{ unit_id: unitIds[1] ?? '' }], attachment_ids: [await evidence(db(), shop)],
    });
    const st = await start(shop, shop.owner, { kind: 'variants', ids: [v] }, { blind: false });
    await record(shop, shop.owner, st.stocktake_id, { scans: imeis.map((i) => ({ imei: i })) });
    expect(await submit(shop, shop.owner, st.stocktake_id)).toMatchObject({
      data: { variances: 1, missing_units: 0, unexpected_units: 1 },
    });
    const [line] = (await read(shop, shop.owner, st.stocktake_id)).lines as [Line];
    expect(line).toMatchObject({ expected: 1, counted: 2, variance: 1, missing_unit_ids: [], found_unit_ids: [unitIds[1]] });
    await expectError(apply(shop, shop.owner, st.stocktake_id, [{ line_id: line.id, reason: 'lost' }]), 'validation_failed', {
      field: 'resolutions[0].reason',
      rule: 'sign',
    });
    const res = await apply(shop, shop.owner, st.stocktake_id, [{ line_id: line.id, reason: 'found' }]);
    expect(res.data).toMatchObject({ movements: 1, value_delta: 300000 });
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 2 });
    const events = await db().sql<{ type: string }>('select type from app.unit_events where unit_id = $1 order by seq', [unitIds[1]]);
    expect(events.map((e) => e.type)).toEqual(['received', 'written_off', 'found']);
  });

  it('expected is what is on hand when the count is submitted', async () => {
    const shop = await newShop(db());
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, qty: 20, unit_cost: 1000 }]);
    const st = await start(shop, shop.owner);
    // Three leave the shelf while the count goes on; the counter counts 17.
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'internal_use', lines: [{ variant_id: v, qty_delta: -3 }],
    });
    await record(shop, shop.owner, st.stocktake_id, { counts: [{ variant_id: v, qty: 17 }] });
    expect((await submit(shop, shop.owner, st.stocktake_id)).data).toEqual({ variances: 0, missing_units: 0, unexpected_units: 0 });
    const [line] = (await read(shop, shop.owner, st.stocktake_id)).lines as [Line];
    expect(line).toMatchObject({ expected: 17, counted: 17, variance: 0 });
    // Nothing to resolve: an adjustment with no movements, and the stocktake is closed.
    await expectError(apply(shop, shop.owner, st.stocktake_id, [{ line_id: line.id, reason: 'correction' }]), 'validation_failed', {
      rule: 'no_variance',
    });
    expect((await apply(shop, shop.owner, st.stocktake_id, [])).data).toMatchObject({ movements: 0, value_delta: 0 });
  });

  it('counts: one per counter, summed; devices are scanned, not counted', async () => {
    const { shop, manager, cashier, charger, phoneVariant, imeis } = await stockedShop();
    const second = await addBranch(db(), shop, 'B02');
    const elsewhere = await receiveDevices(db(), shop, phoneVariant, 1, { branch: second });
    const other = (await item(db(), shop, { name: 'كفر' })).variantIds[0] ?? '';
    const st = await start(shop, cashier.caller, { kind: 'variants', ids: [charger, phoneVariant] });
    await record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: charger, qty: 10 }] });
    await record(shop, manager.caller, st.stocktake_id, { counts: [{ variant_id: charger, qty: 8 }] });
    await record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: charger, qty: 9 }] });
    const lines = (await read(shop, cashier.caller, st.stocktake_id)).lines;
    expect(lines.find((l) => l.variant_id === charger)?.counted).toBe(17);

    await expectError(record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: phoneVariant, qty: 3 }] }), 'validation_failed', {
      field: 'counts[0].variant_id',
      rule: 'scan_required',
    });
    await expectError(record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: other, qty: 3 }] }), 'validation_failed', {
      rule: 'not_in_stocktake',
    });
    await expectError(record(shop, cashier.caller, st.stocktake_id, { scans: [{ imei: badLuhn(imeis[0] ?? '') }] }), 'imei_invalid', {
      field: 'scans[0].imei',
    });
    // A device of the shop that is in another branch: reported, not counted.
    const away = await record(shop, cashier.caller, st.stocktake_id, { scans: [{ imei: elsewhere.imeis[0] ?? '' }] });
    expect(away.data.unexpected).toEqual([{ imei: elsewhere.imeis[0], serial_no: null, unit_id: elsewhere.unitIds[0] }]);
    const view = await read(shop, manager.caller, st.stocktake_id);
    expect(view.lines.find((l) => l.variant_id === phoneVariant)).toMatchObject({ counted: null, unexpected_imeis: [elsewhere.imeis[0]] });
    // Submitted with no device scanned here: all three are missing.
    expect((await submit(shop, cashier.caller, st.stocktake_id)).data).toEqual({ variances: 2, missing_units: 3, unexpected_units: 1 });
  });

  it('serial numbers are scanned too, whatever their case', async () => {
    const shop = await newShop(db());
    const screens = await command<{ variant_ids: string[] }>(db(), shop.owner, 'create_product', shop.shopId, {
      kind: 'part', name: 'شاشة أصلية', tracking: 'serialized', variants: [{ identity: 'serial', price: 45000 }],
    });
    const v = screens.data.variant_ids[0] ?? '';
    await receive(db(), shop, [
      { variant_id: v, unit_cost: 30000, units: [{ serial_no: 'SCR-001', condition: 'new' }, { serial_no: 'SCR-002', condition: 'new' }] },
    ]);
    const st = await start(shop, shop.owner, { kind: 'all' }, { blind: false });
    const rec = await record(shop, shop.owner, st.stocktake_id, { scans: [{ serial_no: 'scr-001' }, { serial_no: 'SCR-001' }, { serial_no: 'NOPE-9' }] });
    expect(rec.data).toEqual({ counted_lines: 1, unexpected: [{ imei: null, serial_no: 'NOPE-9', unit_id: null }] });
    expect((await submit(shop, shop.owner, st.stocktake_id)).data).toEqual({ variances: 1, missing_units: 1, unexpected_units: 1 });
  });
});

describe('the life of a stocktake', () => {
  it('one open stocktake per variant and branch', async () => {
    const shop = await newShop(db());
    const second = await addBranch(db(), shop, 'B02');
    const phones = await category(db(), shop, 'جوالات');
    const apple = await category(db(), shop, 'آبل', phones);
    const v = (await phone(db(), shop, { category: apple })).variantIds[0] ?? '';
    const charger = (await item(db(), shop)).variantIds[0] ?? '';
    const first = await start(shop, shop.owner, { kind: 'category', ids: [phones] });
    expect(first.expected_lines).toBe(1);
    await expectError(start(shop, shop.owner, { kind: 'brand', ids: ['APPLE'] }), 'stocktake_in_progress', {
      stocktake_id: first.stocktake_id,
      stocktake_no: first.stocktake_no,
    });
    await expectError(start(shop, shop.owner, { kind: 'variants', ids: [v] }), 'stocktake_in_progress');
    // Other variants, or another branch: fine.
    await start(shop, shop.owner, { kind: 'variants', ids: [charger] });
    await command(db(), shop.owner, 'start_stocktake', shop.shopId, { branch_id: second, scope: { kind: 'all' } });
    await expectError(start(shop, shop.owner, { kind: 'brand', ids: ['Nokia'] }), 'validation_failed', { field: 'scope', rule: 'empty' });
    await expectError(start(shop, shop.owner, { kind: 'category', ids: [crypto.randomUUID()] }), 'not_found', { entity: 'category' });

    // Canceled, with a reason: the variants are free again.
    const cancel = (reason?: string) =>
      command(db(), shop.owner, 'cancel_stocktake', shop.shopId, {
        branch_id: shop.branchId, stocktake_id: first.stocktake_id, ...(reason ? { reason } : {}),
      });
    await expectError(cancel(), 'reason_required');
    expect((await cancel('بدأناه بالخطأ')).data).toEqual({ status: 'canceled' });
    expect((await start(shop, shop.owner, { kind: 'variants', ids: [v] })).stocktake_no).toBe('ST-000004');
  });

  it('reopen sends it back to counting, for stocktake.apply only', async () => {
    const { shop, manager, cashier, charger } = await stockedShop();
    const st = await start(shop, cashier.caller, { kind: 'variants', ids: [charger] });
    await record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: charger, qty: 15 }] });
    await submit(shop, cashier.caller, st.stocktake_id);
    const reopen = (as: Caller) =>
      command(db(), as, 'reopen_stocktake', shop.shopId, { branch_id: shop.branchId, stocktake_id: st.stocktake_id });
    await expectError(reopen(cashier.caller), 'permission_denied', { perm: 'stocktake.apply' });
    expect((await reopen(manager.caller)).data).toEqual({ status: 'counting' });
    const [line] = (await read(shop, manager.caller, st.stocktake_id)).lines as [Line];
    expect(line).toMatchObject({ expected: 20, counted: 15, variance: null });
    await record(shop, cashier.caller, st.stocktake_id, { counts: [{ variant_id: charger, qty: 20 }] });
    expect((await submit(shop, cashier.caller, st.stocktake_id)).data).toMatchObject({ variances: 0 });
    await expectError(reopen(cashier.caller), 'permission_denied');
  });

  it('apply: each line once, with its sign; devices still where submit saw them', async () => {
    const { shop, manager, charger, phoneVariant, unitIds, imeis } = await stockedShop();
    const st = await start(shop, manager.caller);
    await record(shop, manager.caller, st.stocktake_id, {
      counts: [{ variant_id: charger, qty: 25 }],
      scans: [{ imei: imeis[0] ?? '' }, { imei: imeis[1] ?? '' }],
    });
    await submit(shop, manager.caller, st.stocktake_id);
    const lines = (await read(shop, manager.caller, st.stocktake_id)).lines;
    const phoneLine = lines.find((l) => l.variant_id === phoneVariant) as Line;
    const chargerLine = lines.find((l) => l.variant_id === charger) as Line;
    expect(chargerLine.variance).toBe(5);
    const file = await evidence(db(), shop, manager.caller);
    await expectError(apply(shop, manager.caller, st.stocktake_id, [{ line_id: crypto.randomUUID(), reason: 'found' }]), 'not_found', {
      entity: 'stocktake_line',
    });
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [
        { line_id: chargerLine.id, reason: 'found' },
        { line_id: chargerLine.id, reason: 'found' },
      ]),
      'validation_failed',
      { field: 'resolutions[1].line_id', rule: 'duplicate' },
    );
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [
        { line_id: chargerLine.id, reason: 'damaged' },
        { line_id: phoneLine.id, reason: 'lost', attachment_ids: [file] },
      ]),
      'validation_failed',
      { field: 'resolutions[0].reason', rule: 'sign' },
    );
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [
        { line_id: chargerLine.id, reason: 'found' },
        { line_id: phoneLine.id, reason: 'found' },
      ]),
      'validation_failed',
      { field: 'resolutions[1].reason', rule: 'sign' },
    );
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [{ line_id: chargerLine.id, reason: 'found' }, { line_id: phoneLine.id }]),
      'adjustment_reason_required',
    );
    // The missing device turned up faulty in the meantime: submit again.
    await command(db(), manager.caller, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'mark_faulty', lines: [{ unit_id: unitIds[2] ?? '' }],
    });
    await expectError(
      apply(shop, manager.caller, st.stocktake_id, [
        { line_id: chargerLine.id, reason: 'found' },
        { line_id: phoneLine.id, reason: 'damaged' },
      ]),
      'state_conflict',
      { entity: 'unit', state: 'faulty' },
    );
    await command(db(), manager.caller, 'reopen_stocktake', shop.shopId, { branch_id: shop.branchId, stocktake_id: st.stocktake_id });
    await submit(shop, manager.caller, st.stocktake_id);
    const again = (await read(shop, manager.caller, st.stocktake_id)).lines;
    expect(again.find((l) => l.variant_id === phoneVariant)).toMatchObject({ expected: 2, counted: 2, variance: 0, missing_unit_ids: [] });
    const done = await apply(shop, manager.caller, st.stocktake_id, [{ line_id: chargerLine.id, reason: 'correction' }]);
    expect(done.data).toMatchObject({ movements: 1, value_delta: 7500 });
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 25 });
  });

  it("a branch's stocktake is its members'; another shop's is not found", async () => {
    const shop = await newShop(db());
    const second = await addBranch(db(), shop, 'B02');
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, qty: 2, unit_cost: 1 }], { branch: second });
    const there = await command<Started>(db(), shop.owner, 'start_stocktake', shop.shopId, { branch_id: second, scope: { kind: 'all' } });
    const local = await addMember(db(), shop, 'cashier');
    await expectError(
      record(shop, local.caller, there.data.stocktake_id, { counts: [{ variant_id: v, qty: 2 }] }, second),
      'branch_not_allowed',
    );
    // Named from the member's own branch, it is still the other branch's.
    await expectError(record(shop, local.caller, there.data.stocktake_id, { counts: [{ variant_id: v, qty: 2 }] }), 'branch_not_allowed');
    const other = await newShop(db());
    await expectError(record(other, other.owner, there.data.stocktake_id, { counts: [] }), 'not_found', { entity: 'stocktake' });
    await expectError(query(db(), other.owner, 'get_stocktake', other.shopId, { stocktake_id: there.data.stocktake_id }), 'not_found');
  });
});

describe('import_batch', () => {
  it('products: validate reports every bad row; commit writes all or nothing', async () => {
    const shop = await newShop(db());
    const phones = await category(db(), shop, 'جوالات');
    await item(db(), shop);
    const good: Json[] = [
      { kind: 'device', name: 'Galaxy S24', brand: 'Samsung', category: 'جوالات', storage: '256GB', color: 'أسود', price: 329900, sku: 'S24-256-BK' },
      { kind: 'device', name: 'Galaxy S24', brand: 'Samsung', category: 'جوالات', storage: '512GB', color: 'أسود', price: 379900 },
      { kind: 'accessory', name: 'كفر شفاف', category: 'إكسسوارات', price: 2900, barcode: '6281000000024' },
    ];
    const bad: Json[] = [
      { kind: 'gadget', name: 'شيء', price: 100 },
      { kind: 'accessory', name: 'سماعة', price: 1500, sku: 's24-256-bk' },
      { kind: 'accessory', name: 'شاحن 20 واط', price: 7900 },
      { kind: 'accessory', name: 'كابل', price: 900, size: 'XL' },
      { kind: 'device', name: 'Galaxy S24', brand: 'Samsung', category: 'جوالات', storage: '256GB', color: 'أسود', price: 1 },
    ];
    const run = (mode: string, rows: Json[]) =>
      command<{ valid: number; invalid: { row: number; field: string; key: string; rule?: string }[]; created?: Json }>(
        db(),
        shop.owner,
        'import_batch',
        shop.shopId,
        { branch_id: shop.branchId, kind: 'products', mode, rows },
      );
    const checked = await run('validate', [...good, ...bad]);
    expect(checked.data.valid).toBe(3);
    expect(checked.data.invalid).toEqual([
      { row: 3, field: 'kind', key: 'validation_failed', rule: 'one_of' },
      { row: 4, field: 'sku', key: 'sku_taken' },
      { row: 5, field: 'name', key: 'validation_failed', rule: 'exists' },
      { row: 6, field: 'size', key: 'validation_failed', rule: 'unknown_field' },
      { row: 7, field: 'variant', key: 'validation_failed', rule: 'duplicate' },
    ]);
    expect(checked.data.created).toBeUndefined();
    await expectError(run('commit', [...good, ...bad]), 'import_rows_invalid', { count: 5 });
    const [none] = await db().sql<{ n: number }>(`select count(*)::int as n from app.products where shop_id = $1 and name = 'Galaxy S24'`, [shop.shopId]);
    expect(none?.n).toBe(0);

    const done = await run('commit', good);
    expect(done.data).toEqual({ valid: 3, invalid: [], created: { products: 2, variants: 3, categories: 1 } });
    const galaxy = await db().sql<{ category_id: string; identity: string; tracking: string; sku: string | null }>(
      `select p.category_id, v.identity, p.tracking, v.sku from app.products p join app.variants v on v.product_id = p.id
        where p.shop_id = $1 and p.name = 'Galaxy S24' order by v.price`,
      [shop.shopId],
    );
    expect(galaxy).toEqual([
      { category_id: phones, identity: 'imei', tracking: 'serialized', sku: 'S24-256-BK' },
      { category_id: phones, identity: 'imei', tracking: 'serialized', sku: null },
    ]);
    const [batch] = await db().sql<{ kind: string; rows: number }>('select kind, rows from app.import_batches where shop_id = $1', [shop.shopId]);
    expect(batch).toEqual({ kind: 'products', rows: 3 });
    // Imported once: the same file again finds the products there.
    const twice = await run('validate', good);
    expect(twice.data.invalid.map((e) => [e.row, e.key, e.rule])).toEqual([
      [0, 'validation_failed', 'exists'],
      [1, 'validation_failed', 'exists'],
      [2, 'validation_failed', 'exists'],
    ]);
  });

  it('opening stock: one opening_balance receipt, devices by IMEI, items by SKU or barcode', async () => {
    const shop = await newShop(db());
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const charger = (await item(db(), shop, { sku: 'CHG-20', barcode: '6281000000017' })).variantIds[0] ?? '';
    const [a, b, c] = [imei(), imei(), imei()];
    const good: Json[] = [
      { sku: 'chg-20', qty: 10, unit_cost: 1500 },
      { barcode: '6281000000017', qty: 5, unit_cost: 1500 },
      { variant_id: v, unit_cost: 300000, imei1: a },
      { variant_id: v, unit_cost: 300000, imei1: b },
      { variant_id: v, unit_cost: 150000, imei1: c, condition: 'used', grade: 'B', price: 199900 },
    ];
    const bad: Json[] = [
      { variant_id: v, unit_cost: 300000, imei1: a },
      { sku: 'NOPE', qty: 1, unit_cost: 1 },
      { variant_id: v, unit_cost: 300000, imei1: badLuhn(imei()) },
      { sku: 'CHG-20', qty: 1, unit_cost: 1500, imei1: imei() },
      { variant_id: v, unit_cost: 300000 },
    ];
    const run = (mode: string, rows: Json[]) =>
      command<{ valid: number; invalid: { row: number; field: string; key: string; rule?: string }[]; created?: { [k: string]: Json } }>(
        db(),
        shop.owner,
        'import_batch',
        shop.shopId,
        { branch_id: shop.branchId, kind: 'opening_stock', mode, rows },
      );
    const checked = await run('validate', [...good, ...bad]);
    expect(checked.data.invalid).toEqual([
      { row: 5, field: 'imei1', key: 'imei_duplicate' },
      { row: 6, field: 'sku', key: 'not_found' },
      { row: 7, field: 'imei1', key: 'imei_invalid' },
      { row: 8, field: 'imei1', key: 'validation_failed', rule: 'not_allowed' },
      { row: 9, field: 'imei1', key: 'imei_required' },
    ]);
    await expectError(run('commit', [...good, ...bad]), 'import_rows_invalid', { count: 5 });

    const done = await run('commit', good);
    expect(done.data.created).toEqual({ units: 3, quantity: 15, receipt_id: expect.any(String) as unknown, receipt_no: 'GR-000001' });
    const receipt = await query<{ receipt: { kind: string }; lines: { qty: number; unit_cost: number }[] }>(
      db(),
      shop.owner,
      'get_goods_receipt',
      shop.shopId,
      { receipt_id: done.data.created?.receipt_id ?? '' },
    );
    expect(receipt.data.receipt.kind).toBe('opening_balance');
    expect(receipt.data.lines.map((l) => [l.qty, l.unit_cost])).toEqual([
      [15, 1500],
      [2, 300000],
      [1, 150000],
    ]);
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 15 });
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 3 });
    expect(await average(db(), v)).toEqual({ avg_cost: 300000, qty_basis: 2 });
    // The devices are the shop's now: the same file again is refused.
    const again = await run('validate', good.slice(2));
    expect(again.data.invalid.map((e) => e.key)).toEqual(['imei_duplicate', 'imei_duplicate', 'imei_duplicate']);
  });

  it('import.run, the kinds this module knows, and a branch for stock', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    const cashier = await addMember(db(), shop, 'cashier');
    const rows = [{ kind: 'accessory', name: 'كفر', price: 1000 }];
    await expectError(
      command(db(), cashier.caller, 'import_batch', shop.shopId, { branch_id: shop.branchId, kind: 'products', mode: 'validate', rows }),
      'permission_denied',
      { perm: 'import.run' },
    );
    expect(
      (await command(db(), manager.caller, 'import_batch', shop.shopId, { branch_id: shop.branchId, kind: 'products', mode: 'validate', rows }))
        .data,
    ).toEqual({ valid: 1, invalid: [] });
    await expectError(
      command(db(), manager.caller, 'import_batch', shop.shopId, { kind: 'customers', mode: 'validate', rows: [{ name: 'عميل' }] }),
      'validation_failed',
      { field: 'kind', rule: 'not_supported' },
    );
    await expectError(
      command(db(), manager.caller, 'import_batch', shop.shopId, { kind: 'opening_stock', mode: 'validate', rows: [{ sku: 'X', qty: 1, unit_cost: 1 }] }),
      'validation_failed',
      { field: 'branch_id' },
    );
    await expectError(
      command(db(), manager.caller, 'import_batch', shop.shopId, { kind: 'products', mode: 'validate', rows: [] }),
      'validation_failed',
      { field: 'rows', rule: 'min_items' },
    );
  });
});
