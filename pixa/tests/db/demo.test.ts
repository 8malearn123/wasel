// The demo database and its tools (contracts, the demo section). PGlite only:
// the demo exists only in the browser, and Postgres 17 runs one shared
// database the demo would take over.
import { beforeAll, describe, expect, inject, it } from 'vitest';
import type { Json } from '../../src/backend/rpc-error.ts';
import { DAY, expectError, newShop, pendingInvoice, plus, uuid } from './fixtures.ts';
import { asUser, setupTestDb } from './harness.ts';

const db = setupTestDb();
const onPglite = inject('pixaDb').engine === 'pglite';

/** The visitor: the PGlite adapter sends this subject in the demo. */
const VISITOR = asUser('de000000-0000-4000-8000-000000000001');

function demo<T = Record<string, unknown>>(name: string, params: { [key: string]: Json } = {}) {
  return db().rpc<T>(name, { idempotency_key: uuid(), ...params }, VISITOR);
}

interface Session {
  user: { id: string; name: string };
  active: { shop_id: string; member_id: string; shop_mode: string; permissions: { key: string }[] } | null;
  is_demo: boolean;
  persona: string | null;
}

const session = async () => (await db().rpc<Session>('get_session', {}, VISITOR)).data;

describe.runIf(onPglite)('outside the demo', () => {
  it.each(['demo_reset', 'demo_switch_persona', 'demo_toggle_addon', 'demo_set_clock', 'demo_simulate_payment'])(
    '%s: demo_only',
    async (name) => {
      await expectError(demo(name), 'demo_only');
    },
  );

  it('demo_boot changes nothing', async () => {
    const [row] = await db().sql<{ r: unknown }>('select private.demo_boot() as r');
    expect(row?.r).toEqual({ is_demo: false });
  });
});

describe.runIf(onPglite)('the demo', () => {
  let seededAt: string;

  beforeAll(async () => {
    await db().sql(`select private.demo_install('standard')`);
    const [state] = await db().sql<{ seeded_at: string }>('select seeded_at from private.demo_state');
    seededAt = String(state?.seeded_at);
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
    expect(seededAt).toBeTruthy();
    // The other tests run at real time (the harness puts offset_by back to 0).
    await db().sql(`update private.clock set base_offset = interval '0'`);
  });

  it('the visitor is the owner of «النخبة للجوالات», in day 4 of the trial', async () => {
    const s = await session();
    expect(s).toMatchObject({ is_demo: true, persona: 'owner', user: { name: 'عبدالله' } });
    expect(s.active?.shop_mode).toBe('full');
    const [shop] = await db().sql<{ trade_name: string; days_left: number; roles: number; members: number }>(
      `select s.trade_name,
              extract(day from x.trial_ends_at - private.clock_now())::int as days_left,
              (select count(*)::int from app.roles r where r.shop_id = s.id) as roles,
              (select count(*)::int from app.memberships m where m.shop_id = s.id) as members
         from app.shops s join app.shop_subscription x on x.shop_id = s.id`,
    );
    expect(shop).toEqual({ trade_name: 'النخبة للجوالات', days_left: 10, roles: 6, members: 5 });
  });

  it('switches persona: the session acts as that member', async () => {
    const res = await demo<{ member_id: string; persona: string }>('demo_switch_persona', { persona: 'cashier' });
    const s = await session();
    expect(s).toMatchObject({ persona: 'cashier', user: { name: 'فهد' } });
    expect(s.active?.member_id).toBe(res.data.member_id);
    expect(s.active?.permissions.map((p) => p.key)).not.toContain('shop.settings');
    // The cashier cannot do what the owner can.
    await expectError(
      db().rpc('update_settings', { idempotency_key: uuid(), shop_id: s.active?.shop_id ?? '', section: 'sales', version: 1, values: {} }, VISITOR),
      'permission_denied',
    );
    await expectError(demo('demo_switch_persona', { persona: 'janitor' }), 'validation_failed', { field: 'persona' });
    await demo('demo_switch_persona', { persona: 'owner' });
  });

  it('a persona replay after switching is still a replay (the visitor is the actor)', async () => {
    const key = uuid();
    const first = await db().rpc('demo_switch_persona', { idempotency_key: key, persona: 'manager' }, VISITOR);
    const again = await db().rpc('demo_switch_persona', { idempotency_key: key, persona: 'manager' }, VISITOR);
    expect(again.meta.replayed).toBe(true);
    expect(again.data).toEqual(first.data);
    await demo('demo_switch_persona', { persona: 'owner' });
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

  it('extra branches cannot go below the branches in use', async () => {
    const two = await demo<{ features: { key: string; entitled: boolean }[] }>('demo_toggle_addon', {
      addon_key: 'extra_branch',
      state: 'active',
      quantity: 2,
    });
    expect(two.data.features.find((f) => f.key === 'transfers')?.entitled).toBe(true);
    await db().sql(
      `insert into app.branches (shop_id, name, code, ordinal)
       select shop_id, 'فرع الملز', 'B02', 2 from private.demo_state`,
    );
    await db().sql(
      `insert into app.issuing_units (shop_id, branch_id, code)
       select shop_id, (select id from app.branches where code = 'B02'), 'B02' from private.demo_state`,
    );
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
    const s = await session();
    const shop = { shopId: s.active?.shop_id ?? '' } as never;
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

  it('the visitor may also create a shop of their own, which does not take over the demo', async () => {
    const before = await session();
    await db().rpc('create_shop', { idempotency_key: uuid(), trade_name: 'محل الزائر', vat_registered: false, branch: { name: 'الرئيسي' } }, VISITOR);
    const after = await session();
    expect(after.active?.shop_id).toBe(before.active?.shop_id);
  });

  it.each(['busy', 'empty', 'standard'] as const)('resets to the %s scenario', async (scenario) => {
    const res = await demo<{ shop_id: string | null; persona: string; reset_at: string }>('demo_reset', { scenario });
    expect(res.data.persona).toBe('owner');
    const [counts] = await db().sql<{ shops: number; invoices: number; paid_addons: number; next_no: number }>(
      `select (select count(*)::int from app.shops) as shops,
              (select count(*)::int from app.subscription_invoices) as invoices,
              (select count(*)::int from app.shop_addons where status = 'active') as paid_addons,
              (select next_no::int from private.platform_series) as next_no`,
    );
    if (scenario === 'empty') {
      expect(res.data.shop_id).toBeNull();
      expect(counts).toEqual({ shops: 0, invoices: 0, paid_addons: 0, next_no: 1 });
      expect((await session()).active).toBeNull();
      // The visitor signs up and opens a shop: it becomes the demo's.
      const created = await db().rpc<{ shop_id: string }>(
        'create_shop',
        { idempotency_key: uuid(), trade_name: 'محلي', vat_registered: false, branch: { name: 'الرئيسي' } },
        VISITOR,
      );
      expect((await session()).active?.shop_id).toBe(created.data.shop_id);
      const persona = await demo<{ persona: string }>('demo_switch_persona', { persona: 'technician' });
      expect(persona.data.persona).toBe('technician');
      expect((await session()).user.name).toBe('ماجد');
      await demo('demo_switch_persona', { persona: 'owner' });
    } else if (scenario === 'busy') {
      expect(counts).toEqual({ shops: 1, invoices: 2, paid_addons: 2, next_no: 3 });
      expect((await session()).active?.shop_mode).toBe('full');
    } else {
      expect(counts).toEqual({ shops: 1, invoices: 0, paid_addons: 0, next_no: 1 });
      const s = await session();
      expect(s).toMatchObject({ persona: 'owner', user: { name: 'عبدالله' } });
      expect(Date.parse(res.data.reset_at)).toBeLessThanOrEqual(Date.parse(plus(new Date().toISOString(), 5_000)));
    }
  });

  it('other users are not the demo visitor: they act as themselves', async () => {
    const shop = await newShop(db());
    const s = await db().rpc<Session>('get_session', { shop_id: shop.shopId }, shop.owner);
    expect(s.data.active?.shop_id).toBe(shop.shopId);
  });
});
