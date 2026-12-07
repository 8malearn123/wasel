import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { Envelope } from '../../src/backend/adapters/pglite/rpc.ts';
import type { Json } from '../../src/backend/rpc-error.ts';
import { asUser, SERVICE, type Caller, type TestDb } from './harness.ts';

export const uuid = (): string => randomUUID();

export type SystemRole = 'manager' | 'cashier' | 'technician' | 'accountant';

export interface Shop {
  shopId: string;
  branchId: string;
  ownerUserId: string;
  ownerMemberId: string;
  owner: Caller;
  trialEndsAt: string;
}

export interface Member {
  memberId: string;
  userId: string;
  caller: Caller;
}

type Params = { [key: string]: Json };

/** A command: a fresh idempotency key and the shop envelope. */
export function command<T = Json>(
  db: TestDb,
  as: Caller,
  name: string,
  shopId: string,
  params: Params = {},
): Promise<Envelope<T>> {
  return db.rpc<T>(name, { idempotency_key: uuid(), shop_id: shopId, ...params }, as);
}

/** A query in the shop. */
export function query<T = Json>(db: TestDb, as: Caller, name: string, shopId: string, params: Params = {}): Promise<Envelope<T>> {
  return db.rpc<T>(name, { shop_id: shopId, ...params }, as);
}

/** A new user creates a new shop through api.create_shop. */
export async function newShop(db: TestDb, params: Params = {}): Promise<Shop> {
  const ownerUserId = uuid();
  const owner = asUser(ownerUserId, 'صاحب المحل');
  const res = await db.rpc<{ shop_id: string; branch_id: string; member_id: string; trial_ends_at: string }>(
    'create_shop',
    {
      idempotency_key: uuid(),
      trade_name: 'محل الاختبار',
      vat_registered: false,
      branch: { name: 'الفرع الرئيسي' },
      ...params,
    },
    owner,
  );
  return {
    shopId: res.data.shop_id,
    branchId: res.data.branch_id,
    ownerUserId,
    ownerMemberId: res.data.member_id,
    owner,
    trialEndsAt: res.data.trial_ends_at,
  };
}

/**
 * A member with a built-in role. Invitations arrive with M8; until then the
 * tests add members directly, as the demo seed does.
 */
export async function addMember(
  db: TestDb,
  shop: Shop,
  role: SystemRole,
  options: { branches?: 'all' | string[]; pin?: string; name?: string; active?: boolean } = {},
): Promise<Member> {
  const userId = uuid();
  const branches = options.branches ?? (role === 'manager' || role === 'accountant' ? 'all' : [shop.branchId]);
  const [row] = await db.sql<{ id: string }>(
    `insert into app.memberships (shop_id, user_id, role_id, display_name, all_branches, active)
     select $1, $2, r.id, $3, $4, $5 from app.roles r where r.shop_id = $1 and r.key = $6
     returning id`,
    [shop.shopId, userId, options.name ?? role, branches === 'all', options.active ?? true, role],
  );
  if (!row) throw new Error(`no ${role} role in shop ${shop.shopId}`);
  if (branches !== 'all') {
    for (const branchId of branches) {
      await db.sql(`insert into app.membership_branches (membership_id, shop_id, branch_id) values ($1, $2, $3)`, [
        row.id,
        shop.shopId,
        branchId,
      ]);
    }
  }
  if (options.pin) await db.sql('select private.set_pin($1, $2)', [row.id, options.pin]);
  return { memberId: row.id, userId, caller: asUser(userId, options.name ?? role) };
}

/**
 * Another branch, inserted directly (create_branch is M6), with one more
 * "extra branch" on the shop's add-on row. `addon: 'canceled'` leaves the
 * add-on unpaid, so the branch is over the quota.
 */
export async function addBranch(
  db: TestDb,
  shop: Shop,
  code: string,
  options: { addon?: 'active' | 'canceled'; active?: boolean } = {},
): Promise<string> {
  const status = options.addon ?? 'active';
  await db.sql(
    `insert into app.shop_addons (shop_id, addon_key, status, quantity, current_period_start, current_period_end, grace_ends_at)
     values ($1, 'extra_branch', $2, 1, private.clock_now(), private.clock_now() + interval '1 month',
             private.clock_now() + interval '1 month 7 days')
     on conflict (shop_id, addon_key) do update
       set quantity = app.shop_addons.quantity + 1, status = excluded.status`,
    [shop.shopId, status],
  );
  const [row] = await db.sql<{ id: string }>(
    `insert into app.branches (shop_id, name, code, ordinal, active)
     select $1, 'فرع ' || $2, $2, coalesce(max(ordinal), 0) + 1, $3 from app.branches where shop_id = $1
     returning id`,
    [shop.shopId, code, options.active ?? true],
  );
  if (!row) throw new Error('branch not created');
  await db.sql('insert into app.issuing_units (shop_id, branch_id, code) values ($1, $2, $3)', [shop.shopId, row.id, code]);
  return row.id;
}

/** Moves the clock: `offset` from real time, or frozen at `frozenAt`. */
export async function setClock(db: TestDb, clock: { offset?: string; frozenAt?: string | null }): Promise<void> {
  await db.sql('select private.set_clock($1::timestamptz, $2::interval)', [clock.frozenAt ?? null, clock.offset ?? '0']);
}

/** The rejection is the given catalog key (and details, when given). */
export async function expectError(promise: Promise<unknown>, key: string, details?: Record<string, unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject(
    details ? { name: 'RpcError', key, details: expect.objectContaining(details) as unknown } : { name: 'RpcError', key },
  );
}

export interface BillingResult {
  applied: boolean;
  duplicate: boolean;
  subscription: { status: string; current_period_end: string | null; shop_mode: 'full' | 'read_only' };
}

/** A payment provider's event, as PIXA's billing service sends it. */
export function billingEvent(
  db: TestDb,
  shop: Shop,
  type: 'payment_succeeded' | 'payment_failed' | 'refunded' | 'card_saved',
  invoice: { id: string; total: number } | null,
  extra: Params = {},
): Promise<Envelope<BillingResult>> {
  const params: Params = {
    event_id: `evt_${uuid()}`,
    provider: 'moyasar',
    type,
    shop_id: shop.shopId,
    occurred_at: new Date().toISOString(),
    ...(invoice ? { invoice_id: invoice.id, amount: invoice.total } : {}),
    ...extra,
  };
  return db.rpc<BillingResult>('billing_apply', params, SERVICE);
}

/** An ISO time `ms` after `iso`. */
export const plus = (iso: string, ms: number): string => new Date(Date.parse(iso) + ms).toISOString();
export const DAY = 86_400_000;

/** A pending subscription invoice for the shop (start_checkout arrives with M8). */
export async function pendingInvoice(
  db: TestDb,
  shop: Shop,
  options: {
    purpose?: 'subscription' | 'addon' | 'pay_past_due' | 'message_credits';
    lines?: { key: string; quantity: number; unit_price: number }[];
    from?: string;
    to?: string;
    credits?: number;
  } = {},
): Promise<{ id: string; total: number }> {
  const purpose = options.purpose ?? 'subscription';
  const lines = options.lines ?? [{ key: 'base', quantity: 1, unit_price: 14900 }];
  const [created] = await db.sql<{ id: string }>(
    `select private.create_subscription_invoice(
       $1, $2, 'monthly',
       coalesce($3::timestamptz, private.clock_now()),
       coalesce($4::timestamptz, coalesce($3::timestamptz, private.clock_now()) + interval '1 month'),
       $5::jsonb, $6) as id`,
    [shop.shopId, purpose, options.from ?? null, options.to ?? null, JSON.stringify(lines), options.credits ?? 0],
  );
  // A separate statement: a query does not see rows its own functions insert.
  const [row] = await db.sql<{ id: string; total: number }>(
    'select id, total::int as total from app.subscription_invoices where id = $1',
    [created?.id],
  );
  if (!row) throw new Error('invoice not created');
  return row;
}
