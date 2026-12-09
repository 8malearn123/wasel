// Concurrent calls (contracts 1.4 rule 5, 1.6, 1.10, 1.11, D26, D28).
// Postgres 17 only: PGlite has one connection, so nothing runs at the same
// time there. Each call is one transaction the test ends itself, and a
// barrier opens them all before any of them runs.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadCatalog, planCall, settle, type Catalog, type CallPlan, type Envelope } from '../../src/backend/adapters/pglite/rpc.ts';
import { toRpcError, type Json } from '../../src/backend/rpc-error.ts';
import { probeSql, SLOW_HANDLER_LOCK } from './approval-frame.ts';
import { addMember, DAY, newShop, pendingInvoice, plus, uuid, type Member, type Shop } from './fixtures.ts';
import { average, imei, item, level, phone, receive, receiveDevices } from './inventory-fixtures.ts';
import { shiftCash, till, unitStatus, vatShop, type SaleResult, type Till } from './sales-fixtures.ts';
import { asUser, rawText, SERVICE, sessionFor, setupTestDb, type Caller } from './harness.ts';
import { assessedTradeIn } from './m3-fixtures.ts';

const target = inject('pixaDb');
const db = setupTestDb();

const PROBE = 'test_conc_probe_approval';
const SLOW_PROBE = 'test_conc_probe_slow';
const DOC_PROBE = 'test_conc_probe_document_no';

/** A command that takes the next tax document number, and fails after it if asked. */
const DOC_PROBE_SQL = `
create or replace function api.${DOC_PROBE}(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_no text;
begin
  ctx := private.begin_command('${DOC_PROBE}', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  select n.document_no into v_no from private.next_document_no(ctx.shop_id, (p ->> 'unit_id')::uuid) n;
  if (p ->> 'fail')::boolean then
    perform private.raise('state_conflict', jsonb_build_object('document_no', v_no));
  end if;
  return private.finish_command(ctx, jsonb_build_object('document_no', v_no),
    jsonb_build_object('entity_type', 'probe', 'summary', 'probe'));
end
$$;
revoke execute on function api.${DOC_PROBE}(jsonb) from public;
grant execute on function api.${DOC_PROBE}(jsonb) to authenticated;`;

/** Resolves for everyone once `n` callers have arrived. */
function barrier(n: number): () => Promise<void> {
  let arrived = 0;
  let release: () => void = () => {};
  const open = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived === n) release();
    await open;
  };
}

/** A call's end. `committed`: the error was returned and committed (a counted wrong PIN), not raised. */
type Outcome<T> = { ok: true; value: Envelope<T> } | { ok: false; key: string; details: Json; committed: boolean };

describe.runIf(target.engine === 'pg17')('concurrency (Postgres 17)', () => {
  let api: pg.Pool;
  let owner: pg.Pool;
  let catalog: Catalog;

  beforeAll(async () => {
    if (target.engine !== 'pg17') return;
    const base = { host: target.host, port: target.port, database: target.database };
    api = new pg.Pool({ ...base, user: target.apiUser, password: target.apiPassword, max: 24 });
    owner = new pg.Pool({ ...base, user: target.ownerUser, password: target.ownerPassword, max: 4 });
    await owner.query(probeSql(PROBE) + probeSql(SLOW_PROBE, 'slow_handler') + DOC_PROBE_SQL);
    catalog = await loadCatalog((q) => owner.query(q));
  });

  afterAll(async () => {
    // One database for every file on Postgres 17.
    await owner?.query(
      `drop function if exists api.${PROBE}(jsonb); drop function if exists api.${SLOW_PROBE}(jsonb);
       drop function if exists api.${DOC_PROBE}(jsonb);`,
    );
    await Promise.all([api?.end(), owner?.end()]);
  });

  /** Opens the call's transaction: begin, then the role and claims. */
  async function open(client: pg.PoolClient, name: string, params: Json, as: Caller): Promise<CallPlan> {
    const plan = planCall(catalog, name, params, sessionFor(as));
    await client.query('begin');
    await client.query(plan.setupSql, plan.setupParams);
    return plan;
  }

  /** Runs the call in its open transaction, which stays open. */
  async function run<T>(client: pg.PoolClient, plan: CallPlan): Promise<Envelope<T>> {
    try {
      const r = await client.query<{ r: string }>({ text: plan.callSql, values: plan.callParams, types: rawText });
      const s = await client.query<{ status: string | null }>({ text: plan.statusSql, types: rawText });
      return settle<T>(plan.kind, r.rows[0]?.r, s.rows[0]?.status);
    } catch (e) {
      throw toRpcError(e);
    }
  }

  async function call<T>(client: pg.PoolClient, name: string, params: Json, as: Caller): Promise<Envelope<T>> {
    return run<T>(client, await open(client, name, params, as));
  }

  /**
   * One call on its own connection, as PostgREST makes it: open, wait at the
   * barrier, run, commit. A committed error (a wrong PIN) commits too; a
   * raised one rolls back.
   */
  async function parallel<T>(name: string, params: Json, as: Caller, ready: () => Promise<void>): Promise<Outcome<T>> {
    const client = await api.connect();
    try {
      const plan = await open(client, name, params, as);
      await ready();
      try {
        const value = await run<T>(client, plan);
        await client.query('commit');
        return { ok: true, value };
      } catch (e) {
        const err = toRpcError(e);
        const { rows } = await client.query<{ status: string | null }>(`select current_setting('response.status', true) as status`).catch(() => ({
          rows: [{ status: null }],
        }));
        const committed = Boolean(rows[0]?.status);
        await client.query(committed ? 'commit' : 'rollback');
        return { ok: false, key: err.key, details: err.details, committed };
      }
    } finally {
      client.release();
    }
  }

  /** Waits until the backend is blocked on a lock. */
  async function waitUntilBlocked(pid: number): Promise<void> {
    for (let i = 0; i < 200; i++) {
      const { rows } = await owner.query('select 1 from pg_locks where pid = $1 and not granted', [pid]);
      if (rows.length > 0) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`backend ${pid} never waited for a lock`);
  }

  async function pidOf(client: pg.PoolClient): Promise<number> {
    const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
    return rows[0]?.pid ?? 0;
  }

  // -------------------------------------------------------------------------
  // Idempotency (1.4 rule 5)
  // -------------------------------------------------------------------------
  it('two calls with the same key at once: the first runs, the second replays it', async () => {
    const shop = await newShop(db());
    const params = { idempotency_key: uuid(), shop_id: shop.shopId, name: 'متزامن', permissions: [] };
    const a = await api.connect();
    const b = await api.connect();
    try {
      const first = await call<{ role_id: string }>(a, 'create_role', params, shop.owner);
      const bPid = await pidOf(b);
      const secondCall = call<{ role_id: string }>(b, 'create_role', params, shop.owner);
      await waitUntilBlocked(bPid);
      await a.query('commit');
      const second = await secondCall;
      await b.query('commit');
      expect(second.data).toEqual(first.data);
      expect(second.meta.replayed).toBe(true);
      const roles = await db().sql('select 1 from app.roles where shop_id = $1 and name = $2', [shop.shopId, 'متزامن']);
      expect(roles).toHaveLength(1);
      const audit = await db().sql('select 1 from app.audit_events where idempotency_key = $1', [params.idempotency_key]);
      expect(audit).toHaveLength(1);
    } finally {
      a.release();
      b.release();
    }
  });

  it('if the first call fails, the waiting one runs it', async () => {
    const shop = await newShop(db());
    const params = { idempotency_key: uuid(), shop_id: shop.shopId, name: 'بعد الفشل', permissions: [] };
    const a = await api.connect();
    const b = await api.connect();
    try {
      await call(a, 'create_role', params, shop.owner);
      const bPid = await pidOf(b);
      const secondCall = call<{ role_id: string }>(b, 'create_role', params, shop.owner);
      await waitUntilBlocked(bPid);
      await a.query('rollback');
      const second = await secondCall;
      await b.query('commit');
      expect(second.meta.replayed).toBeUndefined();
      const roles = await db().sql('select 1 from app.roles where shop_id = $1 and name = $2', [shop.shopId, 'بعد الفشل']);
      expect(roles).toHaveLength(1);
    } finally {
      a.release();
      b.release();
    }
  });

  it.each(['commit', 'rollback'] as const)(
    'the same key with another payload at once: the second waits; after a %s it conflicts or runs',
    async (end) => {
      const shop = await newShop(db());
      const key = uuid();
      const a = await api.connect();
      const b = await api.connect();
      try {
        await call(a, 'create_role', { idempotency_key: key, shop_id: shop.shopId, name: 'الأول', permissions: [] }, shop.owner);
        const bPid = await pidOf(b);
        const secondCall = call(b, 'create_role', { idempotency_key: key, shop_id: shop.shopId, name: 'الثاني', permissions: [] }, shop.owner)
          .then(() => 'ok')
          .catch((e: unknown) => toRpcError(e).key);
        await waitUntilBlocked(bPid);
        await a.query(end);
        const second = await secondCall;
        await b.query(second === 'ok' ? 'commit' : 'rollback');
        const roles = await db().sql<{ name: string }>(`select name from app.roles where shop_id = $1 and key is null`, [shop.shopId]);
        if (end === 'commit') {
          expect(second).toBe('idempotency_conflict');
          expect(roles.map((r) => r.name)).toEqual(['الأول']);
        } else {
          expect(second).toBe('ok');
          expect(roles.map((r) => r.name)).toEqual(['الثاني']);
        }
      } finally {
        a.release();
        b.release();
      }
    },
  );

  // -------------------------------------------------------------------------
  // Numbering (1.10)
  // -------------------------------------------------------------------------
  it("PIXA's invoice numbers stay gapless under parallel payments", async () => {
    const shops = await Promise.all(Array.from({ length: 4 }, () => newShop(db())));
    const invoices: { shopId: string; id: string; total: number }[] = [];
    for (const shop of shops) {
      for (let i = 0; i < 2; i++) invoices.push({ shopId: shop.shopId, ...(await pendingInvoice(db(), shop)) });
    }
    const ready = barrier(invoices.length);
    const results = await Promise.all(
      invoices.map((inv) =>
        parallel<{ applied: boolean }>(
          'billing_apply',
          {
            event_id: `evt_${uuid()}`,
            provider: 'moyasar',
            type: 'payment_succeeded',
            shop_id: inv.shopId,
            invoice_id: inv.id,
            amount: inv.total,
            occurred_at: new Date().toISOString(),
          },
          SERVICE,
          ready,
        ),
      ),
    );
    expect(results.map((r) => r.ok && r.value.data.applied)).toEqual(invoices.map(() => true));
    const rows = await db().sql<{ series_no: number }>(
      'select series_no::int from app.subscription_invoices where id = any ($1::uuid[]) order by series_no',
      [invoices.map((i) => i.id)],
    );
    const numbers = rows.map((r) => r.series_no);
    expect(new Set(numbers).size).toBe(invoices.length);
    expect((numbers.at(-1) ?? 0) - (numbers[0] ?? 0)).toBe(invoices.length - 1);
  });

  it('document numbers stay gapless when parallel commands fail after taking one', async () => {
    const shop = await newShop(db());
    const [unit] = await db().sql<{ id: string }>(`select id from app.issuing_units where shop_id = $1 and code = 'B01'`, [shop.shopId]);
    const ready = barrier(10);
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        parallel<{ document_no: string }>(
          DOC_PROBE,
          { idempotency_key: uuid(), shop_id: shop.shopId, unit_id: unit?.id ?? '', fail: i % 2 === 0 },
          shop.owner,
          ready,
        ),
      ),
    );
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(Array.from({ length: 5 }, () => 'state_conflict'));
    const committed = outcomes.flatMap((o) => (o.ok ? [o.value.data.document_no] : [])).sort();
    expect(committed).toEqual(['B01-000001', 'B01-000002', 'B01-000003', 'B01-000004', 'B01-000005']);
  });

  // -------------------------------------------------------------------------
  // Lock order (1.11) and the billing events' order (3.10)
  // -------------------------------------------------------------------------
  it('billing events for one shop, in parallel and repeated, end in one state without a deadlock', async () => {
    const shop = await newShop(db());
    const months = 4;
    const invoices = [];
    for (let k = 0; k < months; k++) {
      const from = plus(shop.trialEndsAt, k * 30 * DAY);
      invoices.push(await pendingInvoice(db(), shop, { from, to: plus(from, 30 * DAY) }));
    }
    const failing = await pendingInvoice(db(), shop, { purpose: 'addon', lines: [{ key: 'repairs', quantity: 1, unit_price: 4900 }] });
    const events: Json[] = [];
    for (const inv of invoices) {
      const event = {
        event_id: `evt_${uuid()}`,
        provider: 'moyasar',
        type: 'payment_succeeded',
        shop_id: shop.shopId,
        invoice_id: inv.id,
        amount: inv.total,
        occurred_at: new Date().toISOString(),
      };
      events.push(event, event); // delivered twice
    }
    events.push(
      { event_id: `evt_${uuid()}`, provider: 'moyasar', type: 'payment_failed', shop_id: shop.shopId, invoice_id: failing.id, occurred_at: new Date().toISOString() },
      {
        event_id: `evt_${uuid()}`,
        provider: 'moyasar',
        type: 'card_saved',
        shop_id: shop.shopId,
        occurred_at: new Date().toISOString(),
        card: { brand: 'mada', last4: '4242', token_ref: 'tok_1' },
      },
    );
    const ready = barrier(events.length);
    const results = await Promise.all(events.map((e) => parallel<{ applied: boolean; duplicate: boolean }>('billing_apply', e, SERVICE, ready)));
    expect(results.filter((r) => !r.ok)).toEqual([]);
    const data = results.map((r) => (r.ok ? r.value.data : null));
    expect(data.filter((d) => d?.duplicate).length).toBe(months);
    expect(data.filter((d) => d?.applied).length).toBe(months + 2);
    const [sub] = await db().sql<{ end_ok: boolean; status: string }>(
      `select current_period_end = (select max(period_to) from app.subscription_invoices where id = any ($2::uuid[])) as end_ok, status
         from app.shop_subscription where shop_id = $1`,
      [shop.shopId, invoices.map((i) => i.id)],
    );
    expect(sub).toEqual({ end_ok: true, status: 'active' });
  });

  it('one user creating shops in parallel gets three unpaid shops, not more (D28)', async () => {
    const userId = uuid();
    const user = asUser(userId, 'مستعجل');
    const ready = barrier(5);
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        parallel('create_shop', { idempotency_key: uuid(), trade_name: `محل ${i + 1}`, vat_registered: false, branch: { name: 'الرئيسي' } }, user, ready),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => !r.ok)).toEqual(
      Array.from({ length: 2 }, () => ({ ok: false, key: 'quota_exceeded', details: { quota: 'unpaid_shops', limit: 3 }, committed: false })),
    );
    const [credits] = await db().sql<{ shops: number; with_credits: number }>(
      `select count(*)::int as shops,
              count(*) filter (where exists (select 1 from app.message_credit_ledger l where l.shop_id = m.shop_id))::int as with_credits
         from app.memberships m where m.user_id = $1 and m.is_owner`,
      [userId],
    );
    expect(credits).toEqual({ shops: 3, with_credits: 1 });
  });

  // -------------------------------------------------------------------------
  // Approvals (1.6, D26)
  // -------------------------------------------------------------------------
  async function team(): Promise<{ shop: Shop; manager: Member; cashier: Member }> {
    const shop = await newShop(db());
    return {
      shop,
      manager: await addMember(db(), shop, 'manager', { pin: '2468' }),
      cashier: await addMember(db(), shop, 'cashier'),
    };
  }

  const pinState = async (member: Member) =>
    (
      await db().sql<{ attempts: number; locked: boolean }>(
        `select pin_failed_attempts as attempts, coalesce(pin_locked_until > private.clock_now(), false) as locked
           from app.memberships where id = $1`,
        [member.memberId],
      )
    )[0];

  it('10 wrong PINs at once: 5 checked and counted, the 5th locks, the rest are refused unchecked', async () => {
    const t = await team();
    const ready = barrier(10);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        parallel(
          PROBE,
          {
            idempotency_key: uuid(),
            shop_id: t.shop.shopId,
            perm: 'pos.discount',
            requested: 900,
            approval: { approver_member_id: t.manager.memberId, pin: '1111' },
          },
          t.cashier.caller,
          ready,
        ),
      ),
    );
    const failed = results.flatMap((r) => (r.ok ? [] : [r]));
    expect(failed).toHaveLength(10);
    const invalid = failed.filter((r) => r.key === 'approval_invalid').map((r) => (r.details as { attempts_left: number }).attempts_left);
    expect(invalid.sort()).toEqual([1, 2, 3, 4]);
    expect(failed.filter((r) => r.key === 'approval_locked')).toHaveLength(6);
    // Only 5 PINs were checked against the hash: each check commits its count.
    // The other 5 found the lock first and changed nothing.
    expect(failed.filter((r) => r.committed)).toHaveLength(5);
    expect(await pinState(t.manager)).toEqual({ attempts: 0, locked: true });
  });

  it('while a wrong PIN is being counted, the right PIN waits for it, and finds the lock', async () => {
    const t = await team();
    const ask = (pin: string) => ({
      idempotency_key: uuid(),
      shop_id: t.shop.shopId,
      perm: 'pos.discount',
      requested: 900,
      approval: { approver_member_id: t.manager.memberId, pin },
    });
    await db().sql('update app.memberships set pin_failed_attempts = 4 where id = $1', [t.manager.memberId]);
    const holder = await owner.connect();
    const a = await api.connect();
    const b = await api.connect();
    try {
      // The 5th wrong PIN stops between its check and its count.
      await holder.query('select pg_advisory_lock($1)', [SLOW_HANDLER_LOCK]);
      const aPid = await pidOf(a);
      const fifth = call(a, SLOW_PROBE, ask('1111'), t.cashier.caller)
        .then(() => 'ok')
        .catch((e: unknown) => toRpcError(e).key);
      await waitUntilBlocked(aPid);
      // The right PIN cannot check meanwhile: it waits for the approver.
      const bPid = await pidOf(b);
      const right = call(b, PROBE, ask('2468'), t.cashier.caller)
        .then(() => 'ok')
        .catch((e: unknown) => toRpcError(e).key);
      await waitUntilBlocked(bPid);
      await holder.query('select pg_advisory_unlock($1)', [SLOW_HANDLER_LOCK]);
      expect(await fifth).toBe('approval_locked');
      await a.query('commit');
      expect(await right).toBe('approval_locked');
      await b.query('rollback');
      expect(await pinState(t.manager)).toEqual({ attempts: 0, locked: true });
    } finally {
      await holder.query('select pg_advisory_unlock_all()');
      holder.release();
      a.release();
      b.release();
    }
  });

  // -------------------------------------------------------------------------
  // Inventory (M1): a device once (invariant 1), stock never below zero and
  // the sum of its movements (invariant 2), gapless numbers (1.10), and the
  // lock order (1.11) across variants
  // -------------------------------------------------------------------------
  it('receipts of the same IMEI at once: exactly one wins, the others are duplicates', async () => {
    const shop = await newShop(db());
    const variant = (await phone(db(), shop)).variantIds[0] ?? '';
    const shared = imei();
    for (const n of [2, 6]) {
      const code = n === 2 ? shared : imei();
      const ready = barrier(n);
      const outcomes = await Promise.all(
        Array.from({ length: n }, (_, i) =>
          parallel<{ receipt_no: string }>(
            'receive_goods',
            {
              idempotency_key: uuid(), shop_id: shop.shopId, branch_id: shop.branchId,
              // Half of them bring it as the second device of two.
              lines: [{
                variant_id: variant, unit_cost: 300000,
                units: i % 2 === 0 ? [{ imei1: code, condition: 'new' }] : [{ imei1: imei(), condition: 'new' }, { imei1: code, condition: 'new' }],
              }],
            },
            shop.owner,
            ready,
          ),
        ),
      );
      expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
      expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(Array.from({ length: n - 1 }, () => 'imei_duplicate'));
      const owners = await db().sql('select unit_id from app.unit_imeis where shop_id = $1 and imei = $2', [shop.shopId, code]);
      expect(owners).toHaveLength(1);
    }
    const numbers = await db().sql<{ receipt_no: string }>('select receipt_no from app.goods_receipts where shop_id = $1 order by 1', [
      shop.shopId,
    ]);
    expect(numbers.map((r) => r.receipt_no)).toEqual(['GR-000001', 'GR-000002']);
  });

  it('write-offs at once never take stock below zero, and number gaplessly', async () => {
    const shop = await newShop(db());
    const variant = (await item(db(), shop)).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: variant, qty: 5, unit_cost: 1000 }]);
    const ready = barrier(8);
    const outcomes = await Promise.all(
      Array.from({ length: 8 }, () =>
        parallel<{ adjustment_no: string }>(
          'adjust_stock',
          {
            idempotency_key: uuid(), shop_id: shop.shopId, branch_id: shop.branchId,
            reason: 'damaged', lines: [{ variant_id: variant, qty_delta: -1 }],
          },
          shop.owner,
          ready,
        ),
      ),
    );
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(['insufficient_stock', 'insufficient_stock', 'insufficient_stock']);
    const numbers = outcomes.flatMap((o) => (o.ok ? [o.value.data.adjustment_no] : [])).sort();
    expect(numbers).toEqual(['ADJ-000001', 'ADJ-000002', 'ADJ-000003', 'ADJ-000004', 'ADJ-000005']);
    expect(await level(db(), variant, shop.branchId)).toMatchObject({ on_hand: 0 });
    expect(await average(db(), variant)).toEqual({ avg_cost: 1000, qty_basis: 0 });
  });

  it('receipts of two variants in either order at once: no deadlock, no lost update', async () => {
    const shop = await newShop(db());
    const first = (await item(db(), shop)).variantIds[0] ?? '';
    const second = (await item(db(), shop, { name: 'كابل' })).variantIds[0] ?? '';
    const ready = barrier(8);
    const outcomes = await Promise.all(
      Array.from({ length: 8 }, (_, i) => {
        const lines = [
          { variant_id: first, qty: 1, unit_cost: 1000 },
          { variant_id: second, qty: 2, unit_cost: 500 },
        ];
        return parallel<{ receipt_no: string }>(
          'receive_goods',
          { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: shop.branchId, lines: i % 2 === 0 ? lines : lines.reverse() },
          shop.owner,
          ready,
        );
      }),
    );
    expect(outcomes.filter((o) => !o.ok)).toEqual([]);
    expect(await level(db(), first, shop.branchId)).toMatchObject({ on_hand: 8 });
    expect(await level(db(), second, shop.branchId)).toMatchObject({ on_hand: 16 });
    expect(await average(db(), first)).toEqual({ avg_cost: 1000, qty_basis: 8 });
    expect(await average(db(), second)).toEqual({ avg_cost: 500, qty_basis: 16 });
    const numbers = outcomes.flatMap((o) => (o.ok ? [o.value.data.receipt_no] : [])).sort();
    expect(numbers).toEqual(Array.from({ length: 8 }, (_, i) => `GR-00000${i + 1}`));
  });

  // -------------------------------------------------------------------------
  // Sales (M2): a device sold once (invariant 1), gapless invoice numbers
  // (1.10, invariant 5), the shift's lock against its count and close (3.4,
  // invariant 7), and the lock order (1.11)
  // -------------------------------------------------------------------------
  function sale(shop: Shop, t: Till, lines: Json[], payments: Json[], extra: { [key: string]: Json } = {}): Json {
    return {
      idempotency_key: uuid(),
      shop_id: shop.shopId,
      branch_id: t.branch,
      register_id: t.registerId,
      lines,
      payments,
      invoice: { subtype: 'simplified' },
      ...extra,
    };
  }
  const cash = (amount: number): Json[] => [{ tender: 'cash', amount }];
  const keyOf = (promise: Promise<unknown>): Promise<string> =>
    promise.then(
      () => 'ok',
      (e: unknown) => toRpcError(e).key,
    );

  it('sales of the same device at once: one sells it, the others find it sold', async () => {
    const shop = await newShop(db());
    const variant = (await phone(db(), shop)).variantIds[0] ?? '';
    const devices = await receiveDevices(db(), shop, variant, 1);
    const t = await till(db(), shop);
    const ready = barrier(6);
    const outcomes = await Promise.all(
      Array.from({ length: 6 }, () =>
        parallel<SaleResult>('complete_sale', sale(shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 1 }], cash(349900)), shop.owner, ready),
      ),
    );
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(Array.from({ length: 5 }, () => 'unit_not_available'));
    expect(await unitStatus(db(), devices.unitIds[0] ?? '')).toBe('sold');
    const [rows] = await db().sql<{ sales: number; links: number }>(
      `select (select count(*)::int from app.sales where shop_id = $1) as sales,
              (select count(*)::int from app.unit_sales where shop_id = $1) as links`,
      [shop.shopId],
    );
    expect(rows).toEqual({ sales: 1, links: 1 });
    expect(await shiftCash(db(), t.shiftId)).toBe(349900);
  });

  it('a double tap at once with one key: one sale, the other replays it', async () => {
    const shop = await newShop(db());
    const variant = (await phone(db(), shop)).variantIds[0] ?? '';
    const devices = await receiveDevices(db(), shop, variant, 1);
    const t = await till(db(), shop);
    const params = sale(shop, t, [{ unit_id: devices.unitIds[0] ?? '', qty: 1 }], cash(349900));
    const a = await api.connect();
    const b = await api.connect();
    try {
      const first = await call<SaleResult>(a, 'complete_sale', params, shop.owner);
      const bPid = await pidOf(b);
      const second = call<SaleResult>(b, 'complete_sale', params, shop.owner);
      await waitUntilBlocked(bPid);
      await a.query('commit');
      const replayed = await second;
      await b.query('commit');
      expect(replayed.data).toEqual(first.data);
      expect(replayed.meta.replayed).toBe(true);
      const [n] = await db().sql<{ n: number }>('select count(*)::int as n from app.sales where shop_id = $1', [shop.shopId]);
      expect(n?.n).toBe(1);
    } finally {
      a.release();
      b.release();
    }
  });

  it('sales of one model at once take different devices, until there are none', async () => {
    const shop = await newShop(db());
    const variant = (await phone(db(), shop)).variantIds[0] ?? '';
    const devices = await receiveDevices(db(), shop, variant, 3);
    const t = await till(db(), shop);
    const ready = barrier(5);
    const outcomes = await Promise.all(
      Array.from({ length: 5 }, () =>
        parallel<SaleResult>('complete_sale', sale(shop, t, [{ variant_id: variant, qty: 1 }], cash(349900)), shop.owner, ready),
      ),
    );
    const sold = outcomes.flatMap((o) => (o.ok ? [o.value.data.lines[0]?.unit_id ?? ''] : []));
    expect([...sold].sort()).toEqual([...devices.unitIds].sort());
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(['insufficient_stock', 'insufficient_stock']);
    expect(await average(db(), variant)).toEqual({ avg_cost: 300000, qty_basis: 0 });
  });

  it('invoice numbers stay gapless under parallel sales, half failing after taking theirs', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop)).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 50, unit_cost: 1500 }]);
    const t = await till(db(), shop);
    // A bank transfer with the reference FAIL fails at its payment, after
    // the sale has taken its number and its stock.
    await owner.query(`
      create or replace function private.test_conc_fail_payment() returns trigger
      language plpgsql set search_path = '' as $$
      begin
        raise exception using errcode = 'P0001', message = 'state_conflict', detail = '{"test": true}';
      end $$;
      create trigger test_conc_fail_payment before insert on app.payments for each row
        when (new.shop_id = '${shop.shopId}'::uuid and new.reference = 'FAIL')
        execute function private.test_conc_fail_payment();`);
    try {
      const ready = barrier(10);
      const outcomes = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          parallel<SaleResult>(
            'complete_sale',
            sale(shop, t, [{ variant_id: charger, qty: 1 }], [{ tender: 'bank_transfer', amount: 7900, reference: i % 2 === 0 ? 'FAIL' : 'OK' }]),
            shop.owner,
            ready,
          ),
        ),
      );
      expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(Array.from({ length: 5 }, () => 'state_conflict'));
      const numbers = outcomes.flatMap((o) => (o.ok ? [o.value.data.document.document_no] : [])).sort();
      expect(numbers).toEqual(['B01-000001', 'B01-000002', 'B01-000003', 'B01-000004', 'B01-000005']);
    } finally {
      await owner.query('drop trigger if exists test_conc_fail_payment on app.payments; drop function if exists private.test_conc_fail_payment();');
    }
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 45 });
  });

  it('a count waits for a sale on its shift, and counts it', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const t = await till(db(), shop, { float: 10000 });
    const s = await api.connect();
    const c = await api.connect();
    try {
      await call(s, 'complete_sale', sale(shop, t, [{ variant_id: charger, qty: 1 }], cash(10000)), shop.owner);
      const cPid = await pidOf(c);
      const counting = call<{ expected: { tender: string; amount: number }[]; variance: number }>(
        c,
        'submit_shift_count',
        { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: t.branch, shift_id: t.shiftId, counts: [{ tender: 'cash', counted: 20000 }] },
        shop.owner,
      );
      await waitUntilBlocked(cPid);
      await s.query('commit');
      const counted = await counting;
      await c.query('commit');
      expect(counted.data).toMatchObject({ expected: [{ tender: 'cash', amount: 20000 }], variance: 0 });
    } finally {
      s.release();
      c.release();
    }
  });

  it('a sale racing the count or the close of its shift waits for it, and is refused', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const t = await till(db(), shop, { float: 10000 });
    const holder = await api.connect();
    const seller = await api.connect();
    try {
      const sellerPid = await pidOf(seller);
      // The count holds the shift; the sale waits, then finds it counted.
      await call(
        holder,
        'submit_shift_count',
        { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: t.branch, shift_id: t.shiftId, counts: [{ tender: 'cash', counted: 10000 }] },
        shop.owner,
      );
      const duringCount = keyOf(call(seller, 'complete_sale', sale(shop, t, [{ variant_id: charger, qty: 1 }], cash(10000)), shop.owner));
      await waitUntilBlocked(sellerPid);
      await holder.query('commit');
      expect(await duringCount).toBe('shift_counted');
      await seller.query('rollback');

      // The close holds it; the sale waits, then finds it closed.
      await call(
        holder,
        'close_shift',
        { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: t.branch, shift_id: t.shiftId, float_kept: 10000 },
        shop.owner,
      );
      const duringClose = keyOf(
        call(seller, 'complete_sale', sale(shop, t, [{ variant_id: charger, qty: 1 }], cash(10000), { shift_id: t.shiftId }), shop.owner),
      );
      await waitUntilBlocked(sellerPid);
      await holder.query('commit');
      expect(await duringClose).toBe('shift_closed');
      await seller.query('rollback');
    } finally {
      holder.release();
      seller.release();
    }
    expect(await level(db(), charger, shop.branchId)).toMatchObject({ on_hand: 5 });
    expect(await shiftCash(db(), t.shiftId)).toBe(10000);
  });

  it("a sale and update_shop_profile wait for each other on the shop's row, and the invoice agrees with itself", async () => {
    const shop = await vatShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const t = await till(db(), shop);
    const profile = async (values: { [key: string]: Json }): Promise<Json> => {
      const [row] = await db().sql<{ version: number }>('select version from app.shops where id = $1', [shop.shopId]);
      return { idempotency_key: uuid(), shop_id: shop.shopId, version: row?.version ?? 0, ...values };
    };
    const issued = async (saleId: string) =>
      (
        await db().sql<{ vat_registered: boolean; vat_total: number; categories: string; zatca: number }>(
          `select d.vat_registered, d.vat_total::int,
                  (select string_agg(l.tax_category, ',' order by l.line_no) from app.tax_document_lines l
                    where l.document_id = d.id) as categories,
                  (select count(*)::int from app.zatca_documents z where z.document_id = d.id) as zatca
             from app.tax_documents d where d.sale_id = $1`,
          [saleId],
        )
      )[0];
    const holder = await api.connect();
    const seller = await api.connect();
    try {
      // The profile holds the shop: the sale waits, then sells as the shop now is.
      await call(holder, 'update_shop_profile', await profile({ vat_registered: false }), shop.owner);
      const sellerPid = await pidOf(seller);
      const waiting = call<SaleResult>(seller, 'complete_sale', sale(shop, t, [{ variant_id: charger, qty: 1 }], cash(10000)), shop.owner);
      await waitUntilBlocked(sellerPid);
      await holder.query('commit');
      const first = await waiting;
      await seller.query('commit');
      expect(await issued(first.data.sale_id)).toEqual({ vat_registered: false, vat_total: 0, categories: 'O', zatca: 0 });

      // The sale holds the shop: the profile waits for it, and the sale issues as the shop was.
      const holderPid = await pidOf(holder);
      const second = await call<SaleResult>(seller, 'complete_sale', sale(shop, t, [{ variant_id: charger, qty: 1 }], cash(10000)), shop.owner);
      const registering = call(holder, 'update_shop_profile', await profile({ vat_registered: true }), shop.owner);
      await waitUntilBlocked(holderPid);
      await seller.query('commit');
      await registering;
      await holder.query('commit');
      expect(await issued(second.data.sale_id)).toEqual({ vat_registered: false, vat_total: 0, categories: 'O', zatca: 0 });
      const third = await sell3();
      expect(await issued(third)).toMatchObject({ vat_registered: true, categories: 'S', zatca: 1 });
    } finally {
      holder.release();
      seller.release();
    }

    async function sell3(): Promise<string> {
      const c = await api.connect();
      try {
        const res = await call<SaleResult>(c, 'complete_sale', sale(shop, t, [{ variant_id: charger, qty: 1 }], cash(10000)), shop.owner);
        await c.query('commit');
        return res.data.sale_id;
      } finally {
        c.release();
      }
    }
  });

  it('a cash sale giving change and a paid-out at once: the drawer never pays out cash it does not hold', async () => {
    const shop = await newShop(db());
    const charger = (await item(db(), shop, { price: 10000 })).variantIds[0] ?? '';
    await receive(db(), shop, [{ variant_id: charger, qty: 5, unit_cost: 1500 }]);
    const t = await till(db(), shop, { float: 10000 });
    const ready = barrier(2);
    const [sold, paidOut] = await Promise.all([
      parallel<SaleResult>(
        'complete_sale',
        sale(shop, t, [{ variant_id: charger, qty: 1 }], [{ tender: 'cash', amount: 10000, tendered: 20000 }]),
        shop.owner,
        ready,
      ),
      parallel(
        'record_cash_movement',
        { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: t.branch, shift_id: t.shiftId, type: 'paid_out', amount: 15000, reason: 'مورد' },
        shop.owner,
        ready,
      ),
    ]);
    expect(sold.ok && sold.value.data.change).toBe(10000);
    // Before the sale the drawer holds 100.00, after it 200.00: the paid-out of 150.00 passes only after it.
    if (paidOut.ok) {
      expect(await shiftCash(db(), t.shiftId)).toBe(5000);
    } else {
      expect(paidOut.key).toBe('cash_exceeds_drawer');
      expect(await shiftCash(db(), t.shiftId)).toBe(20000);
    }
  });

  it('paid-outs at once never take more than the drawer holds', async () => {
    const shop = await newShop(db());
    const t = await till(db(), shop, { float: 10000 });
    const ready = barrier(5);
    const outcomes = await Promise.all(
      Array.from({ length: 5 }, () =>
        parallel(
          'record_cash_movement',
          { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: t.branch, shift_id: t.shiftId, type: 'paid_out', amount: 3000, reason: 'مصروف' },
          shop.owner,
          ready,
        ),
      ),
    );
    expect(outcomes.filter((o) => o.ok)).toHaveLength(3);
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(['cash_exceeds_drawer', 'cash_exceeds_drawer']);
    expect(await shiftCash(db(), t.shiftId)).toBe(1000);
  });

  it('one drawer opened at once from four tills: one shift', async () => {
    const shop = await newShop(db());
    const [drawer] = await db().sql<{ id: string }>(`select id from app.registers where shop_id = $1`, [shop.shopId]);
    const ready = barrier(4);
    const outcomes = await Promise.all(
      Array.from({ length: 4 }, () =>
        parallel(
          'open_shift',
          { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: shop.branchId, register_id: drawer?.id ?? '', opening_counted: 0 },
          shop.owner,
          ready,
        ),
      ),
    );
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(Array.from({ length: 3 }, () => 'shift_already_open'));
  });

  it('sales of two items in either order at once: no deadlock, the stock exact', async () => {
    const shop = await newShop(db());
    const first = (await item(db(), shop)).variantIds[0] ?? '';
    const second = (await item(db(), shop, { name: 'كابل', price: 2500 })).variantIds[0] ?? '';
    await receive(db(), shop, [
      { variant_id: first, qty: 20, unit_cost: 1000 },
      { variant_id: second, qty: 20, unit_cost: 500 },
    ]);
    const t = await till(db(), shop);
    const ready = barrier(8);
    const outcomes = await Promise.all(
      Array.from({ length: 8 }, (_, i) => {
        const lines = [
          { variant_id: first, qty: 1 },
          { variant_id: second, qty: 2 },
        ];
        return parallel<SaleResult>('complete_sale', sale(shop, t, i % 2 === 0 ? lines : lines.reverse(), cash(7900 + 5000)), shop.owner, ready);
      }),
    );
    expect(outcomes.filter((o) => !o.ok)).toEqual([]);
    expect(await level(db(), first, shop.branchId)).toMatchObject({ on_hand: 12 });
    expect(await level(db(), second, shop.branchId)).toMatchObject({ on_hand: 4 });
    const numbers = outcomes.flatMap((o) => (o.ok ? [o.value.data.document.document_no] : [])).sort();
    expect(numbers).toEqual(Array.from({ length: 8 }, (_, i) => `B01-00000${i + 1}`));
  });

  // -------------------------------------------------------------------------
  // After the sale (M3): a device returned once and never sold while its
  // return is under way (invariants 1, 2; the invoice and the device locked,
  // 1.11), a trade-in bought once, one row per stored file (S3)
  // -------------------------------------------------------------------------
  function returnOf(shop: Shop, t: Till, documentId: string, lines: Json[], amount: number): Json {
    return {
      idempotency_key: uuid(),
      shop_id: shop.shopId,
      branch_id: t.branch,
      document_id: documentId,
      lines,
      refunds: [{ tender: 'cash', amount }],
      shift_id: t.shiftId,
      reason: 'customer_return',
    };
  }

  /** A device sold from the till, with its line. */
  async function soldDevice(shop: Shop, t: Till) {
    const variant = (await phone(db(), shop)).variantIds[0] ?? '';
    const devices = await receiveDevices(db(), shop, variant, 1);
    const unitId = devices.unitIds[0] ?? '';
    const sold = await db().rpc<SaleResult>('complete_sale', sale(shop, t, [{ unit_id: unitId, qty: 1 }], cash(349900)), shop.owner);
    const [line] = await db().sql<{ id: string }>('select id from app.tax_document_lines where document_id = $1', [sold.data.document.id]);
    return { unitId, imei: devices.imeis[0] ?? '', documentId: sold.data.document.id, lineId: line?.id ?? '' };
  }

  it('returns of the same device at once: one takes it back, the others find nothing left to return', async () => {
    const shop = await newShop(db());
    const t = await till(db(), shop);
    const d = await soldDevice(shop, t);
    const ready = barrier(4);
    const outcomes = await Promise.all(
      Array.from({ length: 4 }, () =>
        parallel('create_return', returnOf(shop, t, d.documentId, [{ line_id: d.lineId, qty: 1, imei: d.imei, disposition: 'restock' }], 349900), shop.owner, ready),
      ),
    );
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(['return_qty_exceeds', 'return_qty_exceeds', 'return_qty_exceeds']);
    expect(await unitStatus(db(), d.unitId)).toBe('in_stock');
    expect(await shiftCash(db(), t.shiftId)).toBe(0);
    const [n] = await db().sql<{ n: number }>(`select count(*)::int as n from app.tax_documents where shop_id = $1 and type_code = 381`, [shop.shopId]);
    expect(n?.n).toBe(1);
  });

  it('a sale of a device while its return is under way waits for it: sold once it is back, refused if the return fails', async () => {
    for (const end of ['commit', 'rollback'] as const) {
      const shop = await newShop(db());
      const t = await till(db(), shop, { float: 400000 });
      const d = await soldDevice(shop, t);
      const a = await api.connect();
      const b = await api.connect();
      try {
        await call(a, 'create_return', returnOf(shop, t, d.documentId, [{ line_id: d.lineId, qty: 1, imei: d.imei, disposition: 'restock' }], 349900), shop.owner);
        const bPid = await pidOf(b);
        const again = keyOf(call<SaleResult>(b, 'complete_sale', sale(shop, t, [{ unit_id: d.unitId, qty: 1 }], cash(349900)), shop.owner));
        await waitUntilBlocked(bPid);
        await a.query(end);
        expect(await again, end).toBe(end === 'commit' ? 'ok' : 'unit_not_available');
        await b.query(end === 'commit' ? 'commit' : 'rollback');
        expect(await unitStatus(db(), d.unitId)).toBe('sold');
        const [links] = await db().sql<{ active: number; all: number }>(
          `select count(*) filter (where returned_at is null)::int as active, count(*)::int as all from app.unit_sales where unit_id = $1`,
          [d.unitId],
        );
        expect(links, end).toEqual(end === 'commit' ? { active: 1, all: 2 } : { active: 1, all: 1 });
      } finally {
        a.release();
        b.release();
      }
    }
  });

  it('acceptances of the same trade-in at once: one buys the device, the others find it bought', async () => {
    const shop = await newShop(db());
    const variant = (await phone(db(), shop)).variantIds[0] ?? '';
    const ti = await assessedTradeIn(db(), shop, variant, { offer: 80000 });
    const ready = barrier(4);
    const outcomes = await Promise.all(
      Array.from({ length: 4 }, () =>
        parallel(
          'accept_trade_in',
          { idempotency_key: uuid(), shop_id: shop.shopId, branch_id: shop.branchId, trade_in_id: ti.tradeInId, payout: { method: 'store_credit' } },
          shop.owner,
          ready,
        ),
      ),
    );
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(['state_conflict', 'state_conflict', 'state_conflict']);
    const [rows] = await db().sql<{ units: number; credit: number }>(
      `select (select count(*)::int from app.device_units where shop_id = $1) as units,
              (select coalesce(sum(delta), 0)::int from app.store_credit_ledger where customer_id = $2) as credit`,
      [shop.shopId, ti.customerId],
    );
    expect(rows).toEqual({ units: 1, credit: 80000 });
  });

  it('saves of one stored file at once: the same member gets one attachment; of two members, one wins', async () => {
    const shop = await newShop(db());
    const cashier = await addMember(db(), shop, 'cashier');
    const attach = (path: string): Json => ({
      idempotency_key: uuid(),
      shop_id: shop.shopId,
      kind: 'photo',
      entity_type: 'credit_note',
      storage_path: path,
      sha256: 'f'.repeat(64),
      mime: 'image/jpeg',
      bytes: 2048,
    });
    const mine = `${shop.shopId}/returns/${uuid()}.jpg`;
    const ready = barrier(4);
    const same = await Promise.all(
      Array.from({ length: 4 }, () => parallel<{ attachment_id: string }>('create_attachment', attach(mine), cashier.caller, ready)),
    );
    const ids = new Set(same.flatMap((o) => (o.ok ? [o.value.data.attachment_id] : [o.key])));
    expect(ids.size).toBe(1);
    expect(same.every((o) => o.ok)).toBe(true);

    const contested = `${shop.shopId}/returns/${uuid()}.jpg`;
    const two = barrier(2);
    const outcomes = await Promise.all([
      parallel('create_attachment', attach(contested), cashier.caller, two),
      parallel('create_attachment', attach(contested), shop.owner, two),
    ]);
    expect(outcomes.filter((o) => o.ok)).toHaveLength(1);
    expect(outcomes.filter((o) => !o.ok).map((o) => !o.ok && o.key)).toEqual(['attachment_path_taken']);
    const [n] = await db().sql<{ n: number }>('select count(*)::int as n from app.attachments where storage_path = any ($1)', [[mine, contested]]);
    expect(n?.n).toBe(2);
  });
});
