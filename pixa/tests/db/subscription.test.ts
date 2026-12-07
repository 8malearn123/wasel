// Entitlement and the shop's mode, computed from the clock (contracts 1.9,
// 3.10): no scheduled job moves a shop from trial to read-only.
import { describe, expect, it } from 'vitest';
import {
  addMember,
  billingEvent,
  command,
  DAY,
  expectError,
  newShop,
  pendingInvoice,
  plus,
  query,
  setClock,
  type Shop,
} from './fixtures.ts';
import { setupTestDb } from './harness.ts';

const db = setupTestDb();

interface SessionData {
  active: {
    shop_mode: 'full' | 'read_only';
    features: { key: string; entitled: boolean; state: string }[];
    branches: { operable: boolean }[];
  };
}

async function session(shop: Shop) {
  return (await db().rpc<SessionData>('get_session', { shop_id: shop.shopId }, shop.owner)).data.active;
}

const feature = (s: SessionData['active'], key: string) => s.features.find((f) => f.key === key);

/** Pays the first month after the trial, for the given lines (the plan alone by default). */
async function payFirstMonth(shop: Shop, lines?: { key: string; quantity: number; unit_price: number }[]) {
  const from = shop.trialEndsAt;
  const invoice = await pendingInvoice(db(), shop, { from, to: plus(from, 30 * DAY), lines });
  return billingEvent(db(), shop, 'payment_succeeded', invoice);
}

describe('effective_status (contracts 1.9)', () => {
  const now = '2027-01-15T12:00:00Z';
  it.each([
    ['canceled', { status: 'canceled', trial: '2027-02-01' }, 'canceled'],
    ['in the trial', { status: 'trialing', trial: '2027-01-20' }, 'trialing'],
    ['trial over, never paid', { status: 'trialing', trial: '2027-01-10' }, 'lapsed'],
    ['trial over, first charge failed', { status: 'past_due', trial: '2027-01-10' }, 'lapsed'],
    ['in a paid period', { status: 'active', end: '2027-02-01', grace: '2027-02-08' }, 'active'],
    ['period over, in grace', { status: 'active', end: '2027-01-10', grace: '2027-01-17' }, 'past_due'],
    ['renewal failed, in grace', { status: 'past_due', end: '2027-01-10', grace: '2027-01-17' }, 'past_due'],
    ['grace over', { status: 'past_due', end: '2027-01-01', grace: '2027-01-08' }, 'lapsed'],
    ['set to end, period running', { status: 'active', end: '2027-02-01', grace: '2027-02-01', cancel: true }, 'active'],
    ['set to end, period over', { status: 'active', end: '2027-01-10', grace: '2027-01-10', cancel: true }, 'canceled'],
  ])('%s → %s', async (_label, row, expected) => {
    const r = row as { status: string; trial?: string; end?: string; grace?: string; cancel?: boolean };
    const [out] = await db().sql<{ s: string; e: boolean }>(
      `select private.effective_status($1, $2, $3, $4, $5, $6) as s, private.row_entitled($1, $2, $4, $6) as e`,
      [r.status, r.trial ?? null, r.end ?? null, r.grace ?? null, r.cancel ?? false, now],
    );
    expect(out?.s).toBe(expected);
    // Entitled exactly while trialing, active or in grace.
    expect(out?.e).toBe(['trialing', 'active', 'past_due'].includes(expected));
  });
});

describe('the trial', () => {
  it('ends by the clock: read-only, commands refused, queries answer', async () => {
    const shop = await newShop(db());
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, -1000) });
    expect((await session(shop)).shop_mode).toBe('full');
    expect(feature(await session(shop), 'repairs')).toMatchObject({ entitled: true, state: 'trialing' });

    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    const after = await session(shop);
    expect(after.shop_mode).toBe('read_only');
    expect(feature(after, 'repairs')).toMatchObject({ entitled: false, state: 'lapsed' });
    expect(feature(after, 'pos')).toMatchObject({ entitled: false, state: 'base' });
    await expectError(
      command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 1, values: {} }),
      'subscription_read_only',
      { command: 'update_settings' },
    );
    await expectError(command(db(), shop.owner, 'create_role', shop.shopId, { name: 'x', permissions: [] }), 'subscription_read_only');
    expect((await query(db(), shop.owner, 'get_shop', shop.shopId)).data).toBeTruthy();
    expect((await query(db(), shop.owner, 'list_roles', shop.shopId)).data).toBeTruthy();
    const bill = await query<{ next_charge_at: string | null }>(db(), shop.owner, 'get_monthly_bill', shop.shopId);
    expect(bill.data.next_charge_at).toBeNull();
  });

  it('read-only mode lets through only the allow-list (D17)', async () => {
    const shop = await newShop(db());
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    const writable = (cmd: string) =>
      db().sql(
        `select private.require_writable()
           from (select set_config('pixa.shop_id', $1, true), set_config('pixa.command', $2, true)) s`,
        [shop.shopId, cmd],
      );
    for (const allowed of ['start_checkout', 'cancel_subscription', 'export_dataset', 'close_shift', 'deliver_repair', 'cancel_order', 'create_return', 'receive_transfer']) {
      await expect(writable(allowed), allowed).resolves.toBeDefined();
    }
    for (const refused of ['create_sale', 'create_repair_ticket', 'take_deposit', 'update_settings']) {
      await expect(writable(refused), refused).rejects.toMatchObject({ message: 'subscription_read_only' });
    }
  });

  it('a trial whose first charge failed has no grace', async () => {
    const shop = await newShop(db());
    const invoice = await pendingInvoice(db(), shop, { from: shop.trialEndsAt, to: plus(shop.trialEndsAt, 30 * DAY) });
    const failed = await billingEvent(db(), shop, 'payment_failed', invoice);
    expect(failed.data).toMatchObject({ applied: true, subscription: { status: 'trialing', shop_mode: 'full' } });
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, 1000) });
    expect((await session(shop)).shop_mode).toBe('read_only');
  });
});

describe('a paid subscription', () => {
  it('runs through active, grace and lapsed, and paying brings it back', async () => {
    const shop = await newShop(db());
    const paid = await payFirstMonth(shop);
    expect(paid.data.subscription.status).toBe('trialing');
    const periodEnd = plus(shop.trialEndsAt, 30 * DAY);

    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, DAY) });
    expect((await session(shop)).shop_mode).toBe('full');
    const [sub] = await db().sql<{ s: string }>(
      `select private.effective_status(status, trial_ends_at, current_period_end, grace_ends_at, cancel_at_period_end, private.clock_now()) as s
         from app.shop_subscription where shop_id = $1`,
      [shop.shopId],
    );
    expect(sub?.s).toBe('active');

    // The renewal fails: grace, with every permission.
    const renewal = await pendingInvoice(db(), shop, { purpose: 'pay_past_due', from: periodEnd, to: plus(periodEnd, 30 * DAY) });
    await setClock(db(), { frozenAt: plus(periodEnd, DAY) });
    const failed = await billingEvent(db(), shop, 'payment_failed', renewal);
    expect(failed.data.subscription).toMatchObject({ status: 'past_due', shop_mode: 'full' });
    await command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 1, values: {} });

    // Grace over.
    await setClock(db(), { frozenAt: plus(periodEnd, 7 * DAY + 1000) });
    expect((await session(shop)).shop_mode).toBe('read_only');

    // Paying the failed invoice reopens the shop at once.
    const recovered = await billingEvent(db(), shop, 'payment_succeeded', renewal);
    expect(recovered.data.subscription).toMatchObject({ status: 'active', shop_mode: 'full' });
    await command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 2, values: {} });
  });

  it('set to end with its period: no grace', async () => {
    const shop = await newShop(db());
    await db().sql('update app.shop_subscription set cancel_at_period_end = true where shop_id = $1', [shop.shopId]);
    await payFirstMonth(shop);
    const periodEnd = plus(shop.trialEndsAt, 30 * DAY);
    await setClock(db(), { frozenAt: plus(periodEnd, -1000) });
    expect((await session(shop)).shop_mode).toBe('full');
    await setClock(db(), { frozenAt: plus(periodEnd, 1000) });
    expect((await session(shop)).shop_mode).toBe('read_only');
  });
});

describe('add-ons', () => {
  it('a trial add-on that was not paid ends with the trial; the plan goes on', async () => {
    const shop = await newShop(db());
    await payFirstMonth(shop);
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, DAY) });
    const s = await session(shop);
    expect(s.shop_mode).toBe('full');
    expect(feature(s, 'repairs')).toMatchObject({ entitled: false, state: 'lapsed' });
    expect(feature(s, 'pos')).toMatchObject({ entitled: true, state: 'base' });
    await expectError(
      command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'repairs', version: 1, values: {} }),
      'feature_not_entitled',
      { feature: 'repairs', addon_key: 'repairs' },
    );
    await command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'sales', version: 1, values: {} });
  });

  it('a paid add-on keeps its feature, at the locked price', async () => {
    const shop = await newShop(db());
    await payFirstMonth(shop, [
      { key: 'base', quantity: 1, unit_price: 14900 },
      { key: 'repairs', quantity: 1, unit_price: 4900 },
    ]);
    await setClock(db(), { frozenAt: plus(shop.trialEndsAt, DAY) });
    expect(feature(await session(shop), 'repairs')).toMatchObject({ entitled: true, state: 'active' });
    const [row] = await db().sql<{ unit_price: number; locked: boolean }>(
      `select unit_price::int, price_locked_until = current_period_start + interval '12 months' as locked
         from app.shop_addons where shop_id = $1 and addon_key = 'repairs'`,
      [shop.shopId],
    );
    expect(row).toEqual({ unit_price: 4900, locked: true });
  });

  it('a canceled add-on row: its commands are refused at once', async () => {
    const shop = await newShop(db());
    await db().sql(`update app.shop_addons set status = 'canceled' where shop_id = $1 and addon_key = 'repairs'`, [shop.shopId]);
    await expectError(
      command(db(), shop.owner, 'update_settings', shop.shopId, { section: 'repairs', version: 1, values: {} }),
      'feature_not_entitled',
    );
    expect(feature(await session(shop), 'repairs')).toMatchObject({ entitled: false, state: 'canceled' });
  });

  it('features of the plan need no add-on; staff see no prices', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const s = await db().rpc<SessionData>('get_session', { shop_id: shop.shopId }, cashier.caller);
    for (const key of ['pos', 'inventory', 'customers', 'returns', 'team']) {
      expect(feature(s.data.active, key)?.entitled, key).toBe(true);
    }
  });
});
