// Evidence for question 2: does the Supabase-style setup really work, and is
// it really enforced, given that PGlite's own session user is a superuser?
// Runs on both engines; engine-specific facts are recorded, not hidden.
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest'
import { mkdirSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { openBackend, type Backend } from './harness.ts'
import { newShop, rawError, receive, rpcError, sellParams } from './fixtures.ts'

let b: Backend
const record: Record<string, unknown> = {}

beforeAll(async () => {
  b = await openBackend()
  record.engine = b.label
})
afterAll(async () => {
  if (b) {
    mkdirSync(new URL('../results/', import.meta.url), { recursive: true })
    const pkg = inject('pgliteTemplate')?.pkg ?? ''
    const suffix = b.name === 'pglite' ? `${pkg.replace('@electric-sql/', '')}-pg${b.serverVersionNum}` : 'pg17'
    writeFileSync(
      new URL(`../results/platform-${suffix}.json`, import.meta.url),
      JSON.stringify(record, null, 2) + '\n',
    )
    await b.close()
  }
})

const pick = (e: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]))
const ERROR_FIELDS = ['name', 'code', 'message', 'detail', 'hint', 'where', 'severity', 'schema', 'table', 'constraint', 'routine']

describe('roles and the per-call role switch', () => {
  test('Supabase roles exist with the same attributes', async () => {
    const r = await b.admin(
      `select rolname, rolcanlogin, rolinherit, rolbypassrls, rolsuper
         from pg_roles where rolname in ('anon','authenticated','service_role','authenticator')
        order by rolname`,
    )
    expect(r.rows).toEqual([
      { rolname: 'anon', rolcanlogin: false, rolinherit: false, rolbypassrls: false, rolsuper: false },
      { rolname: 'authenticated', rolcanlogin: false, rolinherit: false, rolbypassrls: false, rolsuper: false },
      { rolname: 'authenticator', rolcanlogin: true, rolinherit: false, rolbypassrls: false, rolsuper: false },
      { rolname: 'service_role', rolcanlogin: false, rolinherit: false, rolbypassrls: true, rolsuper: false },
    ])
  })

  test('set_config(role, ..., true) applies to the transaction only', async () => {
    const u = await b.newUser()
    const inside = await b.asRole(u, (q) =>
      q(`select current_user as cur, session_user as ses, auth.uid() as uid, auth.role() as role,
                auth.jwt() ->> 'sub' as sub,
                (select rolsuper from pg_roles where rolname = current_user) as cur_super,
                (select rolsuper from pg_roles where rolname = session_user) as ses_super`),
    )
    expect(inside.rows[0]).toMatchObject({ cur: 'authenticated', uid: u.userId, role: 'authenticated', sub: u.userId, cur_super: false })
    // Next transaction without the switch: back to the LOGIN role and no claims.
    // On PGlite that login role is a superuser; on the server it is
    // authenticator, which cannot even read schema auth. So code that forgets
    // the switch works on PGlite and fails in production.
    const after = await b.runner.transaction((q) =>
      q(`select current_user as cur, coalesce(current_setting('request.jwt.claims', true), '') as claims,
                (select rolsuper from pg_roles where rolname = current_user) as super,
                has_schema_privilege('auth', 'usage') as can_use_auth`),
    )
    expect(after.rows[0].cur).not.toBe('authenticated')
    expect(after.rows[0].claims).toBe('')
    record.login_role = {
      session_user: inside.rows[0].ses,
      after_transaction: after.rows[0].cur,
      superuser: after.rows[0].super,
      can_use_schema_auth: after.rows[0].can_use_auth,
    }
  })
})

describe('RLS and GRANTs are enforced after switching to authenticated', () => {
  test('superuser session sees everything; authenticated sees only its shop', async () => {
    const a = await newShop(b)
    const other = await newShop(b)
    await receive(b, a, 'RUH')
    await receive(b, other, 'RUH')
    const all = await b.admin(`select count(distinct shop_id)::int as n from app.device_units where shop_id = any($1)`, [[a.shopId, other.shopId]])
    expect(all.rows[0].n).toBe(2)
    const seen = await b.asRole(a.owner, (q) => q(`select distinct shop_id from app.device_units`))
    expect(seen.rows).toEqual([{ shop_id: a.shopId }])
  })

  test('no direct writes, no private tables, no private functions', async () => {
    const s = await newShop(b)
    const write = await rawError(() =>
      b.asRole(s.owner, (q) => q(`update app.device_units set price_halalas = 1`)),
    )
    expect(write.code).toBe('42501')
    const priv = await rawError(() =>
      b.asRole(s.owner, (q) => q(`select * from private.idempotency`)),
    )
    expect(priv.code).toBe('42501')
    const fn = await rawError(() =>
      b.asRole(s.owner, (q) => q(`select private.invariant_violations()`)),
    )
    expect(fn.code).toBe('42501')
    record.permission_denied_example = pick(write, ERROR_FIELDS)
  })
})

describe('function hygiene (catalog checks, plan 3.3)', () => {
  test('commands are DEFINER, reads are INVOKER, every function pins search_path', async () => {
    const r = await b.admin(
      `select n.nspname || '.' || p.proname as fn, p.prosecdef as definer, p.provolatile as vol,
              p.proconfig as config
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('api', 'private')
        order by 1`,
    )
    const bad = r.rows.filter((x) => !(x.config as string[] | null)?.some((c) => c.startsWith('search_path=')))
    expect(bad).toEqual([])
    const api = Object.fromEntries(
      r.rows.filter((x) => String(x.fn).startsWith('api.')).map((x) => [x.fn, `${x.definer ? 'definer' : 'invoker'}/${x.vol}`]),
    )
    expect(api).toEqual({
      'api.add_member': 'definer/v',
      'api.create_shop': 'definer/v',
      'api.list_invoices': 'invoker/s',
      'api.list_units': 'invoker/s',
      'api.my_shops': 'invoker/s',
      'api.public_info': 'invoker/s',
      'api.receive_unit': 'definer/v',
      'api.sell_unit': 'definer/v',
    })
    // search_path = '' is stored as an empty quoted string.
    const cfg = r.rows.find((x) => x.fn === 'api.sell_unit')?.config
    record.search_path_proconfig = cfg
  })

  test('EXECUTE: nobody via PUBLIC, anon only on the allow-list', async () => {
    const r = await b.admin(
      `select p.proname as fn,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
              exists (select from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                       where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public
         from pg_proc p where p.pronamespace = 'api'::regnamespace order by 1`,
    )
    expect(r.rows.filter((x) => x.public)).toEqual([])
    expect(r.rows.filter((x) => x.anon).map((x) => x.fn)).toEqual(['public_info'])
    expect(r.rows.filter((x) => !x.authenticated)).toEqual([])
  })

  test('every app table has RLS on (Postgres rule: tables in public would be exposed)', async () => {
    const r = await b.admin(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('app', 'private', 'public') and c.relkind = 'r' and not c.relrowsecurity`,
    )
    expect(r.rows).toEqual([])
  })

  test('per-schema ALTER DEFAULT PRIVILEGES ... REVOKE does nothing (same on both engines)', async () => {
    const schema = `scratch_${randomUUID().slice(0, 8)}`
    const r = await b.adminTx(async (q) => {
      await q(`create schema ${schema}`)
      // Run as a role that never had the global revoke, like a fresh project.
      await q(`create role ${schema}_owner nologin`)
      await q(`grant create, usage on schema ${schema} to ${schema}_owner`)
      await q(`set local role ${schema}_owner`)
      await q(`alter default privileges in schema ${schema} revoke execute on functions from public`)
      await q(`create function ${schema}.f() returns int language sql as 'select 1'`)
      const out = await q(`select has_function_privilege('anon', '${schema}.f()', 'execute') as anon_can_execute`)
      await q(`reset role`)
      await q(`drop function ${schema}.f()`)
      await q(`drop schema ${schema}`)
      await q(`drop role ${schema}_owner`)
      return out
    })
    expect(r.rows[0].anon_can_execute).toBe(true)
  })
})

describe('plpgsql features the commands rely on', () => {
  test('select ... for update, exception blocks (subtransactions) and get diagnostics', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH') // receive_unit uses an exception block
    const out = await b.rpc<{ number: number }>('sell_unit', sellParams(s, 'RUH', unit), s.owner)
    expect(out.number).toBe(1)
    const next = await b.admin(`select next_number::int as n from app.invoice_series where branch_id = $1`, [s.branch.RUH])
    expect(next.rows[0].n).toBe(2)
  })

  test('deferred constraint trigger fires at COMMIT, and the error comes from COMMIT', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH', 5000)
    let statementsDone = false
    const e = await rawError(() =>
      b.adminTx(async (q) => {
        const inv = await q(
          `insert into app.invoices (shop_id, branch_id, number, code, total_halalas, issued_at, issued_by)
           values ($1, $2, 999, 'X', 5000, now(), $3) returning id`,
          [s.shopId, s.branch.RUH, s.owner.userId],
        )
        await q(`insert into app.invoice_lines (invoice_id, shop_id, line_no, unit_id, price_halalas) values ($1, $2, 1, $3, 5000)`, [inv.rows[0].id, s.shopId, unit])
        await q(`insert into app.payments (invoice_id, shop_id, method, amount_halalas) values ($1, $2, 'cash', 4000)`, [inv.rows[0].id, s.shopId])
        statementsDone = true // every statement succeeded; only COMMIT can fail now
      }),
    )
    expect(statementsDone).toBe(true)
    expect(e).toMatchObject({ code: 'P0001', message: 'invoice.unbalanced' })
    expect(JSON.parse(String(e.detail))).toMatchObject({ total: 5000, paid: 4000 })
    const left = await b.admin(`select count(*)::int as n from app.invoices where shop_id = $1`, [s.shopId])
    expect(left.rows[0].n).toBe(0)
    record.deferred_trigger_error = pick(e, ERROR_FIELDS)
  })

  test('an error raised at COMMIT reaches the rpc() caller, and nothing is kept', async () => {
    // A throwaway API function whose insert fails a deferred check at COMMIT:
    // with the one-round-trip adapter, COMMIT happens at Sync, after the
    // function has already returned its row.
    await b.admin(`create table private.probe_commit (x int)`)
    await b.admin(`create function private.probe_commit_check() returns trigger language plpgsql set search_path = '' as $$
      begin raise exception using errcode = 'P0001', message = 'probe.commit_failed', detail = '{"at": "commit"}'; end $$`)
    await b.admin(`create constraint trigger probe_commit_check after insert on private.probe_commit
      deferrable initially deferred for each row execute function private.probe_commit_check()`)
    await b.admin(`create function api.probe_commit(p jsonb) returns jsonb language plpgsql volatile security definer
      set search_path = '' as $$ begin insert into private.probe_commit values (1); return '{"inserted": true}'; end $$`)
    await b.admin(`grant execute on function api.probe_commit(jsonb) to authenticated`)
    try {
      const rpc = await b.makeRpc()
      const u = await b.newUser()
      const e = await rpcError(() => rpc('probe_commit', {}, u))
      expect(e).toMatchObject({ key: 'probe.commit_failed', code: 'P0001', detail: { at: 'commit' }, retryable: false })
      const left = await b.admin(`select count(*)::int as n from private.probe_commit`)
      expect(left.rows[0].n).toBe(0)
    } finally {
      await b.admin(`drop function api.probe_commit(jsonb)`)
      await b.admin(`drop table private.probe_commit`)
      await b.admin(`drop function private.probe_commit_check()`)
    }
  })

  test('issued documents are immutable: update, delete and truncate all refused', async () => {
    const s = await newShop(b)
    const unit = await receive(b, s, 'RUH')
    await b.rpc('sell_unit', sellParams(s, 'RUH', unit), s.owner)
    for (const sql of [
      `update app.invoices set total_halalas = 0 where shop_id = '${s.shopId}'`,
      `delete from app.payments where shop_id = '${s.shopId}'`,
      `truncate app.invoices cascade`,
    ]) {
      const e = await rawError(() => b.admin(sql))
      expect(e).toMatchObject({ code: 'P0001', message: 'document.immutable' })
    }
  })

  test('reads run read-only; private.clock_now() takes the fake time', async () => {
    const s = await newShop(b)
    const ro = await rawError(() =>
      b.runner.transaction(async (q) => {
        await q(`select set_config('role', 'authenticated', true), set_config('transaction_read_only', 'on', true)`)
        await q(`create temp table should_fail (x int)`)
      }),
    )
    expect(ro.code).toBe('25006') // read_only_sql_transaction
    const info = await b.rpc<{ now: string }>('public_info', {}, s.owner, { now: '2027-02-01T09:00:00+03:00' })
    expect(new Date(info.now).toISOString()).toBe('2027-02-01T06:00:00.000Z')
  })

  test('error shape: what a P0001 error looks like in JS', async () => {
    const s = await newShop(b)
    const e = await rpcError(() => b.rpc('sell_unit', { ...sellParams(s, 'RUH', randomUUID()) }, s.owner))
    expect(e.key).toBe('unit.not_found')
    record.p0001_raw = pick(e.cause as Record<string, unknown>, ERROR_FIELDS)
    record.p0001_normalised = { key: e.key, code: e.code, detail: e.detail, retryable: e.retryable }
  })
})

// Behaviour that changed after Postgres 17. Recorded per engine so the doc
// can show where PGlite (18/19) and the production server (17) disagree.
const WORDS = `(values ('b'), ('B'), ('a'), ('A'), ('é'), ('e'), ('f'), ('ب'), ('أ'), ('ا'))`

describe('parity probes', () => {
  test('record engine-dependent behaviour', async () => {
    // Statements run in one rolled-back admin transaction; the last one's
    // first row (or the error) is the result.
    const probe = async (...statements: string[]) => {
      try {
        const r = await b.adminTx(async (q) => {
          let last: { rows: Record<string, unknown>[] } = { rows: [] }
          for (const s of statements) last = await q(s)
          throw Object.assign(new Error('rollback'), { probeResult: last.rows[0] ?? null })
        })
        return r
      } catch (e) {
        const x = e as { code?: string; message?: string; probeResult?: unknown }
        if (x.message === 'rollback') return { ok: true, value: x.probeResult }
        return { ok: false, code: x.code, message: x.message }
      }
    }
    const probes: Record<string, unknown> = {
      server_version_num: b.serverVersionNum,
      locale: await probe(`select datcollate, datctype, datlocprovider from pg_database where datname = current_database()`),
      timezone: await probe(`select current_setting('TimeZone') as tz`),
      jsonb_null_to_int: await probe(`select ('null'::jsonb)::int as v`),
      uuidv7: await probe(`select uuidv7() is not null as v`),
      // PG 18 made VIRTUAL the default; on 17 "STORED" is mandatory.
      virtual_generated_column: await probe(
        `create temp table g (a int, b int generated always as (a * 2))`,
        `select 1 as v`,
      ),
      returning_old_new: await probe(
        `create temp table r (a int)`,
        `insert into r values (1)`,
        `update r set a = 2 returning old.a as o, new.a as n`,
      ),
      gen_random_uuid: await probe(`select gen_random_uuid() is not null as v`),
      sha256: await probe(`select encode(sha256('x'::bytea), 'hex') as v`),
      // Text order: the database default vs ICU's root collation.
      order_default: await probe(`select string_agg(x, ' ' order by x) as v from ${WORDS} w(x)`),
      order_icu_root: await probe(`select string_agg(x, ' ' order by x collate "und-x-icu") as v from ${WORDS} w(x)`),
    }

    // AFTER (deferred) trigger role: queued inside a SECURITY DEFINER
    // function, fired at COMMIT after the role went back to `authenticated`.
    // Postgres 17 runs it as the role active at COMMIT; 18+ as the role that
    // queued it. A trigger reading a table `authenticated` cannot read fails
    // on 17 only. (Fix: make such trigger functions SECURITY DEFINER.)
    const sch = `probe_${randomUUID().slice(0, 8)}`
    await b.admin(`create schema ${sch}`)
    await b.admin(`create table ${sch}.secret (x int)`)
    await b.admin(`insert into ${sch}.secret values (1)`)
    await b.admin(`create table ${sch}.t (x int)`)
    await b.admin(`create function ${sch}.check() returns trigger language plpgsql set search_path = '' as $$ begin perform count(*) from ${sch}.secret; return null; end $$`)
    await b.admin(`create constraint trigger t_check after insert on ${sch}.t deferrable initially deferred for each row execute function ${sch}.check()`)
    await b.admin(`create function ${sch}.cmd() returns int language sql security definer set search_path = '' as $$ insert into ${sch}.t values (1); select 1 $$`)
    await b.admin(`grant usage on schema ${sch} to authenticated`)
    await b.admin(`grant execute on function ${sch}.cmd() to authenticated`)
    const u = await b.newUser()
    let deferredRole: unknown
    try {
      await b.asRole(u, (q) => q(`select ${sch}.cmd()`))
      deferredRole = { ok: true, ran_as: 'role that queued it (definer)' }
    } catch (e) {
      const x = e as { code?: string; message?: string }
      deferredRole = { ok: false, code: x.code, message: x.message, ran_as: 'role active at COMMIT (authenticated)' }
    }
    probes.deferred_trigger_role = deferredRole
    await b.admin(`drop schema ${sch} cascade`)
    record.parity = probes

    if (b.serverVersionNum < 180000) {
      expect((probes.deferred_trigger_role as { ok: boolean }).ok).toBe(false)
      expect((probes.jsonb_null_to_int as { ok: boolean }).ok).toBe(false)
      expect((probes.uuidv7 as { ok: boolean }).ok).toBe(false)
    } else {
      expect((probes.deferred_trigger_role as { ok: boolean }).ok).toBe(true)
    }
  })
})
