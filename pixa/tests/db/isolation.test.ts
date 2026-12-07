// Invariant 13: a shop's data is its own. Row level security on every table
// with a shop_id, read as each kind of caller, and the same through the
// endpoints that take an id from the caller. Inside the shop, a branch's
// documents are its members' (2.3).
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addBranch,
  addMember,
  command,
  expectError,
  newShop,
  pendingInvoice,
  query,
  uuid,
  type Member,
  type Shop,
} from './fixtures.ts';
import { ANON, SERVICE, asUser, setupTestDb, type Caller, type TestDb } from './harness.ts';
import { category, imei, item, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { sell, till, vatShop } from './sales-fixtures.ts';
import type { Json } from '../../src/backend/rpc-error.ts';

const db = setupTestDb();

interface World {
  shop: Shop;
  manager: Member;
  cashier: Member;
  inactive: Member;
  customRoleId: string;
  /** M1: the catalog, a device, its receipt, an adjustment and an open stocktake. */
  categoryId: string;
  productId: string;
  variantId: string;
  chargerId: string;
  unitId: string;
  receiptId: string;
  adjustmentId: string;
  stocktakeId: string;
  /** M2: branch 1's drawer, its counted shift, a sale's invoice and a parked cart. */
  registerId: string;
  shiftId: string;
  documentId: string;
  cartId: string;
  /** The second branch, with a device and documents of its own. */
  branch2: {
    id: string;
    unitId: string;
    imei: string;
    receiptId: string;
    receiptNo: string;
    adjustmentId: string;
    stocktakeId: string;
    shiftId: string;
    documentId: string;
  };
}

/** A shop with a row in every shop table: registered for VAT, for ZATCA's. */
async function populatedShop(d: TestDb): Promise<World> {
  const shop = await vatShop(d);
  const manager = await addMember(d, shop, 'manager', { pin: '2468' });
  const cashier = await addMember(d, shop, 'cashier');
  const inactive = await addMember(d, shop, 'accountant', { active: false });
  await command(d, shop.owner, 'create_attachment', shop.shopId, {
    kind: 'logo',
    entity_type: 'shop',
    storage_path: `${shop.shopId}/logos/logo.png`,
    sha256: 'd'.repeat(64),
    mime: 'image/png',
    bytes: 2048,
  });
  const role = await command<{ role_id: string }>(d, shop.owner, 'create_role', shop.shopId, {
    name: 'مساعد',
    permissions: [{ key: 'pos.sell', mode: 'allow' }],
  });
  await d.sql(
    `insert into app.approvals (shop_id, command, perm_key, requested_by, approver_member_id, requested_value, limit_value)
     values ($1, 'test', 'pos.discount', $2, $3, 900, 500)`,
    [shop.shopId, cashier.memberId, manager.memberId],
  );
  const invoice = await pendingInvoice(d, shop);
  await d.rpc(
    'billing_apply',
    {
      event_id: `evt_${uuid()}`,
      provider: 'demo',
      type: 'payment_succeeded',
      shop_id: shop.shopId,
      invoice_id: invoice.id,
      amount: invoice.total,
      occurred_at: new Date().toISOString(),
    },
    SERVICE,
  );
  // M1: a category, a phone with its TAC and a charger, received; an
  // adjustment; an open stocktake with a count and a scan; an import.
  const categoryId = await category(d, shop, 'جوالات');
  const iphone = await phone(d, shop, { category: categoryId, tac: ['35693803'] });
  const variantId = iphone.variantIds[0] ?? '';
  const chargerId = (await item(d, shop)).variantIds[0] ?? '';
  const devices = await receiveDevices(d, shop, variantId, 2);
  await receive(d, shop, [{ variant_id: chargerId, qty: 10, unit_cost: 1500 }]);
  const own = { branch_id: shop.branchId };
  const adjustment = await command<{ adjustment_id: string }>(d, shop.owner, 'adjust_stock', shop.shopId, {
    ...own, reason: 'damaged', lines: [{ variant_id: chargerId, qty_delta: -1 }],
  });
  const stocktake = await command<{ stocktake_id: string }>(d, shop.owner, 'start_stocktake', shop.shopId, {
    ...own, scope: { kind: 'all' },
  });
  await command(d, shop.owner, 'record_stocktake_counts', shop.shopId, {
    ...own, stocktake_id: stocktake.data.stocktake_id,
    counts: [{ variant_id: chargerId, qty: 9 }], scans: [{ imei: devices.imeis[0] ?? '' }],
  });
  await command(d, shop.owner, 'import_batch', shop.shopId, {
    ...own, kind: 'products', mode: 'commit', rows: [{ kind: 'accessory', name: 'كفر', price: 1000 }],
  });
  // The second branch: devices received, opening stock imported, an
  // adjustment, and an open stocktake with a count and a scan.
  const branch2 = await addBranch(d, shop, 'B02');
  await d.sql(`update app.issuing_units set egs_status = 'simulated' where shop_id = $1`, [shop.shopId]);
  const there = { branch_id: branch2 };
  const devices2 = await receiveDevices(d, shop, variantId, 2, { branch: branch2 });
  await command(d, shop.owner, 'import_batch', shop.shopId, {
    ...there, kind: 'opening_stock', mode: 'commit', rows: [{ variant_id: chargerId, qty: 3, unit_cost: 1500 }],
  });
  const adjustment2 = await command<{ adjustment_id: string }>(d, shop.owner, 'adjust_stock', shop.shopId, {
    ...there, reason: 'damaged', lines: [{ variant_id: chargerId, qty_delta: -1 }],
  });
  const stocktake2 = await command<{ stocktake_id: string }>(d, shop.owner, 'start_stocktake', shop.shopId, {
    ...there, scope: { kind: 'all' },
  });
  await command(d, shop.owner, 'record_stocktake_counts', shop.shopId, {
    ...there, stocktake_id: stocktake2.data.stocktake_id,
    counts: [{ variant_id: chargerId, qty: 2 }], scans: [{ imei: devices2.imeis[0] ?? '' }],
  });
  // M2, in each branch: a shift with its float, a sale of a device and a
  // charger, a cash movement, a parked cart and the receipt sent; counted.
  const m2 = async (branch: string, unitId: string) => {
    const at = { branch_id: branch };
    const t = await till(d, shop, { branch, float: 10000 });
    const sale = await sell(d, shop, t, [{ unit_id: unitId, qty: 1 }, { variant_id: chargerId, qty: 1 }]);
    const receipt = await command<{ attachment_id: string }>(d, shop.owner, 'create_attachment', shop.shopId, {
      kind: 'evidence', entity_type: 'cash_movement', storage_path: `${shop.shopId}/evidence/${uuid()}.jpg`,
      sha256: 'c'.repeat(64), mime: 'image/jpeg', bytes: 2048,
    });
    await command(d, shop.owner, 'record_cash_movement', shop.shopId, {
      ...at, shift_id: t.shiftId, type: 'paid_out', amount: 500, reason: 'مياه', attachment_ids: [receipt.data.attachment_id],
    });
    const cart = await command<{ parked_cart_id: string }>(d, shop.owner, 'park_cart', shop.shopId, {
      ...at, lines: [{ variant_id: chargerId, qty: 1 }],
    });
    await command(d, shop.owner, 'send_receipt', shop.shopId, {
      ...at, document_id: sale.data.document.id, channel: 'whatsapp', phone: '0551234567',
    });
    await command(d, shop.owner, 'submit_shift_count', shop.shopId, {
      ...at, shift_id: t.shiftId, counts: [{ tender: 'cash', counted: 0 }],
    });
    return { registerId: t.registerId, shiftId: t.shiftId, documentId: sale.data.document.id, cartId: cart.data.parked_cart_id };
  };
  const sold1 = await m2(shop.branchId, devices.unitIds[1] ?? '');
  const sold2 = await m2(branch2, devices2.unitIds[0] ?? '');
  return {
    shop, manager, cashier, inactive, customRoleId: role.data.role_id,
    categoryId, productId: iphone.productId, variantId, chargerId, unitId: devices.unitIds[0] ?? '',
    receiptId: devices.receipt.receipt_id, adjustmentId: adjustment.data.adjustment_id,
    stocktakeId: stocktake.data.stocktake_id,
    ...sold1,
    branch2: {
      id: branch2, unitId: devices2.unitIds[1] ?? '', imei: devices2.imeis[1] ?? '',
      receiptId: devices2.receipt.receipt_id, receiptNo: devices2.receipt.receipt_no,
      adjustmentId: adjustment2.data.adjustment_id, stocktakeId: stocktake2.data.stocktake_id,
      shiftId: sold2.shiftId, documentId: sold2.documentId,
    },
  };
}

let a: World;
let b: World;
let shopTables: string[];

beforeAll(async () => {
  a = await populatedShop(db());
  b = await populatedShop(db());
  const rows = await db().sql<{ t: string }>(`
    select c.relname as t from pg_class c
      join pg_attribute x on x.attrelid = c.oid and x.attname = 'shop_id' and not x.attisdropped
     where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p')
     order by 1`);
  shopTables = ['shops', ...rows.map((r) => r.t)];
});

/** How many rows of the shop the caller sees in the table. */
async function visible(as: Caller, table: string, shopId: string): Promise<number> {
  const column = table === 'shops' ? 'id' : 'shop_id';
  const [row] = await db().sqlAs<{ n: number }>(as, `select count(*)::int as n from app.${table} where ${column} = $1`, [shopId]);
  return row?.n ?? -1;
}

/** Tables only the server's services read: no API role has a grant. */
const SERVICE_ONLY = ['outbox'];

async function matrix(as: Caller): Promise<Record<string, { own: number; other: number }>> {
  const out: Record<string, { own: number; other: number }> = {};
  for (const t of shopTables.filter((x) => !SERVICE_ONLY.includes(x))) {
    out[t] = { own: await visible(as, t, a.shop.shopId), other: await visible(as, t, b.shop.shopId) };
  }
  return out;
}

describe('row level security', () => {
  it('covers every app table with a shop_id', () => {
    expect(shopTables).toEqual(
      expect.arrayContaining([
        'shops', 'branches', 'issuing_units', 'registers', 'doc_counters', 'roles', 'role_permissions', 'memberships',
        'membership_branches', 'approvals', 'attachments', 'shop_settings', 'audit_events', 'shop_subscription',
        'shop_addons', 'billing_events', 'subscription_invoices', 'message_credit_ledger',
        // M1
        'categories', 'products', 'product_tac_codes', 'variants', 'variant_costs', 'price_history', 'device_units',
        'unit_imeis', 'unit_costs', 'unit_events', 'stock_movements', 'stock_movement_costs', 'stock_levels',
        'goods_receipts', 'goods_receipt_lines', 'stocktakes', 'stocktake_lines', 'stocktake_counts', 'stocktake_scans',
        'stock_adjustments', 'import_batches',
        // M2
        'shifts', 'shift_counts', 'cash_movements', 'sales', 'parked_carts', 'tax_documents', 'tax_document_lines',
        'line_costs', 'payments', 'unit_sales', 'zatca_documents', 'outbox', 'messages', 'daily_stats',
      ]),
    );
  });

  it("the outbox is the services' alone: no member reads it", async () => {
    for (const caller of [a.shop.owner, a.manager.caller, a.cashier.caller]) {
      await expect(db().sqlAs(caller, 'select 1 from app.outbox limit 1')).rejects.toMatchObject({ code: '42501' });
    }
    const [row] = await db().sql<{ n: number }>('select count(*)::int as n from app.outbox where shop_id = $1', [a.shop.shopId]);
    expect(row?.n).toBeGreaterThan(0);
  });

  it('the owner sees every row of the shop and none of another', async () => {
    const m = await matrix(a.shop.owner);
    for (const [t, v] of Object.entries(m)) {
      expect.soft(v.other, `${t}: another shop's rows`).toBe(0);
      expect.soft(v.own, `${t}: own rows`).toBeGreaterThan(0);
    }
  });

  it('staff see their shop, but the audit log needs audit.view, invoices billing.manage and costs cost.view', async () => {
    const restricted = (perm: 'audit' | 'billing' | 'cost', t: string) =>
      perm === 'audit'
        ? t === 'audit_events'
        : perm === 'cost'
          ? ['variant_costs', 'unit_costs', 'stock_movement_costs', 'line_costs'].includes(t)
          : ['billing_events', 'subscription_invoices'].includes(t);
    for (const [member, hidden] of [
      [a.manager, ['billing']],
      [a.cashier, ['billing', 'audit', 'cost']],
    ] as const) {
      const m = await matrix(member.caller);
      for (const [t, v] of Object.entries(m)) {
        expect.soft(v.other, `${t}: another shop's rows`).toBe(0);
        const shouldHide = hidden.some((h) => restricted(h, t));
        if (shouldHide) expect.soft(v.own, `${t}: hidden from this role`).toBe(0);
        else expect.soft(v.own, `${t}: own rows`).toBeGreaterThan(0);
      }
    }
  });

  it('an inactive member and a stranger see nothing; catalogs stay readable', async () => {
    for (const caller of [a.inactive.caller, asUser(uuid())]) {
      const m = await matrix(caller);
      expect(Object.entries(m).filter(([, v]) => v.own + v.other > 0)).toEqual([]);
      const [features] = await db().sqlAs<{ n: number }>(caller, 'select count(*)::int as n from app.features');
      expect(features?.n).toBeGreaterThan(0);
    }
  });

  it('anon reads no table at all', async () => {
    for (const t of [...shopTables, 'features', 'addons', 'addon_features', 'permissions']) {
      await expect(db().sqlAs(ANON, `select 1 from app.${t} limit 1`), t).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('the hidden columns stay hidden from the shop’s own owner', async () => {
    await expect(
      db().sqlAs(a.shop.owner, 'select pin_hash from app.memberships where shop_id = $1', [a.shop.shopId]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      db().sqlAs(a.shop.owner, 'select card_token_ref from app.shop_subscription where shop_id = $1', [a.shop.shopId]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('approvals are read by the members involved and by audit.view holders only', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    const cashier = await addMember(db(), shop, 'cashier');
    const bystander = await addMember(db(), shop, 'cashier');
    const technician = await addMember(db(), shop, 'technician');
    await db().sql(
      `insert into app.approvals (shop_id, command, perm_key, requested_by, approver_member_id, requested_value, limit_value)
       values ($1, 'test', 'pos.discount', $2, $3, 900, 500)`,
      [shop.shopId, cashier.memberId, shop.ownerMemberId],
    );
    const seen = async (as: Caller) =>
      (await db().sqlAs<{ n: number }>(as, 'select count(*)::int as n from app.approvals where shop_id = $1', [shop.shopId]))[0]?.n;
    expect({
      owner: await seen(shop.owner),
      manager: await seen(manager.caller),
      requester: await seen(cashier.caller),
      bystander: await seen(bystander.caller),
      technician: await seen(technician.caller),
    }).toEqual({ owner: 1, manager: 1, requester: 1, bystander: 0, technician: 0 });
  });

  it('a staff phone is read by its member and by team.manage, through private.member_phone only', async () => {
    const shop = await newShop(db());
    const manager = await addMember(db(), shop, 'manager');
    const cashier = await addMember(db(), shop, 'cashier');
    await db().sql(`update app.memberships set phone = '+966551234567' where id = $1`, [cashier.memberId]);
    const phone = async (as: Caller) =>
      (await db().sqlAs<{ p: string | null }>(as, 'select private.member_phone($1) as p', [cashier.memberId]))[0]?.p;
    expect({
      self: await phone(cashier.caller),
      owner: await phone(shop.owner),
      manager: await phone(manager.caller),
      stranger: await phone(asUser(uuid())),
    }).toEqual({ self: '+966551234567', owner: '+966551234567', manager: null, stranger: null });
    await expect(
      db().sqlAs(shop.owner, 'select phone from app.memberships where id = $1', [cashier.memberId]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('nobody writes a table directly', async () => {
    await expect(
      db().sqlAs(a.shop.owner, `update app.shops set trade_name = 'x' where id = $1`, [a.shop.shopId]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      db().sqlAs(a.shop.owner, `insert into app.roles (shop_id, name) values ($1, 'x')`, [a.shop.shopId]),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

// A member limited to some branches reads the documents of their branches
// only, and the shop's lookups in every branch (contracts 2.3).
describe('branches', () => {
  /** Read in the member's branches. Every other table with a branch_id reads the same in every branch. */
  const DOCUMENTS = [
    'attachments', 'audit_events', 'goods_receipt_lines', 'goods_receipts', 'import_batches', 'stock_adjustments',
    'stock_movement_costs', 'stock_movements', 'stocktake_counts', 'stocktake_lines', 'stocktake_scans', 'stocktakes',
    // M2 (D32)
    'cash_movements', 'daily_stats', 'line_costs', 'messages', 'parked_carts', 'payments', 'sales', 'shift_counts',
    'shifts', 'tax_document_lines', 'tax_documents', 'unit_sales', 'zatca_documents',
  ];
  let branchTables: string[];
  let limitedManager: Member;

  beforeAll(async () => {
    const rows = await db().sql<{ t: string }>(`
      select c.relname as t from pg_class c
        join pg_attribute x on x.attrelid = c.oid and x.attname = 'branch_id' and not x.attisdropped
       where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'p')
       order by 1`);
    branchTables = rows.map((r) => r.t);
    limitedManager = await addMember(db(), a.shop, 'manager', { branches: [a.shop.branchId] });
  });

  /** What the caller sees of each table with a branch_id: rows in branch 1, in none, in branch 2. */
  async function byBranch(as: Caller): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const t of branchTables) {
      for (const [name, branch] of [['B01', a.shop.branchId], ['none', null], ['B02', a.branch2.id]] as const) {
        const [row] = await db().sqlAs<{ n: number }>(
          as,
          `select count(*)::int as n from app.${t} where shop_id = $1 and branch_id is not distinct from $2::uuid`,
          [a.shop.shopId, branch],
        );
        out[`${t} ${name}`] = row?.n ?? -1;
      }
    }
    return out;
  }

  /** The member's view with their branches, and with all branches. */
  async function limitedAndAll(member: Member): Promise<{ limited: Record<string, number>; all: Record<string, number> }> {
    const limited = await byBranch(member.caller);
    await db().sql('update app.memberships set all_branches = true where id = $1', [member.memberId]);
    try {
      return { limited, all: await byBranch(member.caller) };
    } finally {
      await db().sql('update app.memberships set all_branches = false where id = $1', [member.memberId]);
    }
  }

  it("row level security: a member of branch 1 reads none of branch 2's documents, and all its stock and devices", async () => {
    expect(branchTables).toEqual(expect.arrayContaining([...DOCUMENTS, 'stock_levels', 'device_units', 'unit_events']));
    for (const member of [a.cashier, limitedManager]) {
      const { limited, all } = await limitedAndAll(member);
      const hidden = new Set(DOCUMENTS.map((t) => `${t} B02`));
      expect(limited).toEqual(Object.fromEntries(Object.entries(all).map(([k, n]) => [k, hidden.has(k) ? 0 : n])));
      if (member === limitedManager) {
        // With all branches, the manager reads every document of branch 2;
        // with branch 1, still the audit of commands of no branch.
        expect(DOCUMENTS.filter((t) => !(all[`${t} B02`] ?? 0))).toEqual([]);
        expect(limited['audit_events none']).toBeGreaterThan(0);
      }
      // Branch 2's stock, devices and their history; the catalog import, the shop's.
      expect([limited['stock_levels B02'], limited['device_units B02'], limited['unit_events B02']]).not.toContain(0);
      expect(limited['import_batches none']).toBeGreaterThan(0);
    }
  });

  it("the queries: branch 2's documents neither without branch_id nor with it; its stock and devices yes", async () => {
    const as = a.cashier.caller;
    const shopId = a.shop.shopId;
    const mine = { branch_id: a.shop.branchId };
    const theirs = { branch_id: a.branch2.id };
    type Row = { id: string; branch_id: string; on_hand?: number; document?: { id: string } };
    const list = async (name: string, params: { [key: string]: Json } = {}) =>
      (await query<{ items: Row[] }>(db(), as, name, shopId, params)).data.items;

    for (const name of ['list_goods_receipts', 'list_stocktakes', 'list_stock_movements']) {
      for (const params of [{}, mine]) {
        const rows = await list(name, params);
        expect(rows.length, name).toBeGreaterThan(0);
        expect(rows.filter((r) => r.branch_id !== a.shop.branchId), name).toEqual([]);
      }
      await expectError(query(db(), as, name, shopId, theirs), 'branch_not_allowed');
    }
    // Adjustments are read through their movements.
    const adjustments = (await list('list_stock_movements', { doc_type: 'stock_adjustment' })).map((m) => m.document?.id);
    expect(adjustments).toContain(a.adjustmentId);
    expect(adjustments).not.toContain(a.branch2.adjustmentId);
    for (const params of [{}, mine]) {
      await expectError(
        query(db(), as, 'get_goods_receipt', shopId, { ...params, receipt_id: a.branch2.receiptId }),
        'not_found',
        { entity: 'goods_receipt' },
      );
      await expectError(
        query(db(), as, 'get_stocktake', shopId, { ...params, stocktake_id: a.branch2.stocktakeId }),
        'not_found',
        { entity: 'stocktake' },
      );
    }
    // A member of all branches opens them.
    expect((await query(db(), a.manager.caller, 'get_goods_receipt', shopId, { receipt_id: a.branch2.receiptId })).data).toBeTruthy();
    expect((await query(db(), a.manager.caller, 'get_stocktake', shopId, { stocktake_id: a.branch2.stocktakeId })).data).toBeTruthy();

    // The stock of every branch, through all_branches.
    const levels = await list('get_stock_levels', { all_branches: true });
    expect(levels.filter((l) => l.branch_id === a.branch2.id && (l.on_hand ?? 0) > 0).length).toBeGreaterThan(0);
    await expectError(query(db(), as, 'get_stock_levels', shopId, theirs), 'branch_not_allowed');

    // A device of branch 2 by IMEI, with its history and its receipt's number.
    const unit = await query<{
      unit: { id: string; branch_id: string };
      lifeline: { type: string; branch_id: string; document: { type: string; id: string; no: string | null } | null }[];
    }>(db(), as, 'get_unit', shopId, { imei: a.branch2.imei });
    expect(unit.data.unit).toMatchObject({ id: a.branch2.unitId, branch_id: a.branch2.id });
    expect(unit.data.lifeline).toEqual([
      expect.objectContaining({
        type: 'received',
        branch_id: a.branch2.id,
        document: { type: 'goods_receipt', id: a.branch2.receiptId, no: a.branch2.receiptNo },
      }),
    ]);
    const checked = await query<{ existing_unit: Json }>(db(), as, 'check_imei', shopId, { imei: a.branch2.imei });
    expect(checked.data.existing_unit).toEqual({ id: a.branch2.unitId, status: 'in_stock', branch_id: a.branch2.id });
    const found = await query<{ results: { id: string; branch_id: string | null }[] }>(db(), as, 'search_global', shopId, {
      q: a.branch2.imei,
    });
    expect(found.data.results).toEqual([expect.objectContaining({ type: 'unit', id: a.branch2.unitId, branch_id: a.branch2.id })]);
    expect((await list('list_units', { q: a.branch2.imei })).map((u) => u.id)).toEqual([a.branch2.unitId]);

    // M2 (D32): the sales ledger and the shifts of branch 1 only.
    for (const params of [{}, mine]) {
      const docs = await list('list_sales_documents', params);
      expect(docs.map((d) => d.id)).toEqual([a.documentId]);
    }
    await expectError(query(db(), as, 'list_sales_documents', shopId, theirs), 'branch_not_allowed');
    await expectError(query(db(), as, 'get_document', shopId, { document_id: a.branch2.documentId }), 'not_found', {
      entity: 'document',
    });
    await expectError(query(db(), as, 'get_shift', shopId, { shift_id: a.branch2.shiftId }), 'not_found', { entity: 'shift' });
    await expectError(
      command(db(), as, 'submit_shift_count', shopId, { shift_id: a.branch2.shiftId, counts: [{ tender: 'cash', counted: 0 }] }),
      'branch_not_allowed',
    );
    expect((await query(db(), a.manager.caller, 'get_document', shopId, { document_id: a.branch2.documentId })).data).toBeTruthy();
    const today = await query<{ open_shifts: { id: string }[] }>(db(), as, 'get_today', shopId, { all_branches: true });
    expect(today.data.open_shifts.map((x) => x.id)).toEqual([a.shiftId]);
  });
});

describe('ids from another shop', () => {
  it('another shop: shop_not_member, for commands and queries', async () => {
    await expectError(query(db(), a.shop.owner, 'get_shop', b.shop.shopId), 'shop_not_member');
    await expectError(
      command(db(), a.shop.owner, 'update_settings', b.shop.shopId, { section: 'sales', version: 1, values: {} }),
      'shop_not_member',
    );
    await expectError(db().rpc('get_session', { shop_id: b.shop.shopId }, a.shop.owner), 'shop_not_member');
  });

  it("another shop's role: not_found", async () => {
    await expectError(
      command(db(), a.shop.owner, 'update_role', a.shop.shopId, { role_id: b.customRoleId, version: 1, name: 'x' }),
      'not_found',
      { entity: 'role' },
    );
    await expectError(command(db(), a.shop.owner, 'delete_role', a.shop.shopId, { role_id: b.customRoleId }), 'not_found', {
      entity: 'role',
    });
    await expectError(
      command(db(), a.shop.owner, 'create_role', a.shop.shopId, { name: 'نسخة', copy_from_role_id: b.customRoleId, permissions: [] }),
      'not_found',
      { entity: 'role' },
    );
  });

  it("another shop's branch, a branch not assigned, and an inactive branch", async () => {
    const second = a.branch2.id;
    const closed = await addBranch(db(), a.shop, 'B03', { active: false });
    const params = { section: 'sales', version: 1, values: {} };
    await expectError(
      command(db(), a.shop.owner, 'update_settings', a.shop.shopId, { ...params, branch_id: b.shop.branchId }),
      'branch_not_allowed',
    );
    await expectError(query(db(), a.cashier.caller, 'get_shop', a.shop.shopId, { branch_id: second }), 'branch_not_allowed');
    await expectError(query(db(), a.shop.owner, 'get_shop', a.shop.shopId, { branch_id: closed }), 'branch_inactive');
    expect((await query(db(), a.shop.owner, 'get_shop', a.shop.shopId, { branch_id: second })).data).toBeTruthy();
  });

  it('a branch over the quota answers queries and refuses commands', async () => {
    const shop = await newShop(db());
    const over = await addBranch(db(), shop, 'B02', { addon: 'canceled' });
    expect((await query(db(), shop.owner, 'get_shop', shop.shopId, { branch_id: over })).data).toBeTruthy();
    await expectError(
      command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 1, values: {}, branch_id: over }),
      'quota_exceeded',
      { quota: 'branches', limit: 1 },
    );
    const session = await db().rpc<{ active: { branches: { id: string; operable: boolean }[] } }>(
      'get_session',
      { shop_id: shop.shopId },
      shop.owner,
    );
    expect(session.data.active.branches.find((x) => x.id === over)?.operable).toBe(false);
  });

  it("another shop's catalog, devices and documents: not_found", async () => {
    const cases: [string, 'command' | 'query', { [key: string]: Json }, string][] = [
      ['get_product', 'query', { product_id: b.productId }, 'product'],
      ['get_unit', 'query', { unit_id: b.unitId }, 'unit'],
      ['get_goods_receipt', 'query', { receipt_id: b.receiptId }, 'goods_receipt'],
      ['get_stocktake', 'query', { stocktake_id: b.stocktakeId }, 'stocktake'],
      ['get_label_data', 'query', { items: [{ variant_id: b.variantId }] }, 'variant'],
      ['update_product', 'command', { product_id: b.productId, version: 1, name: 'x' }, 'product'],
      ['save_variant', 'command', { product_id: b.productId, identity: 'imei', price: 1 }, 'product'],
      ['archive_catalog_item', 'command', { entity: 'product', id: b.productId, archived: true }, 'product'],
      ['save_category', 'command', { name: 'x', parent_id: b.categoryId }, 'category'],
      ['create_product', 'command', {
        kind: 'accessory', name: 'x', tracking: 'quantity', category_id: b.categoryId, variants: [{ identity: 'none', price: 1 }],
      }, 'category'],
      ['receive_goods', 'command', { lines: [{ variant_id: b.chargerId, qty: 1, unit_cost: 1 }] }, 'variant'],
      ['update_unit', 'command', { unit_id: b.unitId, version: 1, grade: 'A' }, 'unit'],
      ['correct_unit_imei', 'command', { unit_id: b.unitId, imei1: imei(), reason: 'x' }, 'unit'],
      ['adjust_stock', 'command', { reason: 'damaged', lines: [{ unit_id: b.unitId }] }, 'unit'],
      ['start_stocktake', 'command', { scope: { kind: 'variants', ids: [b.chargerId] } }, 'variant'],
      ['record_stocktake_counts', 'command', { stocktake_id: b.stocktakeId, counts: [] }, 'stocktake'],
      ['cancel_stocktake', 'command', { stocktake_id: b.stocktakeId, reason: 'x' }, 'stocktake'],
      // M2
      ['get_document', 'query', { document_id: b.documentId }, 'document'],
      ['get_shift', 'query', { shift_id: b.shiftId }, 'shift'],
      ['price_cart', 'query', { branch_id: a.shop.branchId, lines: [{ variant_id: b.chargerId, qty: 1 }] }, 'variant'],
      ['get_pos_context', 'query', { branch_id: a.shop.branchId, register_id: b.registerId }, 'register'],
      ['save_register', 'command', { register_id: b.registerId, name: 'x' }, 'register'],
      ['open_shift', 'command', { register_id: b.registerId, opening_counted: 0 }, 'register'],
      ['record_cash_movement', 'command', { shift_id: b.shiftId, type: 'paid_in', amount: 1, reason: 'x' }, 'shift'],
      ['park_cart', 'command', { lines: [{ variant_id: b.chargerId, qty: 1 }] }, 'variant'],
      ['discard_parked_cart', 'command', { parked_cart_id: b.cartId }, 'parked_cart'],
      ['complete_sale', 'command', {
        register_id: b.registerId, lines: [{ variant_id: a.chargerId, qty: 1 }], payments: [], invoice: { subtype: 'simplified' },
      }, 'register'],
      ['complete_sale', 'command', {
        register_id: a.registerId, lines: [{ variant_id: b.chargerId, qty: 1 }], payments: [], invoice: { subtype: 'simplified' },
      }, 'variant'],
      ['send_receipt', 'command', { document_id: b.documentId, channel: 'whatsapp', phone: '0551234567' }, 'document'],
      ['submit_shift_count', 'command', { shift_id: b.shiftId, counts: [{ tender: 'cash', counted: 0 }] }, 'shift'],
      ['request_shift_recount', 'command', { shift_id: b.shiftId, reason: 'x' }, 'shift'],
      ['close_shift', 'command', { shift_id: b.shiftId, float_kept: 0 }, 'shift'],
    ];
    for (const [name, kind, params, entity] of cases) {
      const call =
        kind === 'command'
          ? command(db(), a.shop.owner, name, a.shop.shopId, { branch_id: a.shop.branchId, ...params })
          : query(db(), a.shop.owner, name, a.shop.shopId, params);
      await expectError(call, 'not_found', { entity });
    }
    // A device of another shop is not one of ours, by IMEI either.
    const [theirs] = await db().sql<{ imei1: string }>('select imei1 from app.device_units where id = $1', [b.unitId]);
    await expectError(query(db(), a.shop.owner, 'get_unit', a.shop.shopId, { imei: theirs?.imei1 ?? '' }), 'imei_not_found');
  });

  it('an inactive member: member_inactive', async () => {
    await expectError(query(db(), a.inactive.caller, 'get_shop', a.shop.shopId), 'member_inactive');
  });
});
