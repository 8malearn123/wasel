/**
 * The database under test, the same way on both engines (plan 3.6):
 *
 * - PGlite: each test file loads its own copy of the template built by the
 *   global setup. Calls go through the app's own one-round-trip adapter.
 * - Postgres 17: one shared database; calls log in as `authenticator` and
 *   switch role per transaction, like PostgREST.
 *
 * After every test, private.invariant_violations() must be empty and the
 * clock goes back to real time.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, expect, inject } from 'vitest';
import {
  createPgliteRpc,
  loadCatalog,
  planCall,
  settle,
  type Catalog,
  type Envelope,
  type Session,
} from '../../src/backend/adapters/pglite/rpc.ts';
import { toRpcError, type Json } from '../../src/backend/rpc-error.ts';
import type { DbTarget } from './target.ts';

export type Row = Record<string, unknown>;

/** Who calls. */
export type Caller =
  | { kind: 'user'; userId: string; name?: string }
  | { kind: 'anon' }
  | { kind: 'service' };

export const asUser = (userId: string, name?: string): Caller => ({ kind: 'user', userId, name });
export const ANON: Caller = { kind: 'anon' };
export const SERVICE: Caller = { kind: 'service' };

export function sessionFor(caller: Caller): Session {
  switch (caller.kind) {
    case 'user':
      return {
        role: 'authenticated',
        claims: {
          sub: caller.userId,
          role: 'authenticated',
          user_metadata: caller.name ? { name: caller.name } : {},
        },
      };
    case 'anon':
      return { role: 'anon', claims: null };
    case 'service':
      return { role: 'service_role', claims: { role: 'service_role' } };
  }
}

export interface TestDb {
  readonly engine: 'pglite' | 'pg17';
  /** As the schema owner: fixtures and assertions. One statement. */
  sql<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** As the schema owner: a script of several statements. */
  exec(text: string): Promise<void>;
  /** An api endpoint, called the way the app calls it. */
  rpc<T = Json>(name: string, params: Json, as: Caller): Promise<Envelope<T>>;
  /** Plain SQL as an API role, under row level security, in its own transaction. */
  sqlAs<T extends Row = Row>(as: Caller, text: string, params?: unknown[]): Promise<T[]>;
  /** Re-read the api allow-list (after a test creates a probe endpoint). */
  refreshCatalog(): Promise<void>;
  close(): Promise<void>;
}

export const engine = (): 'pglite' | 'pg17' => inject('pixaDb').engine;

const SETUP_ROLE_SQL = `select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`;

function roleParams(caller: Caller): string[] {
  const s = sessionFor(caller);
  return [s.role ?? 'anon', JSON.stringify(s.claims ?? { role: s.role })];
}

async function openPglite(templatePath: string): Promise<TestDb> {
  const db = await PGlite.create({ loadDataDir: new Blob([readFileSync(templatePath)]) });
  let catalog: Catalog = await loadCatalog((q) => db.query<Row>(q));
  let rpc = createPgliteRpc(db, catalog);
  return {
    engine: 'pglite',
    async sql<T extends Row>(text: string, params?: unknown[]) {
      return (await db.query<T>(text, params)).rows;
    },
    async exec(text: string) {
      await db.exec(text);
    },
    rpc: (name, params, as) => rpc(name, params, sessionFor(as)),
    async sqlAs<T extends Row>(as: Caller, text: string, params?: unknown[]) {
      return await db.transaction(async (tx) => {
        await tx.query(SETUP_ROLE_SQL, roleParams(as));
        return (await tx.query<T>(text, params)).rows;
      });
    },
    async refreshCatalog() {
      catalog = await loadCatalog((q) => db.query<Row>(q));
      rpc = createPgliteRpc(db, catalog);
    },
    close: () => db.close(),
  };
}

/** Results as text, parsed by the adapter, exactly as on PGlite. */
export const rawText: pg.CustomTypesConfig = {
  getTypeParser: (() => (value: string) => value) as pg.CustomTypesConfig['getTypeParser'],
};

async function openPg17(target: Extract<DbTarget, { engine: 'pg17' }>): Promise<TestDb> {
  const base = { host: target.host, port: target.port, database: target.database };
  const owner = new pg.Pool({ ...base, user: target.ownerUser, password: target.ownerPassword, max: 2 });
  const api = new pg.Pool({ ...base, user: target.apiUser, password: target.apiPassword, max: 12 });
  let catalog: Catalog = await loadCatalog((q) => owner.query<Row>(q));

  async function inTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await api.connect();
    let broken: Error | undefined;
    try {
      await client.query('begin');
      const out = await fn(client);
      await client.query('commit');
      return out;
    } catch (e) {
      await client.query('rollback').catch((re: unknown) => {
        broken = re instanceof Error ? re : new Error(String(re));
      });
      throw e;
    } finally {
      client.release(broken);
    }
  }

  return {
    engine: 'pg17',
    async sql<T extends Row>(text: string, params?: unknown[]) {
      return (await owner.query<T>(text, params)).rows;
    },
    async exec(text: string) {
      await owner.query(text);
    },
    async rpc<T = Json>(name: string, params: Json, as: Caller): Promise<Envelope<T>> {
      const plan = planCall(catalog, name, params, sessionFor(as));
      let result: { text?: string | null; status?: string | null };
      try {
        result = await inTransaction(async (client) => {
          await client.query(plan.setupSql, plan.setupParams);
          const r = await client.query<{ r: string | null }>({ text: plan.callSql, values: plan.callParams, types: rawText });
          const s = await client.query<{ status: string | null }>({ text: plan.statusSql, types: rawText });
          return { text: r.rows[0]?.r, status: s.rows[0]?.status };
        });
      } catch (e) {
        throw toRpcError(e);
      }
      return settle<T>(plan.kind, result.text, result.status);
    },
    async sqlAs<T extends Row>(as: Caller, text: string, params?: unknown[]) {
      return await inTransaction(async (client) => {
        await client.query(SETUP_ROLE_SQL, roleParams(as));
        return (await client.query<T>(text, params)).rows;
      });
    },
    async refreshCatalog() {
      catalog = await loadCatalog((q) => owner.query<Row>(q));
    },
    async close() {
      await Promise.all([owner.end(), api.end()]);
    },
  };
}

export async function openTestDb(): Promise<TestDb> {
  const target = inject('pixaDb');
  return target.engine === 'pglite' ? openPglite(target.templatePath) : openPg17(target);
}

/**
 * One database for the test file. After each test: no invariant broken, and
 * the clock back to real time.
 */
export function setupTestDb(): () => TestDb {
  let current: TestDb | undefined;
  beforeAll(async () => {
    current = await openTestDb();
  });
  afterEach(async () => {
    if (!current) return;
    const violations = await current.sql('select invariant, detail from private.invariant_violations()');
    await current.sql('select private.set_clock()');
    expect(violations, 'private.invariant_violations()').toEqual([]);
  });
  afterAll(async () => {
    await current?.close();
  });
  return () => {
    if (!current) throw new Error('the test database is not open yet');
    return current;
  };
}
