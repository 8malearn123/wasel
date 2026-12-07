// M1, stock: receiving by scanning, devices, adjustments, the weighted
// average (D9) and the reads (docs/contracts.md 1.11, 3.9, section 4 M1).
// Invariants 1 (a device once) and 2 (stock is the sum of its movements)
// are checked after every test by private.invariant_violations().
import { describe, expect, it } from 'vitest';
import { addBranch, addMember, command, expectError, newShop, query, type Shop } from './fixtures.ts';
import {
  average,
  badLuhn,
  evidence,
  imei,
  item,
  level,
  phone,
  receive,
  receiveDevices,
  type UnitSummary,
} from './inventory-fixtures.ts';
import { setupTestDb } from './harness.ts';

const db = setupTestDb();

async function movementsSum(variantId: string, branchId: string, bucket = 'on_hand'): Promise<number> {
  const [row] = await db().sql<{ n: number }>(
    'select coalesce(sum(qty), 0)::int as n from app.stock_movements where variant_id = $1 and branch_id = $2 and bucket = $3',
    [variantId, branchId, bucket],
  );
  return row?.n ?? 0;
}

async function unit(id: string): Promise<{ status: string; branch_id: string; imei1: string | null }> {
  const [row] = await db().sql<{ status: string; branch_id: string; imei1: string | null }>(
    'select status, branch_id, imei1 from app.device_units where id = $1',
    [id],
  );
  if (!row) throw new Error(`no unit ${id}`);
  return row;
}

describe('receiving by scanning (acceptance)', () => {
  it('10 devices received by scanning: in stock, one movement each, stock = the movements', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop);
    const v = p.variantIds[0] ?? '';
    const { receipt, imeis } = await receiveDevices(db(), shop, v, 10, { cost: 300000 });
    expect(receipt.receipt_no).toBe('GR-000001');
    expect(receipt.units).toHaveLength(10);
    expect(receipt.units.map((u) => u.imei1)).toEqual(imeis);
    expect(new Set(receipt.units.map((u) => u.status))).toEqual(new Set(['in_stock']));
    expect(receipt.units[0]).toMatchObject({ condition: 'new', price: 349900, cost: 300000, branch_id: shop.branchId });
    expect(await level(db(), v, shop.branchId)).toEqual({ on_hand: 10, reserved: 0, in_transit: 0, faulty: 0 });
    expect(await movementsSum(v, shop.branchId)).toBe(10);
    const [moves] = await db().sql<{ n: number }>('select count(*)::int as n from app.stock_movements where doc_id = $1', [receipt.receipt_id]);
    expect(moves?.n).toBe(10);
    const units = await query<{ items: UnitSummary[]; next_cursor: string | null }>(db(), shop.owner, 'list_units', shop.shopId, {
      variant_id: v,
    });
    expect(units.data.items).toHaveLength(10);
    expect(units.data.next_cursor).toBeNull();
    const levels = await query<{ items: { variant_id: string; on_hand: number; available: number }[] }>(
      db(),
      shop.owner,
      'get_stock_levels',
      shop.shopId,
      { branch_id: shop.branchId },
    );
    expect(levels.data.items).toEqual([expect.objectContaining({ variant_id: v, on_hand: 10, available: 10 })]);
  });

  it('a Luhn-invalid IMEI is refused, with its place, and nothing is received', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop);
    const imeis = Array.from({ length: 10 }, () => imei());
    imeis[3] = badLuhn(imeis[3] ?? '');
    await expectError(
      receive(db(), shop, [
        { variant_id: p.variantIds[0] ?? '', unit_cost: 300000, units: imeis.map((i) => ({ imei1: i, condition: 'new' })) },
      ]),
      'imei_invalid',
      { field: 'lines[0].units[3].imei1' },
    );
    const [n] = await db().sql<{ n: number }>('select count(*)::int as n from app.device_units where shop_id = $1', [shop.shopId]);
    expect(n?.n).toBe(0);
  });

  it('an IMEI the shop has, in either slot, or twice in the request, is a duplicate', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop, {
      variants: [
        { storage: '128GB', identity: 'imei', price: 349900 },
        { storage: '256GB', identity: 'imei_dual', price: 399900 },
      ],
    });
    const [single, dual] = p.variantIds as [string, string];
    const { imeis } = await receiveDevices(db(), shop, single, 2);
    const known = imeis[0] ?? '';
    await expectError(
      receive(db(), shop, [{ variant_id: single, unit_cost: 1, units: [{ imei1: known, condition: 'new' }] }]),
      'imei_duplicate',
      { imei: known },
    );
    // A dual-SIM device whose second IMEI is another device's first.
    await expectError(
      receive(db(), shop, [{ variant_id: dual, unit_cost: 1, units: [{ imei1: imei(), imei2: known, condition: 'new' }] }]),
      'imei_duplicate',
      { imei: known },
    );
    const twice = imei();
    await expectError(
      receive(db(), shop, [
        { variant_id: single, unit_cost: 1, units: [{ imei1: twice, condition: 'new' }, { imei1: twice, condition: 'new' }] },
      ]),
      'imei_duplicate',
      { imei: twice },
    );
    const same = imei();
    await expectError(
      receive(db(), shop, [{ variant_id: dual, unit_cost: 1, units: [{ imei1: same, imei2: same, condition: 'new' }] }]),
      'validation_failed',
      { field: 'lines[0].units[0].imei2', rule: 'same_as_imei1' },
    );
    // Another shop may hold the same device.
    const other = await newShop(db());
    const theirs = await phone(db(), other);
    await receive(db(), other, [{ variant_id: theirs.variantIds[0] ?? '', unit_cost: 1, units: [{ imei1: known, condition: 'new' }] }]);
  });

  it('identity decides what each device needs', async () => {
    const shop = await newShop(db());
    const p = await phone(db(), shop, {
      variants: [
        { storage: '128GB', identity: 'imei', price: 1000 },
        { storage: '256GB', identity: 'imei_dual', price: 1000 },
      ],
    });
    const [single, dual] = p.variantIds as [string, string];
    await expectError(
      receive(db(), shop, [{ variant_id: dual, unit_cost: 1, units: [{ imei1: imei(), condition: 'new' }] }]),
      'imei_required',
      { field: 'lines[0].units[0].imei2' },
    );
    await expectError(
      receive(db(), shop, [{ variant_id: single, unit_cost: 1, units: [{ serial_no: 'X1', condition: 'new' }] }]),
      'imei_required',
    );
    await expectError(receive(db(), shop, [{ variant_id: single, unit_cost: 1, qty: 2 }]), 'imei_required');
    await expectError(
      receive(db(), shop, [{ variant_id: single, unit_cost: 1, qty: 2, units: [{ imei1: imei(), condition: 'new' }] }]),
      'validation_failed',
      { field: 'lines[0].qty', rule: 'units_count' },
    );
    await expectError(
      receive(db(), shop, [{ variant_id: single, unit_cost: 1, units: [{ imei1: imei(), condition: 'new', price: 1 }] }]),
      'validation_failed',
      { field: 'lines[0].units[0].price', rule: 'condition' },
    );
    await expectError(
      receive(db(), shop, [{ variant_id: single, unit_cost: 10_000_001, units: [{ imei1: imei(), condition: 'new' }] }]),
      'amount_out_of_range',
    );
  });

  it('serial-numbered items: required, unique in the shop whatever the case', async () => {
    const shop = await newShop(db());
    const screens = await command<{ variant_ids: string[] }>(db(), shop.owner, 'create_product', shop.shopId, {
      kind: 'part', name: 'شاشة أصلية', tracking: 'serialized', variants: [{ identity: 'serial', price: 45000 }],
    });
    const v = screens.data.variant_ids[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, unit_cost: 30000, units: [{ serial_no: 'SCR-001', condition: 'new' }] }]);
    await expectError(
      receive(db(), shop, [{ variant_id: v, unit_cost: 30000, units: [{ serial_no: 'scr-001', condition: 'new' }] }]),
      'serial_duplicate',
      { serial_no: 'scr-001' },
    );
    await expectError(
      receive(db(), shop, [{ variant_id: v, unit_cost: 30000, units: [{ condition: 'new' }] }]),
      'validation_failed',
      { field: 'lines[0].units[0].serial_no', rule: 'required' },
    );
  });

  it('quantity items take a quantity, not devices; services are not stocked', async () => {
    const shop = await newShop(db());
    const charger = await item(db(), shop);
    const v = charger.variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, qty: 20, unit_cost: 1500 }]);
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 20 });
    await expectError(
      receive(db(), shop, [{ variant_id: v, qty: 1, unit_cost: 1500, units: [{ imei1: imei(), condition: 'new' }] }]),
      'validation_failed',
      { field: 'lines[0].units', rule: 'not_allowed' },
    );
    const service = await command<{ variant_ids: string[] }>(db(), shop.owner, 'create_product', shop.shopId, {
      kind: 'service', name: 'تركيب', tracking: 'none', variants: [{ identity: 'none', price: 3000 }],
    });
    await expectError(
      receive(db(), shop, [{ variant_id: service.data.variant_ids[0] ?? '', qty: 1, unit_cost: 1 }]),
      'validation_failed',
      { field: 'lines[0].variant_id', rule: 'not_stocked' },
    );
    await expectError(receive(db(), shop, [{ variant_id: v, qty: 1, unit_cost: 1 }], { branch: undefined, extra: { branch_id: null } }), 'validation_failed', {
      field: 'branch_id',
    });
  });

  it('suppliers and purchase orders arrive with M5', async () => {
    const shop = await newShop(db());
    const charger = await item(db(), shop);
    const line = { variant_id: charger.variantIds[0] ?? '', qty: 1, unit_cost: 1 };
    await expectError(receive(db(), shop, [line], { extra: { supplier_id: crypto.randomUUID() } }), 'not_found', { entity: 'supplier' });
    await expectError(receive(db(), shop, [line], { extra: { purchase_order_id: crypto.randomUUID() } }), 'not_found', {
      entity: 'purchase_order',
    });
  });

  it("another shop's variant is not found", async () => {
    const a = await newShop(db());
    const b = await newShop(db());
    const theirs = await item(db(), b);
    await expectError(receive(db(), a, [{ variant_id: theirs.variantIds[0] ?? '', qty: 1, unit_cost: 1 }]), 'not_found', {
      entity: 'variant',
    });
  });
});

describe('receiving needs inventory.receive, and the cashier an approval', () => {
  it('a cashier receives with a manager PIN, and sees no cost', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager', { pin: '2468' });
    const cashier = await addMember(db(), shop, 'cashier');
    const technician = await addMember(db(), shop, 'technician');
    const p = await phone(db(), shop);
    const line = () => [{ variant_id: p.variantIds[0] ?? '', unit_cost: 300000, units: [{ imei1: imei(), condition: 'new' }] }];
    await expectError(receive(db(), shop, line(), { as: technician.caller }), 'permission_denied', { perm: 'inventory.receive' });
    await expectError(receive(db(), shop, line(), { as: cashier.caller }), 'approval_required', { perm: 'inventory.receive' });
    await expectError(
      receive(db(), shop, line(), { as: cashier.caller, extra: { approval: { approver_member_id: manager.memberId, pin: '1357' } } }),
      'approval_invalid',
    );
    const ok = await receive(db(), shop, line(), {
      as: cashier.caller,
      extra: { approval: { approver_member_id: manager.memberId, pin: '2468' } },
    });
    expect(ok.data.units[0]?.cost).toBeNull();
    const [approval] = await db().sql<{ perm_key: string; command: string }>(
      'select perm_key, command from app.approvals where shop_id = $1',
      [shop.shopId],
    );
    expect(approval).toEqual({ perm_key: 'inventory.receive', command: 'receive_goods' });
    const byManager = await receive(db(), shop, line(), { as: manager.caller });
    expect(byManager.data.units[0]?.cost).toBe(300000);
  });
});

describe('the weighted average (D9)', () => {
  it('quantity items: each receipt moves the average, rounded half up', async () => {
    const shop = await newShop(db());
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    const vectors: [number, number, { avg_cost: number; qty_basis: number }][] = [
      [10, 1000, { avg_cost: 1000, qty_basis: 10 }],
      [5, 1300, { avg_cost: 1100, qty_basis: 15 }], // 16500 / 15
      [1, 1101, { avg_cost: 1100, qty_basis: 16 }], // 17601 / 16 = 1100.06
    ];
    for (const [qty, cost, expected] of vectors) {
      await receive(db(), shop, [{ variant_id: v, qty, unit_cost: cost }]);
      expect(await average(db(), v)).toEqual(expected);
    }
    const half = (await item(db(), shop, { name: 'كابل' })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: half, qty: 1, unit_cost: 1000 }]);
    await receive(db(), shop, [{ variant_id: half, qty: 1, unit_cost: 1001 }]);
    expect(await average(db(), half)).toEqual({ avg_cost: 1001, qty_basis: 2 }); // 1000.5 rounds up
  });

  it('one receipt is one rounding, over all its lines of a variant', async () => {
    const shop = await newShop(db());
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    // Line by line it would be 1, then 1.33 -> 1, then 1.25 -> 1. At once: 6 / 4 = 1.5 -> 2.
    await receive(db(), shop, [
      { variant_id: v, qty: 2, unit_cost: 1 },
      { variant_id: v, qty: 1, unit_cost: 2 },
      { variant_id: v, qty: 1, unit_cost: 2 },
    ]);
    expect(await average(db(), v)).toEqual({ avg_cost: 2, qty_basis: 4 });
  });

  it('new devices pool; used ones keep their own cost; write-offs leave the average', async () => {
    const shop = await newShop(db());
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const r = await receive(db(), shop, [
      { variant_id: v, unit_cost: 300000, units: [{ imei1: imei(), condition: 'new' }] },
      { variant_id: v, unit_cost: 310000, units: [{ imei1: imei(), condition: 'new' }] },
    ]);
    expect(await average(db(), v)).toEqual({ avg_cost: 305000, qty_basis: 2 });
    const used = await receive(db(), shop, [
      { variant_id: v, unit_cost: 150000, units: [{ imei1: imei(), condition: 'used', grade: 'B', price: 199900 }] },
    ]);
    expect(await average(db(), v)).toEqual({ avg_cost: 305000, qty_basis: 2 });
    expect(used.data.units[0]).toMatchObject({ cost: 150000, price: 199900, condition: 'used' });
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'damaged', lines: [{ unit_id: r.data.units[0]?.id ?? '' }],
    });
    expect(await average(db(), v)).toEqual({ avg_cost: 305000, qty_basis: 1 });
    await receive(db(), shop, [{ variant_id: v, unit_cost: 320000, units: [{ imei1: imei(), condition: 'new' }] }]);
    expect(await average(db(), v)).toEqual({ avg_cost: 312500, qty_basis: 2 });
    const costs = await db().sql<{ acquisition_cost: number; specific_cost: number | null }>(
      `select c.acquisition_cost::int as acquisition_cost, c.specific_cost::int as specific_cost
         from app.unit_costs c join app.device_units u on u.id = c.unit_id where u.variant_id = $1 order by 1`,
      [v],
    );
    expect(costs).toEqual([
      { acquisition_cost: 150000, specific_cost: 150000 },
      { acquisition_cost: 300000, specific_cost: null },
      { acquisition_cost: 310000, specific_cost: null },
      { acquisition_cost: 320000, specific_cost: null },
    ]);
  });
});

describe('adjust_stock', () => {
  async function stocked(shop: Shop) {
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, qty: 20, unit_cost: 1500 }]);
    return v;
  }

  it('moves quantity by reason and sign, never below zero', async () => {
    const shop = await newShop(db());
    const v = await stocked(shop);
    const adj = await command<{ adjustment_no: string }>(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'damaged', lines: [{ variant_id: v, qty_delta: -2 }], note: 'سقط من الرف',
    });
    expect(adj.data.adjustment_no).toBe('ADJ-000001');
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 18 });
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'damaged', lines: [{ variant_id: v, qty_delta: 2 }],
      }),
      'validation_failed',
      { field: 'lines[0].qty_delta', rule: 'sign' },
    );
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'internal_use', lines: [{ variant_id: v, qty_delta: -19 }],
      }),
      'insufficient_stock',
      { available: 18 },
    );
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, { branch_id: shop.branchId, lines: [{ variant_id: v, qty_delta: -1 }] }),
      'adjustment_reason_required',
    );
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'mark_faulty', lines: [{ variant_id: v, qty_delta: 3 }],
    });
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 15, faulty: 3 });
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'cleared', lines: [{ variant_id: v, qty_delta: 1 }],
    });
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 16, faulty: 2 });
    expect(await average(db(), v)).toEqual({ avg_cost: 1500, qty_basis: 18 });
  });

  it('loss and theft need evidence, attached to the adjustment', async () => {
    const shop = await newShop(db());
    const v = await stocked(shop);
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'lost', lines: [{ variant_id: v, qty_delta: -1 }],
      }),
      'evidence_required',
      { reason: 'lost' },
    );
    const file = await evidence(db(), shop);
    const adj = await command<{ adjustment_id: string }>(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'stolen', lines: [{ variant_id: v, qty_delta: -1 }], attachment_ids: [file],
    });
    const [att] = await db().sql<{ entity_id: string }>('select entity_id from app.attachments where id = $1', [file]);
    expect(att?.entity_id).toBe(adj.data.adjustment_id);
    // Used once: a second adjustment cannot take it.
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'stolen', lines: [{ variant_id: v, qty_delta: -1 }], attachment_ids: [file],
      }),
      'not_found',
      { entity: 'attachment' },
    );

    // A branch's adjustment and its files are its branch's (2.3): a member of
    // branch 1 attaches nothing to branch 2's, files only their own uploads,
    // and reads none of branch 2's files.
    const second = await addBranch(db(), shop, 'B02');
    await receive(db(), shop, [{ variant_id: v, qty: 5, unit_cost: 1500 }], { branch: second });
    const theirs = await command<{ adjustment_id: string }>(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: second, reason: 'damaged', lines: [{ variant_id: v, qty_delta: -1 }], attachment_ids: [await evidence(db(), shop)],
    });
    const here = await addMember(db(), shop, 'manager', { branches: [shop.branchId] });
    await expectError(
      command(db(), here.caller, 'create_attachment', shop.shopId, {
        kind: 'photo', entity_type: 'stock_adjustment', entity_id: theirs.data.adjustment_id,
        storage_path: `${shop.shopId}/evidence/b02.jpg`, sha256: 'f'.repeat(64), mime: 'image/jpeg', bytes: 512,
      }),
      'branch_not_allowed',
      { branch_id: second },
    );
    const owners = await evidence(db(), shop);
    await expectError(
      command(db(), here.caller, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'stolen', lines: [{ variant_id: v, qty_delta: -1 }], attachment_ids: [owners],
      }),
      'not_found',
      { entity: 'attachment', id: owners },
    );
    const [filed] = await db().sql<{ branch_id: string }>(
      `select branch_id from app.attachments where entity_type = 'stock_adjustment' and entity_id = $1`,
      [theirs.data.adjustment_id],
    );
    expect(filed?.branch_id).toBe(second);
    const [mine] = await db().sql<{ branch_id: string }>('select branch_id from app.attachments where id = $1', [file]);
    expect(mine?.branch_id).toBe(shop.branchId);
    const [read] = await db().sqlAs<{ n: number }>(
      here.caller,
      `select count(*)::int as n from app.attachments where entity_type = 'stock_adjustment' and entity_id = $1`,
      [theirs.data.adjustment_id],
    );
    expect(read?.n).toBe(0);
  });

  it('devices: faulty and cleared, written off and found, in their branch', async () => {
    const shop = await newShop(db());
    const second = await addBranch(db(), shop, 'B02');
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const { unitIds } = await receiveDevices(db(), shop, v, 2);
    const [a, b] = unitIds as [string, string];
    const adjust = (reason: string, unitId: string, branch = shop.branchId, extra = {}) =>
      command(db(), shop.owner, 'adjust_stock', shop.shopId, { branch_id: branch, reason, lines: [{ unit_id: unitId }], ...extra });
    await adjust('mark_faulty', a);
    expect(await unit(a)).toMatchObject({ status: 'faulty' });
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 1, faulty: 1 });
    await expectError(adjust('mark_faulty', a), 'unit_not_available', { status: 'faulty' });
    await adjust('cleared', a);
    await adjust('damaged', a);
    expect(await unit(a)).toMatchObject({ status: 'written_off' });
    await expectError(adjust('found', b), 'unit_not_available', { status: 'in_stock' });
    await expectError(adjust('damaged', b, second), 'unit_wrong_branch', { branch: (await branchCode(shop.branchId)) });
    // Found in the other branch: it comes back there.
    await adjust('found', a, second);
    expect(await unit(a)).toMatchObject({ status: 'in_stock', branch_id: second });
    expect(await level(db(), v, second)).toMatchObject({ on_hand: 1 });
    expect(await level(db(), v, shop.branchId)).toMatchObject({ on_hand: 1 });
    const events = await db().sql<{ type: string }>('select type from app.unit_events where unit_id = $1 order by seq', [a]);
    expect(events.map((e) => e.type)).toEqual(['received', 'marked_faulty', 'cleared', 'written_off', 'found']);
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'correction', lines: [{ unit_id: b }],
      }),
      'validation_failed',
      { field: 'lines[0].unit_id', rule: 'reason' },
    );
    await expectError(
      command(db(), shop.owner, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'found', lines: [{ variant_id: v, qty_delta: 1 }],
      }),
      'validation_failed',
      { field: 'lines[0].variant_id', rule: 'unit_required' },
    );
  });

  it('inventory.adjust is the manager’s', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const v = await stocked(shop);
    await expectError(
      command(db(), cashier.caller, 'adjust_stock', shop.shopId, {
        branch_id: shop.branchId, reason: 'damaged', lines: [{ variant_id: v, qty_delta: -1 }],
      }),
      'permission_denied',
      { perm: 'inventory.adjust' },
    );
  });
});

async function branchCode(branchId: string): Promise<string> {
  const [row] = await db().sql<{ code: string }>('select code from app.branches where id = $1', [branchId]);
  return row?.code ?? '';
}

describe('a device and its history', () => {
  it('update_unit changes the grade and a used device’s price, with its version', async () => {
    const shop = await newShop(db());
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const { unitIds } = await receiveDevices(db(), shop, v, 1, { condition: 'used', price: 199900, cost: 120000 });
    const id = unitIds[0] ?? '';
    const res = await command<{ unit: UnitSummary; version: number }>(db(), shop.owner, 'update_unit', shop.shopId, {
      unit_id: id, version: 1, grade: 'A', price: 209900, battery_health_pct: 91,
    });
    expect(res.data).toMatchObject({ version: 2, unit: { grade: 'A', price: 209900 } });
    await expectError(
      command(db(), shop.owner, 'update_unit', shop.shopId, { unit_id: id, version: 1, grade: 'B' }),
      'version_conflict',
    );
    const newOne = (await receiveDevices(db(), shop, v, 1)).unitIds[0] ?? '';
    await expectError(
      command(db(), shop.owner, 'update_unit', shop.shopId, { unit_id: newOne, version: 1, price: 1 }),
      'validation_failed',
      { field: 'price', rule: 'condition' },
    );
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'damaged', lines: [{ unit_id: newOne }],
    });
    await expectError(
      command(db(), shop.owner, 'update_unit', shop.shopId, { unit_id: newOne, version: 2, grade: 'C' }),
      'state_conflict',
      { state: 'written_off' },
    );
  });

  it('correct_unit_imei fixes a mistyped IMEI, with a reason, and keeps both in the history', async () => {
    const shop = await newShop(db());
    const second = await addBranch(db(), shop, 'B02');
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const { unitIds, imeis } = await receiveDevices(db(), shop, v, 2);
    const [id, other] = unitIds as [string, string];
    const fixed = imei();
    const correct = (params: Record<string, string | null>, branch = shop.branchId) =>
      command<{ unit: UnitSummary }>(db(), shop.owner, 'correct_unit_imei', shop.shopId, { branch_id: branch, unit_id: id, ...params });
    await expectError(correct({ imei1: fixed }), 'reason_required');
    await expectError(correct({ imei1: badLuhn(fixed), reason: 'خطأ إدخال' }), 'imei_invalid', { field: 'imei1' });
    await expectError(correct({ imei1: imeis[1] ?? '', reason: 'خطأ إدخال' }), 'imei_duplicate');
    await expectError(correct({ imei1: fixed, reason: 'خطأ إدخال' }, second), 'unit_wrong_branch');
    const res = await correct({ imei1: fixed, reason: 'خطأ إدخال' });
    expect(res.data.unit.imei1).toBe(fixed);
    const [event] = await db().sql<{ details: { before: { imei1: string }; after: { imei1: string }; reason: string } }>(
      `select details from app.unit_events where unit_id = $1 and type = 'imei_corrected'`,
      [id],
    );
    expect(event?.details).toMatchObject({ before: { imei1: imeis[0] }, after: { imei1: fixed }, reason: 'خطأ إدخال' });
    // The old IMEI is free again; the new one finds the device.
    const found = await query<{ unit: { id: string } }>(db(), shop.owner, 'get_unit', shop.shopId, { imei: fixed });
    expect(found.data.unit.id).toBe(id);
    await expectError(query(db(), shop.owner, 'get_unit', shop.shopId, { imei: imeis[0] ?? '' }), 'imei_not_found');
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'mark_faulty', lines: [{ unit_id: other }],
    });
    await expectError(
      command(db(), shop.owner, 'correct_unit_imei', shop.shopId, {
        branch_id: shop.branchId, unit_id: other, imei1: imei(), reason: 'x',
      }),
      'unit_not_available',
      { status: 'faulty' },
    );
  });

  it('get_unit tells the life of a device, with documents and cost for cost.view only', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const { unitIds, imeis, receipt } = await receiveDevices(db(), shop, v, 1, { cost: 280000 });
    const id = unitIds[0] ?? '';
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'mark_faulty', lines: [{ unit_id: id }],
    });
    type Life = {
      unit: UnitSummary & { label: string; acquisition: string; version: number };
      lifeline: { type: string; to_status: string; document: { type: string; no: string } | null; actor: string; cost_delta: number | null }[];
      warranty: { supplier_until: string | null; customer_until: string | null };
    };
    const asOwner = await query<Life>(db(), shop.owner, 'get_unit', shop.shopId, { unit_id: id });
    expect(asOwner.data.unit).toMatchObject({ label: 'iPhone 15 · 128GB · أسود', acquisition: 'purchase', status: 'faulty', cost: 280000 });
    expect(asOwner.data.lifeline.map((e) => [e.type, e.to_status, e.document?.no, e.cost_delta])).toEqual([
      ['received', 'in_stock', receipt.receipt_no, 280000],
      ['marked_faulty', 'faulty', 'ADJ-000001', null],
    ]);
    expect(asOwner.data.lifeline[0]?.actor).toBe('صاحب المحل');
    const asCashier = await query<Life>(db(), cashier.caller, 'get_unit', shop.shopId, { imei: imeis[0] ?? '' });
    expect(asCashier.data.unit.cost).toBeNull();
    expect(asCashier.data.lifeline[0]?.cost_delta).toBeNull();
    await expectError(query(db(), shop.owner, 'get_unit', shop.shopId, { imei: badLuhn(imeis[0] ?? '') }), 'imei_invalid');
    const other = await newShop(db());
    await expectError(query(db(), other.owner, 'get_unit', other.shopId, { unit_id: id }), 'not_found', { entity: 'unit' });
  });
});

describe('reads', () => {
  it('check_imei: Luhn, the model from the TAC, and the device the shop has', async () => {
    const shop = await newShop(db());
    const technician = await addMember(db(), shop, 'technician');
    const v = (await phone(db(), shop, { tac: ['35693803'] })).variantIds[0] ?? '';
    const { imeis, unitIds } = await receiveDevices(db(), shop, v, 1);
    type Check = { valid: boolean; tac: string | null; suggested_variants: { variant_id: string }[]; existing_unit: { id: string } | null };
    const known = await query<Check>(db(), technician.caller, 'check_imei', shop.shopId, { imei: imeis[0] ?? '' });
    expect(known.data).toMatchObject({ valid: true, tac: '35693803', suggested_variants: [{ variant_id: v }], existing_unit: { id: unitIds[0] } });
    const fresh = await query<Check>(db(), shop.owner, 'check_imei', shop.shopId, { imei: imei() });
    expect(fresh.data).toMatchObject({ valid: true, existing_unit: null });
    const bad = await query<Check>(db(), shop.owner, 'check_imei', shop.shopId, { imei: '12345' });
    expect(bad.data).toEqual({ valid: false, tac: null, suggested_variants: [], existing_unit: null });
    // Another shop's device is not theirs to see.
    const other = await newShop(db());
    const theirs = await query<Check>(db(), other.owner, 'check_imei', other.shopId, { imei: imeis[0] ?? '' });
    expect(theirs.data.existing_unit).toBeNull();
  });

  it('list_stock_movements pages newest first, with documents and costs', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: v, qty: 5, unit_cost: 1000 }]);
    await receive(db(), shop, [{ variant_id: v, qty: 5, unit_cost: 2000 }]);
    await command(db(), shop.owner, 'adjust_stock', shop.shopId, {
      branch_id: shop.branchId, reason: 'damaged', lines: [{ variant_id: v, qty_delta: -1 }],
    });
    type Move = { qty: number; document: { no: string }; unit_cost: number | null; reason: string | null };
    const first = await query<{ items: Move[]; next_cursor: string | null }>(db(), shop.owner, 'list_stock_movements', shop.shopId, {
      variant_id: v, page: { limit: 2 },
    });
    expect(first.data.items.map((m) => [m.document.no, m.qty, m.unit_cost])).toEqual([
      ['ADJ-000001', -1, 1500],
      ['GR-000002', 5, 2000],
    ]);
    expect(first.data.next_cursor).toBeTruthy();
    const rest = await query<{ items: Move[]; next_cursor: string | null }>(db(), shop.owner, 'list_stock_movements', shop.shopId, {
      variant_id: v, page: { limit: 2, cursor: first.data.next_cursor ?? '' },
    });
    expect(rest.data.items.map((m) => m.document.no)).toEqual(['GR-000001']);
    expect(rest.data.next_cursor).toBeNull();
    const hidden = await query<{ items: Move[] }>(db(), cashier.caller, 'list_stock_movements', shop.shopId, { variant_id: v });
    expect(hidden.data.items.map((m) => m.unit_cost)).toEqual([null, null, null]);
    await expectError(
      query(db(), shop.owner, 'list_stock_movements', shop.shopId, { page: { cursor: 'not-a-cursor' } }),
      'validation_failed',
      { field: 'page.cursor' },
    );
  });

  it('goods receipts: the list, one receipt, and their cost for cost.view only', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const c = (await item(db(), shop)).variantIds[0] ?? '';
    const r = await receive(
      db(),
      shop,
      [
        { variant_id: v, unit_cost: 300000, units: [{ imei1: imei(), condition: 'new' }, { imei1: imei(), condition: 'new' }] },
        { variant_id: c, qty: 10, unit_cost: 1500 },
      ],
      { extra: { supplier_ref: 'INV-7781' } },
    );
    type Listed = { receipt_no: string; lines: number; total_cost: number | null; supplier_ref: string };
    const list = await query<{ items: Listed[] }>(db(), shop.owner, 'list_goods_receipts', shop.shopId);
    expect(list.data.items).toEqual([expect.objectContaining({ receipt_no: 'GR-000001', lines: 2, total_cost: 615000, supplier_ref: 'INV-7781' })]);
    const hidden = await query<{ items: Listed[] }>(db(), cashier.caller, 'list_goods_receipts', shop.shopId);
    expect(hidden.data.items[0]?.total_cost).toBeNull();
    const one = await query<{ lines: { qty: number; unit_cost: number | null; unit_ids: string[] }[] }>(
      db(),
      shop.owner,
      'get_goods_receipt',
      shop.shopId,
      { receipt_id: r.data.receipt_id },
    );
    expect(one.data.lines.map((l) => [l.qty, l.unit_cost, l.unit_ids.length])).toEqual([
      [2, 300000, 2],
      [10, 1500, 0],
    ]);
  });

  it('label data: what the customer pays, with the barcode or the IMEI', async () => {
    const shop = await newShop(db());
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    const c = (await item(db(), shop, { barcode: '6281000000017', sku: 'CHG-20', price: 7900 })).variantIds[0] ?? '';
    const { unitIds, imeis } = await receiveDevices(db(), shop, v, 1);
    type Labels = { labels: { title: string; price: number; barcode: string | null; imei: string | null; sku: string | null; copies: number }[] };
    const labels = await query<Labels>(db(), shop.owner, 'get_label_data', shop.shopId, {
      items: [{ variant_id: c, copies: 3 }, { unit_id: unitIds[0] ?? '' }],
    });
    expect(labels.data.labels).toEqual([
      { title: 'شاحن 20 واط', price: 7900, barcode: '6281000000017', imei: null, serial_no: null, sku: 'CHG-20', copies: 3 },
      { title: 'iPhone 15 · 128GB · أسود', price: 349900, barcode: null, imei: imeis[0], serial_no: null, sku: null, copies: 1 },
    ]);
    // Prices before VAT: the label shows them with it.
    await db().sql(`update app.shops set vat_registered = true, vat_number = '300000000000003' where id = $1`, [shop.shopId]);
    await db().sql(
      `update app.shop_settings set config = config || '{"prices_include_vat": false}'::jsonb where shop_id = $1 and section = 'sales'`,
      [shop.shopId],
    );
    const withVat = await query<Labels>(db(), shop.owner, 'get_label_data', shop.shopId, { items: [{ variant_id: c }] });
    expect(withVat.data.labels[0]?.price).toBe(9085); // 7900 + 15% = 9085
  });

  it('search_global finds devices by IMEI and products by name or barcode', async () => {
    const shop = await newShop(db());
    const v = (await phone(db(), shop)).variantIds[0] ?? '';
    await item(db(), shop, { barcode: '6281000000017' });
    const { imeis, unitIds } = await receiveDevices(db(), shop, v, 1);
    type Results = { results: { type: string; id: string; title: string; subtitle: string; status: string | null }[] };
    const byImei = await query<Results>(db(), shop.owner, 'search_global', shop.shopId, { q: (imeis[0] ?? '').slice(-6) });
    // subtitle is for people, never a code: the IMEI and the branch. status is the code, for the app to name.
    expect(byImei.data.results).toEqual([
      expect.objectContaining({
        type: 'unit',
        id: unitIds[0],
        subtitle: `${imeis[0] ?? ''} · الفرع الرئيسي`,
        status: 'in_stock',
        branch_id: shop.branchId,
      }),
    ]);
    const byName = await query<Results>(db(), shop.owner, 'search_global', shop.shopId, { q: 'iphone' });
    expect(byName.data.results.map((r) => [r.type, r.title, r.subtitle, r.status])).toEqual([['product', 'iPhone 15', 'Apple', null]]);
    const byBarcode = await query<Results>(db(), shop.owner, 'search_global', shop.shopId, { q: '6281000000017', types: ['product'] });
    expect(byBarcode.data.results.map((r) => r.title)).toEqual(['شاحن 20 واط']);
    const none = await query<Results>(db(), shop.owner, 'search_global', shop.shopId, { q: 'iphone', types: ['customer'] });
    expect(none.data.results).toEqual([]);
  });

  it('stock levels: per branch with zeros, all branches, low stock', async () => {
    const shop = await newShop(db());
    const second = await addBranch(db(), shop, 'B02');
    const v = (await item(db(), shop)).variantIds[0] ?? '';
    await command(db(), shop.owner, 'save_variant', shop.shopId, {
      product_id: (await db().sql<{ product_id: string }>('select product_id from app.variants where id = $1', [v]))[0]?.product_id ?? '',
      variant_id: v, version: 1, reorder_point: 5,
    });
    await receive(db(), shop, [{ variant_id: v, qty: 4, unit_cost: 1000 }]);
    type Level = { variant_id: string; branch_id: string; on_hand: number; reorder_point: number | null };
    const all = await query<{ items: Level[] }>(db(), shop.owner, 'get_stock_levels', shop.shopId, { all_branches: true });
    expect(all.data.items.map((l) => [l.branch_id, l.on_hand])).toEqual([
      [shop.branchId, 4],
      [second, 0],
    ]);
    const low = await query<{ items: Level[] }>(db(), shop.owner, 'get_stock_levels', shop.shopId, {
      all_branches: true, low_stock_only: true,
    });
    expect(low.data.items).toHaveLength(2);
    await expectError(query(db(), shop.owner, 'get_stock_levels', shop.shopId), 'validation_failed', { field: 'branch_id' });
  });
});
