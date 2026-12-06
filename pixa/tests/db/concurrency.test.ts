// Concurrent calls (contracts 1.4 rule 5, 1.10, 1.11). Postgres 17 only:
// PGlite has one connection, so nothing runs at the same time there.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadCatalog, planCall, settle, type Catalog, type Envelope } from '../../src/backend/adapters/pglite/rpc.ts';
import type { Json } from '../../src/backend/rpc-error.ts';
import { newShop, pendingInvoice, uuid } from './fixtures.ts';
import { rawText, SERVICE, sessionFor, setupTestDb, type Caller } from './harness.ts';

const target = inject('pixaDb');
const db = setupTestDb();

describe.runIf(target.engine === 'pg17')('concurrency (Postgres 17)', () => {
  let api: pg.Pool;
  let owner: pg.Pool;
  let catalog: Catalog;

  beforeAll(async () => {
    if (target.engine !== 'pg17') return;
    const base = { host: target.host, port: target.port, database: target.database };
    api = new pg.Pool({ ...base, user: target.apiUser, password: target.apiPassword, max: 20 });
    owner = new pg.Pool({ ...base, user: target.ownerUser, password: target.ownerPassword, max: 12 });
    catalog = await loadCatalog((q) => owner.query(q));
  });

  afterAll(async () => {
    await Promise.all([api?.end(), owner?.end()]);
  });

  /** A call inside a transaction the test ends itself. */
  async function open(client: pg.PoolClient, name: string, params: Json, as: Caller) {
    const plan = planCall(catalog, name, params, sessionFor(as));
    await client.query('begin');
    await client.query(plan.setupSql, plan.setupParams);
    return plan;
  }

  async function call<T>(client: pg.PoolClient, name: string, params: Json, as: Caller): Promise<Envelope<T>> {
    const plan = await open(client, name, params, as);
    const r = await client.query<{ r: string }>({ text: plan.callSql, values: plan.callParams, types: rawText });
    const s = await client.query<{ status: string | null }>({ text: plan.statusSql, types: rawText });
    return settle<T>(plan.kind, r.rows[0]?.r, s.rows[0]?.status);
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

  it("PIXA's invoice numbers stay gapless under parallel payments", async () => {
    const shops = await Promise.all(Array.from({ length: 4 }, () => newShop(db())));
    const invoices: { shopId: string; id: string; total: number }[] = [];
    for (const shop of shops) {
      for (let i = 0; i < 2; i++) invoices.push({ shopId: shop.shopId, ...(await pendingInvoice(db(), shop)) });
    }
    const results = await Promise.all(
      invoices.map(async (inv) => {
        const client = await api.connect();
        try {
          const res = await call<{ applied: boolean }>(
            client,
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
          );
          await client.query('commit');
          return res.data.applied;
        } catch (e) {
          await client.query('rollback');
          throw e;
        } finally {
          client.release();
        }
      }),
    );
    expect(results.every(Boolean)).toBe(true);
    const rows = await db().sql<{ series_no: number }>(
      'select series_no::int from app.subscription_invoices where id = any ($1::uuid[]) order by series_no',
      [invoices.map((i) => i.id)],
    );
    const numbers = rows.map((r) => r.series_no);
    expect(new Set(numbers).size).toBe(invoices.length);
    expect((numbers.at(-1) ?? 0) - (numbers[0] ?? 0)).toBe(invoices.length - 1);
  });

  it('document numbers stay gapless when parallel transactions roll back', async () => {
    const shop = await newShop(db());
    const [unit] = await db().sql<{ id: string }>(`select id from app.issuing_units where shop_id = $1 and code = 'B01'`, [shop.shopId]);
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const client = await owner.connect();
        try {
          await client.query('begin');
          const { rows } = await client.query<{ document_no: string }>('select document_no from private.next_document_no($1, $2)', [
            shop.shopId,
            unit?.id,
          ]);
          await new Promise((r) => setTimeout(r, 5));
          if (i % 2 === 0) {
            await client.query('rollback');
            return null;
          }
          await client.query('commit');
          return rows[0]?.document_no ?? null;
        } finally {
          client.release();
        }
      }),
    );
    const committed = outcomes.filter((n): n is string => n !== null).sort();
    expect(committed).toEqual(['B01-000001', 'B01-000002', 'B01-000003', 'B01-000004', 'B01-000005']);
  });
});
