// The demo database and its tools (contracts, the demo section). PGlite only:
// db/pglite/demo.sql is not a migration, and production has none of it
// (catalog.test.ts checks that on both engines).
import { beforeAll, describe, expect, inject, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { DAY, expectError, newShop, pendingInvoice, plus, uuid } from './fixtures.ts';
import { asUser, setupTestDb, type Caller } from './harness.ts';
import { DEMO_SQL, readSql } from './paths.ts';

const db = setupTestDb();
const onPglite = inject('pixaDb').engine === 'pglite';

/** The five personas: users with fixed ids. The PGlite adapter sends the active one's id. */
const PERSONAS = {
  owner: 'de000000-0000-4000-8000-000000000001',
  manager: 'de000000-0000-4000-8000-000000000002',
  cashier: 'de000000-0000-4000-8000-000000000003',
  technician: 'de000000-0000-4000-8000-000000000004',
  accountant: 'de000000-0000-4000-8000-000000000005',
} as const;
type Persona = keyof typeof PERSONAS;
const as = (persona: Persona): Caller => asUser(PERSONAS[persona]);
const OWNER = as('owner');

function demo<T = Record<string, unknown>>(name: string, params: { [key: string]: Json } = {}, by: Caller = OWNER) {
  return db().rpc<T>(name, { idempotency_key: uuid(), ...params }, by);
}

interface Session {
  user: { id: string; name: string };
  memberships: { shop_id: string; role: string; branch_ids: string[] | 'all' }[];
  active: { shop_id: string; member_id: string; shop_mode: string; permissions: { key: string }[] } | null;
}

const session = async (by: Caller = OWNER, shopId?: string) =>
  (await db().rpc<Session>('get_session', shopId ? { shop_id: shopId } : {}, by)).data;

const demoShop = async () => {
  const [row] = await db().sql<{ shop_id: string | null }>('select shop_id from private.demo_state');
  return row?.shop_id ?? null;
};

/** The seed's shifts (open ones among them) and sales documents. */
const sales = async () =>
  (
    await db().sql<{ shifts: number; open: number; documents: number }>(
      `select (select count(*)::int from app.shifts) as shifts,
              (select count(*)::int from app.shifts where status = 'open') as open,
              (select count(*)::int from app.tax_documents) as documents`,
    )
  )[0];

describe.runIf(onPglite)('the demo', () => {
  beforeAll(async () => {
    await db().exec(readSql(DEMO_SQL));
    await db().refreshCatalog();
    await db().sql(`select private.demo_install('standard')`);
  });

  it('installs on an empty database only', async () => {
    await expect(db().sql(`select private.demo_install('standard')`)).rejects.toThrow(/empty database/);
  });

  it('the first boot moves the clock back to the seed; later boots do not', async () => {
    // The snapshot was built a while ago.
    await db().sql(`update private.demo_state set seeded_at = seeded_at - interval '10 days'`);
    const [first] = await db().sql<{ r: { now: string; seeded_at: string } }>('select private.demo_boot() as r');
    expect(Math.abs(Date.parse(first?.r.now ?? '') - Date.parse(first?.r.seeded_at ?? ''))).toBeLessThan(5_000);
    const [again] = await db().sql<{ r: { now: string } }>('select private.demo_boot() as r');
    expect(Math.abs(Date.parse(again?.r.now ?? '') - Date.parse(first?.r.now ?? ''))).toBeLessThan(5_000);
    // demo_set_clock reset returns to the boot's time, not real time.
    await demo('demo_set_clock', { action: 'advance', seconds: 3600 });
    const reset = await demo<{ now: string }>('demo_set_clock', { action: 'reset' });
    expect(Math.abs(Date.parse(reset.data.now) - Date.parse(first?.r.now ?? ''))).toBeLessThan(5_000);
    // The other tests run at real time (the harness puts offset_by back to 0).
    await db().sql(`update private.clock set base_offset = interval '0'`);
  });

  it('the owner persona owns «النخبة للجوالات», in day 4 of the trial, with its staff', async () => {
    const s = await session();
    expect(s.user).toEqual({ id: PERSONAS.owner, name: 'عبدالله', phone: null });
    expect(s.active?.shop_id).toBe(await demoShop());
    expect(s.active?.shop_mode).toBe('full');
    const [shop] = await db().sql<{ trade_name: string; days_left: number; roles: number; units: string[] }>(
      `select s.trade_name,
              extract(day from x.trial_ends_at - private.clock_now())::int as days_left,
              (select count(*)::int from app.roles r where r.shop_id = s.id) as roles,
              (select array_agg(distinct u.egs_status) from app.issuing_units u where u.shop_id = s.id) as units
         from app.shops s join app.shop_subscription x on x.shop_id = s.id`,
    );
    expect(shop).toEqual({ trade_name: 'النخبة للجوالات', days_left: 10, roles: 6, units: ['simulated'] });
    const members = await db().sql<{ user_id: string; role: string; display_name: string; all_branches: boolean; pin: boolean }>(
      `select m.user_id, r.key as role, m.display_name, m.all_branches, m.pin_hash is not null as pin
         from app.memberships m join app.roles r on r.id = m.role_id order by m.user_id`,
    );
    expect(members).toEqual([
      { user_id: PERSONAS.owner, role: 'owner', display_name: 'عبدالله', all_branches: true, pin: true },
      { user_id: PERSONAS.manager, role: 'manager', display_name: 'نورة', all_branches: true, pin: true },
      { user_id: PERSONAS.cashier, role: 'cashier', display_name: 'فهد', all_branches: false, pin: false },
      { user_id: PERSONAS.technician, role: 'technician', display_name: 'ماجد', all_branches: false, pin: false },
      { user_id: PERSONAS.accountant, role: 'accountant', display_name: 'ريم', all_branches: true, pin: false },
    ]);
  });

  it('M1: the catalog and the stock of two branches, made through the commands by the personas', async () => {
    const shopId = (await demoShop()) ?? '';
    const [docs] = await db().sql<{ branches: string[]; products: number; receipts: string[]; adjustments: string[]; stocktakes: string[] }>(
      `select (select array_agg(b.code order by b.ordinal) from app.branches b where b.shop_id = $1) as branches,
              (select count(*)::int from app.products p where p.shop_id = $1) as products,
              (select array_agg(g.receipt_no || ' ' || g.kind || ' ' || m.display_name order by g.receipt_no)
                 from app.goods_receipts g join app.memberships m on m.id = g.member_id where g.shop_id = $1) as receipts,
              (select array_agg(a.adjustment_no || ' ' || a.reason order by a.adjustment_no)
                 from app.stock_adjustments a where a.shop_id = $1) as adjustments,
              (select array_agg(s.stocktake_no || ' ' || s.status) from app.stocktakes s where s.shop_id = $1) as stocktakes`,
      [shopId],
    );
    expect(docs).toEqual({
      branches: ['B01', 'B02'],
      products: 13,
      receipts: ['GR-000001 opening_balance عبدالله', 'GR-000002 purchase نورة', 'GR-000003 purchase فهد', 'GR-000004 purchase نورة'],
      adjustments: ['ADJ-000001 damaged', 'ADJ-000002 mark_faulty', 'ADJ-000003 stocktake'],
      stocktakes: ['ST-000001 applied'],
    });
    const devices = await db().sql<{ code: string; status: string; n: number }>(
      `select b.code, u.status, count(*)::int as n from app.device_units u join app.branches b on b.id = u.branch_id
        group by 1, 2 order by 1, 2`,
    );
    // M2 sold seven devices in B01 and two in B02.
    expect(devices).toEqual([
      { code: 'B01', status: 'in_stock', n: 13 },
      { code: 'B01', status: 'sold', n: 7 },
      { code: 'B02', status: 'faulty', n: 1 },
      { code: 'B02', status: 'in_stock', n: 3 },
      { code: 'B02', status: 'sold', n: 2 },
    ]);
    // D9: one average per variant across both branches, rounded half up. A
    // sale moves qty_basis and leaves the average: A55's 117500 is the two
    // left of B01's three at 118000 with B02's two at 117000.
    const averages = await db().sql<{ sku: string; avg_cost: number; qty_basis: number }>(
      `select v.sku, c.avg_cost::int as avg_cost, c.qty_basis::int as qty_basis
         from app.variant_costs c join app.variants v on v.id = c.variant_id
        where v.sku in ('IP15-128-BK', 'ACC-CHG20', 'ACC-CASE15', 'A55-128-NV', 'IP13-128-WH') order by v.sku`,
    );
    expect(averages).toEqual([
      { sku: 'A55-128-NV', avg_cost: 117500, qty_basis: 3 },
      { sku: 'ACC-CASE15', avg_cost: 1814, qty_basis: 50 },
      { sku: 'ACC-CHG20', avg_cost: 4530, qty_basis: 31 },
      { sku: 'IP13-128-WH', avg_cost: 0, qty_basis: 0 },
      { sku: 'IP15-128-BK', avg_cost: 283400, qty_basis: 3 },
    ]);
    // The cashier counted B01's accessories after the day's sales: one case short.
    const counted = await db().sql<{ sku: string; variance: number }>(
      `select v.sku, l.variance from app.stocktake_lines l join app.variants v on v.id = l.variant_id
        where l.variance <> 0`,
    );
    expect(counted).toEqual([{ sku: 'ACC-CASE15', variance: -1 }]);
    // The used iPhones came with the manager's approval.
    const [approval] = await db().sql<{ perm_key: string; requester: string; approver: string }>(
      `select a.perm_key, r.display_name as requester, x.display_name as approver
         from app.approvals a join app.memberships r on r.id = a.requested_by join app.memberships x on x.id = a.approver_member_id
        where a.perm_key = 'inventory.receive'`,
    );
    expect(approval).toEqual({ perm_key: 'inventory.receive', requester: 'فهد', approver: 'نورة' });
    // Each persona sees what its role and branches allow.
    const [b02] = await db().sql<{ id: string }>(`select id from app.branches where code = 'B02'`);
    const levels = (persona: Persona, branch?: string) =>
      db().rpc<{ items: { on_hand: number; faulty: number }[] }>(
        'get_stock_levels',
        { shop_id: shopId, ...(branch ? { branch_id: branch } : { all_branches: true }) },
        as(persona),
      );
    expect((await levels('manager', b02?.id)).data.items.reduce((n, l) => n + l.on_hand, 0)).toBe(43);
    await expectError(levels('cashier', b02?.id), 'branch_not_allowed');
    const costs = async (persona: Persona) =>
      (
        await db().rpc<{ items: { variants: { avg_cost: number | null }[] }[] }>('list_products', { shop_id: shopId }, as(persona))
      ).data.items.flatMap((p) => p.variants.map((v) => v.avg_cost));
    expect((await costs('cashier')).every((c) => c === null)).toBe(true);
    expect((await costs('accountant')).some((c) => c !== null)).toBe(true);
  });

  it("M2: shifts and sales on days 2 and 3 and today, through the commands, on the shop's calendar", async () => {
    const shopId = (await demoShop()) ?? '';
    // Days 2 and 3 in the afternoon and evening, whatever the time of the
    // build; today's (their hours are the build's) still open.
    const shifts = await db().sql(
      `select s.shift_no, b.code as branch, s.status, o.display_name as opened_by, c.display_name as closed_by,
              to_char(s.opened_at at time zone 'Asia/Riyadh', 'HH24:MI') || '–' ||
                to_char(s.closed_at at time zone 'Asia/Riyadh', 'HH24:MI') as hours,
              s.variance::int as variance, s.recount_no
         from app.shifts s join app.branches b on b.id = s.branch_id
         join app.memberships o on o.id = s.opened_by left join app.memberships c on c.id = s.closed_by
        order by s.shift_no`,
    );
    expect(shifts).toEqual([
      { shift_no: 'SH-000001', branch: 'B01', status: 'closed', opened_by: 'فهد', closed_by: 'فهد', hours: '14:00–22:30', variance: 0, recount_no: 0 },
      // Ten riyals short twice: the manager closed it.
      { shift_no: 'SH-000002', branch: 'B01', status: 'closed', opened_by: 'فهد', closed_by: 'نورة', hours: '13:30–22:30', variance: -1000, recount_no: 1 },
      { shift_no: 'SH-000003', branch: 'B02', status: 'closed', opened_by: 'نورة', closed_by: 'نورة', hours: '14:00–21:30', variance: 0, recount_no: 0 },
      { shift_no: 'SH-000004', branch: 'B01', status: 'open', opened_by: 'فهد', closed_by: null, hours: null, variance: null, recount_no: 0 },
      { shift_no: 'SH-000005', branch: 'B02', status: 'open', opened_by: 'نورة', closed_by: null, hours: null, variance: null, recount_no: 0 },
    ]);

    // Today's: on the day the open shifts opened (the seed's).
    const [docs] = await db().sql<{ numbers: string[]; today: number; split: number; discounted: number; signed: boolean }>(
      `select array_agg(d.document_no order by d.document_no) as numbers,
              count(*) filter (where (d.issued_at at time zone 'Asia/Riyadh')::date
                                     = (select (max(s.opened_at) at time zone 'Asia/Riyadh')::date
                                          from app.shifts s where s.status = 'open'))::int as today,
              count(*) filter (where (select count(*) from app.payments p where p.document_id = d.id) > 1)::int as split,
              count(*) filter (where d.discount_total > 0)::int as discounted,
              bool_and(exists (select 1 from app.zatca_documents z where z.document_id = d.id and z.status = 'simulated')) as signed
         from app.tax_documents d`,
    );
    expect(docs).toEqual({
      numbers: [...Array.from({ length: 10 }, (_, i) => `B01-${String(i + 1).padStart(6, '0')}`), 'B02-000001', 'B02-000002', 'B02-000003'],
      today: 4,
      split: 5,
      discounted: 5,
      signed: true,
    });
    // فهد's discount over his 5% came with نورة's PIN.
    const [discount] = await db().sql<{ requested: number; limit: number; requester: string; approver: string }>(
      `select a.requested_value::int as requested, a.limit_value::int as limit, r.display_name as requester,
              x.display_name as approver
         from app.approvals a join app.memberships r on r.id = a.requested_by join app.memberships x on x.id = a.approver_member_id
        where a.perm_key = 'pos.discount'`,
    );
    expect(discount).toEqual({ requested: 607, limit: 500, requester: 'فهد', approver: 'نورة' });
    const [parked] = await db().sql<{ label: string; lines: number }>(
      'select label, jsonb_array_length(lines)::int as lines from app.parked_carts',
    );
    expect(parked).toEqual({ label: 'زبون يعود بعد قليل', lines: 2 });
    // The cashier sees his open shift's sales, not the closed ones.
    const [b01] = await db().sql<{ id: string }>(`select id from app.branches where code = 'B01'`);
    const mine = await db().rpc<{ items: { document_no: string }[] }>(
      'list_sales_documents',
      { shop_id: shopId, branch_id: b01?.id ?? '' },
      as('cashier'),
    );
    expect(mine.data.items.map((d) => d.document_no).sort()).toEqual(['B01-000008', 'B01-000009', 'B01-000010']);
    expect(await db().sql('select invariant from private.invariant_violations()')).toEqual([]);
  });

  it.each(['manager', 'cashier', 'technician', 'accountant'] as const)('the %s persona acts as its own member', async (persona) => {
    const s = await session(as(persona));
    const [member] = await db().sql<{ id: string; display_name: string }>(
      'select id, display_name from app.memberships where user_id = $1',
      [PERSONAS[persona]],
    );
    expect(s.user.name).toBe(member?.display_name);
    expect(s.memberships.map((m) => m.role)).toEqual([persona]);
    expect(s.active?.member_id).toBe(member?.id);
  });

  it('a persona has its role, not the owner\'s', async () => {
    const s = await session(as('cashier'));
    expect(s.active?.permissions.map((p) => p.key)).not.toContain('shop.settings');
    await expectError(
      db().rpc('update_settings', { idempotency_key: uuid(), shop_id: s.active?.shop_id ?? '', section: 'sales', version: 1, values: {} }, as('cashier')),
      'permission_denied',
    );
  });

  it('only the personas use the demo tools', async () => {
    const stranger = asUser(uuid());
    await expectError(demo('demo_set_clock', { action: 'reset' }, stranger), 'shop_not_member');
    await expectError(demo('demo_reset', {}, stranger), 'shop_not_member');
    // Any persona may.
    const now = await demo<{ now: string }>('demo_set_clock', { action: 'reset' }, as('cashier'));
    expect(now.data.now).toBeTruthy();
  });

  it('toggles add-ons and the plan, even in read-only mode', async () => {
    const off = await demo<{ features: { key: string; entitled: boolean }[]; shop_mode: string }>('demo_toggle_addon', {
      addon_key: 'repairs',
      state: 'canceled',
    });
    expect(off.data.features.find((f) => f.key === 'repairs')?.entitled).toBe(false);
    const lapsed = await demo<{ shop_mode: string }>('demo_toggle_addon', { addon_key: 'base', state: 'lapsed' });
    expect(lapsed.data.shop_mode).toBe('read_only');
    const grace = await demo<{ shop_mode: string }>('demo_toggle_addon', { addon_key: 'base', state: 'past_due' });
    expect(grace.data.shop_mode).toBe('full');
    const back = await demo<{ features: { key: string; entitled: boolean }[] }>('demo_toggle_addon', {
      addon_key: 'repairs',
      state: 'active',
    });
    expect(back.data.features.find((f) => f.key === 'repairs')?.entitled).toBe(true);
    await demo('demo_toggle_addon', { addon_key: 'base', state: 'trialing' });
    await expectError(demo('demo_toggle_addon', { addon_key: 'repairs', state: 'active', quantity: 2 }), 'validation_failed', {
      field: 'quantity',
    });
  });

  it('an add-on added back in the shop’s trial joins that trial, until it ends', async () => {
    const shop = await demoShop();
    const [plan] = await db().sql<{ status: string; ends: string }>(
      `select s.status, s.trial_ends_at::text as ends from app.shop_subscription s where s.shop_id = $1`,
      [shop],
    );
    expect(plan?.status).toBe('trialing');
    await demo('demo_toggle_addon', { addon_key: 'online_store', state: 'canceled' });
    await demo('demo_toggle_addon', { addon_key: 'online_store', state: 'trialing' });
    const [addon] = await db().sql<{ status: string; ends: string }>(
      `select sa.status, sa.trial_ends_at::text as ends from app.shop_addons sa where sa.shop_id = $1 and sa.addon_key = 'online_store'`,
      [shop],
    );
    expect(addon).toEqual({ status: 'trialing', ends: plan?.ends });
  });

  it('extra branches cannot go below the branches in use', async () => {
    // The seed's shop has two branches: «فرع الملز» is its paid extra branch.
    const two = await demo<{ features: { key: string; entitled: boolean }[] }>('demo_toggle_addon', {
      addon_key: 'extra_branch',
      state: 'active',
      quantity: 2,
    });
    expect(two.data.features.find((f) => f.key === 'transfers')?.entitled).toBe(true);
    await expectError(demo('demo_toggle_addon', { addon_key: 'extra_branch', state: 'active', quantity: 0 }), 'addon_quantity_below_usage', {
      used: 2,
    });
  });

  it('advances, freezes and resets the clock', async () => {
    const before = await demo<{ now: string }>('demo_set_clock', { action: 'reset' });
    const later = await demo<{ now: string }>('demo_set_clock', { action: 'advance', seconds: 15 * 86400 });
    expect(Date.parse(later.data.now) - Date.parse(before.data.now)).toBeGreaterThanOrEqual(15 * DAY);
    // Day 4 + 15: the trial is over.
    expect((await session()).active?.shop_mode).toBe('read_only');
    const frozen = await demo<{ now: string }>('demo_set_clock', { action: 'freeze', at: '2027-03-01T09:00:00Z' });
    expect(frozen.data.now).toBe('2027-03-01T09:00:00+00:00');
    const step = await demo<{ now: string }>('demo_set_clock', { action: 'advance', seconds: 60 });
    expect(step.data.now).toBe('2027-03-01T09:01:00+00:00');
    await demo('demo_set_clock', { action: 'reset' });
    expect((await session()).active?.shop_mode).toBe('full');
    await expectError(demo('demo_set_clock', { action: 'advance' }), 'validation_failed', { field: 'seconds' });
    await expectError(demo('demo_set_clock', { action: 'reset', at: '2027-03-01T09:00:00Z' }), 'validation_failed', { field: 'at' });
  });

  it('simulates a payment for a pending invoice', async () => {
    const shop = { shopId: (await demoShop()) ?? '' } as never;
    const invoice = await pendingInvoice(db(), shop);
    const paid = await demo<{ applied: boolean; result: { applied: boolean } }>('demo_simulate_payment', {
      checkout_id: invoice.id,
      outcome: 'paid',
    });
    expect(paid.data).toMatchObject({ applied: true, result: { applied: true } });
    await expectError(demo('demo_simulate_payment', { invoice_id: invoice.id, outcome: 'paid' }), 'state_conflict', {
      state: 'paid',
    });
    await expectError(demo('demo_simulate_payment', { order_id: uuid(), outcome: 'paid' }), 'not_found', { entity: 'order' });
    await expectError(
      demo('demo_simulate_payment', { invoice_id: invoice.id, order_id: uuid(), outcome: 'paid' }),
      'validation_failed',
      { rule: 'exactly_one' },
    );
    const failing = await pendingInvoice(db(), shop);
    const failed = await demo<{ result: { subscription: { status: string } } }>('demo_simulate_payment', {
      invoice_id: failing.id,
      outcome: 'failed',
    });
    expect(failed.data.result.subscription.status).toBeTruthy();
  });

  it('a second shop of the owner persona gets the staff personas, and does not take over the demo', async () => {
    const before = await demoShop();
    const created = await db().rpc<{ shop_id: string }>(
      'create_shop',
      { idempotency_key: uuid(), trade_name: 'محل الزائر', vat_registered: false, branch: { name: 'الرئيسي' } },
      OWNER,
    );
    expect(await demoShop()).toBe(before);
    const s = await session(as('technician'), created.data.shop_id);
    expect(s.active?.shop_id).toBe(created.data.shop_id);
    expect(s.memberships).toHaveLength(2);
  });

  it.each(['busy', 'empty', 'standard'] as const)('resets to the %s scenario', async (scenario) => {
    // Any persona may reset; the demo starts again as the owner.
    const res = await demo<{ shop_id: string | null; persona: string; reset_at: string }>('demo_reset', { scenario }, as('manager'));
    expect(res.data.persona).toBe('owner');
    expect(res.data.shop_id).toBe(await demoShop());
    const [counts] = await db().sql<{ shops: number; members: number; invoices: number; paid_addons: number; next_no: number }>(
      `select (select count(*)::int from app.shops) as shops,
              (select count(*)::int from app.memberships) as members,
              (select count(*)::int from app.subscription_invoices) as invoices,
              (select count(*)::int from app.shop_addons where status = 'active') as paid_addons,
              (select next_no::int from private.platform_series) as next_no`,
    );
    if (scenario === 'empty') {
      expect(res.data.shop_id).toBeNull();
      expect(counts).toEqual({ shops: 0, members: 0, invoices: 0, paid_addons: 0, next_no: 1 });
      expect((await session()).active).toBeNull();
      // The visitor signs up and opens a shop: it becomes the demo's, with its staff.
      const created = await db().rpc<{ shop_id: string }>(
        'create_shop',
        { idempotency_key: uuid(), trade_name: 'محلي', vat_registered: false, branch: { name: 'الرئيسي' } },
        OWNER,
      );
      expect(await demoShop()).toBe(created.data.shop_id);
      expect((await session()).active?.shop_id).toBe(created.data.shop_id);
      const technician = await session(as('technician'));
      expect(technician).toMatchObject({ user: { name: 'ماجد' }, active: { shop_id: created.data.shop_id } });
    } else if (scenario === 'busy') {
      // The extra branch paid in the trial, then two months of the plan, repairs, accounting and the branch.
      expect(counts).toEqual({ shops: 1, members: 5, invoices: 3, paid_addons: 3, next_no: 4 });
      expect((await session()).active?.shop_mode).toBe('full');
      const [stock] = await db().sql<{ receipts: number; units: number }>(
        `select (select count(*)::int from app.goods_receipts) as receipts, (select count(*)::int from app.device_units) as units`,
      );
      expect(stock).toEqual({ receipts: 4, units: 26 });
      // The first days, a shift a day in each branch in the last five, and today's.
      expect(await sales()).toEqual({ shifts: 15, open: 2, documents: 31 });
    } else {
      // The extra branch is paid, the plan still in its trial.
      expect(counts).toEqual({ shops: 1, members: 5, invoices: 1, paid_addons: 1, next_no: 2 });
      expect(await sales()).toEqual({ shifts: 5, open: 2, documents: 13 });
      expect((await session()).user.name).toBe('عبدالله');
      expect(Date.parse(res.data.reset_at)).toBeLessThanOrEqual(Date.parse(plus(new Date().toISOString(), 5_000)));
    }
  });

  it('a reset replays like any command', async () => {
    const key = uuid();
    const first = await db().rpc('demo_reset', { idempotency_key: key }, OWNER);
    const again = await db().rpc('demo_reset', { idempotency_key: key }, OWNER);
    expect(again.meta.replayed).toBe(true);
    expect(again.data).toEqual(first.data);
  });

  it('other users act as themselves', async () => {
    const shop = await newShop(db());
    const s = await db().rpc<Session>('get_session', { shop_id: shop.shopId }, shop.owner);
    expect(s.data.active?.shop_id).toBe(shop.shopId);
    const [members] = await db().sql<{ n: number }>('select count(*)::int as n from app.memberships where shop_id = $1', [shop.shopId]);
    expect(members?.n).toBe(1);
  });

  it("the snapshot's seed runs at 16:00 on the build's date in Riyadh, whatever the hour", async () => {
    await db().exec(`begin;
      select set_config('pixa.demo_reset', 'on', true);
      select private.demo_wipe();
      select private.demo_install('standard', '16:00');
      commit;`);
    const [seed] = await db().sql<{ at: string; built_on: string; base: boolean }>(
      `select to_char(d.seeded_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI:SS') as at,
              to_char((d.seeded_at - c.base_offset) at time zone 'Asia/Riyadh', 'YYYY-MM-DD') as built_on,
              c.offset_by = c.base_offset as base
         from private.demo_state d, private.clock c
        where d.id and c.id`,
    );
    const day = seed?.built_on ?? '';
    expect(seed).toEqual({ at: `${day} 16:00:00`, built_on: day, base: true });
    // Today's sales in the two and a half hours before it, both shifts open.
    const [today] = await db().sql<{ documents: number; first: string; last: string; open: number }>(
      `select count(*)::int as documents,
              to_char(min(d.issued_at at time zone 'Asia/Riyadh'), 'HH24:MI') as first,
              to_char(max(d.issued_at at time zone 'Asia/Riyadh'), 'HH24:MI') as last,
              (select count(*)::int from app.shifts s
                where s.status = 'open' and (s.opened_at at time zone 'Asia/Riyadh')::date = $1::date) as open
         from app.tax_documents d
        where (d.issued_at at time zone 'Asia/Riyadh')::date = $1::date`,
      [day],
    );
    expect(today).toMatchObject({ documents: 4, open: 2 });
    expect((today?.first ?? '') >= '13:30' && (today?.last ?? '') < '16:00').toBe(true);
    // Opened later, the copy goes back to that afternoon.
    const [first] = await db().sql<{ r: { now: string; seeded_at: string } }>('select private.demo_boot() as r');
    expect(Math.abs(Date.parse(first?.r.now ?? '') - Date.parse(first?.r.seeded_at ?? ''))).toBeLessThan(5_000);
  });
});
