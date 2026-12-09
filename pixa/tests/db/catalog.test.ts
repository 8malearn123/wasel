// The schema checks (plan 3.6): what the migrations promise about every
// table and function, read from the system catalogs, and the match between
// the database and docs/contracts.md (the index in section 6, the error
// catalog in 2.4).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasApprovalFrame, probeBody, stripComments, takesApproval } from './approval-frame.ts';
import { setupTestDb } from './harness.ts';
import { CONTRACTS, migrationFiles, readSql } from './paths.ts';

const db = setupTestDb();
const contracts = readFileSync(CONTRACTS, 'utf8');

/** The part of contracts.md from `heading` to the next heading of the same level. */
function section(heading: string): string {
  const start = contracts.indexOf(`\n${heading}`);
  if (start < 0) throw new Error(`no section ${heading} in contracts.md`);
  const level = /^#+/.exec(heading)?.[0] ?? '##';
  const next = contracts.slice(start + heading.length + 1).search(new RegExp(`\\n${level} `));
  return next < 0 ? contracts.slice(start) : contracts.slice(start, start + heading.length + 1 + next);
}

// ---------------------------------------------------------------------------
// Section 6: one row per api endpoint.
// ---------------------------------------------------------------------------
interface IndexRow {
  name: string;
  kind: string;
  tags: string[];
  module: string;
}

function indexRows(): IndexRow[] {
  const rows: IndexRow[] = [];
  for (const line of section('## 6. الفهرس').split('\n')) {
    const m = /^\| `([a-z0-9_]+)` \| ([^|]+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/.exec(line);
    if (!m) continue;
    const tags = (m[2] ?? '').split('،').map((t) => t.trim());
    rows.push({ name: m[1] ?? '', kind: tags[0] ?? '', tags: tags.slice(1), module: (m[3] ?? '').trim() });
  }
  return rows;
}

/**
 * Modules whose endpoints exist so far; each row of these must have its
 * function. The demo's tools are not in the migrations (db/pglite/demo.sql;
 * demo.test.ts checks them).
 */
const BUILT_MODULES = ['M0', 'M1', 'M2'];
/** Endpoints of later modules that M0 already needs. */
const BUILT_EARLY = ['billing_apply'];

interface ApiFunction {
  name: string;
  args: string;
  result: string;
  definer: boolean;
  volatility: 'i' | 's' | 'v';
  anon: boolean;
  authenticated: boolean;
  service_role: boolean;
}

async function apiFunctions(): Promise<ApiFunction[]> {
  return db().sql<ApiFunction & Record<string, unknown>>(`
    select p.proname as name,
           pg_get_function_identity_arguments(p.oid) as args,
           (case when p.proretset then 'setof ' else '' end) || format_type(p.prorettype, null) as result,
           p.prosecdef as definer,
           p.provolatile as volatility,
           has_function_privilege('anon', p.oid, 'execute') as anon,
           has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
           has_function_privilege('service_role', p.oid, 'execute') as service_role
      from pg_proc p
     where p.pronamespace = 'api'::regnamespace
     order by p.proname`);
}

describe('the api index (contracts section 6)', () => {
  const rows = indexRows();

  it('has the counts its header states, one row per endpoint', () => {
    const header = /\*\*العدد:\*\* (\d+) نقطة: (\d+) أمرًا، و(\d+) استعلامًا، و(\d+) قراءات مدققة، و(\d+) نقاط عامة \((\d+) أوامر و(\d+) استعلامات\)، و(\d+) خدمات، و(\d+) أدوات ديمو/.exec(
      section('## 6. الفهرس'),
    );
    expect(header, 'the count line of section 6').not.toBeNull();
    const [, total, commands, queries, audited, publics, publicCommands, publicQueries, services, demo] = (header ?? []).map(Number);
    const count = (kind: string, second?: string) =>
      rows.filter((r) => r.kind === kind && (second === undefined || r.tags[0] === second)).length;
    expect(new Set(rows.map((r) => r.name)).size).toBe(rows.length);
    expect({
      total: rows.length,
      commands: count('أمر'),
      queries: count('استعلام'),
      audited: count('قراءة مدققة'),
      publics: count('عام'),
      publicCommands: count('عام', 'أمر'),
      publicQueries: count('عام', 'استعلام'),
      services: count('خدمة'),
      demo: count('ديمو'),
    }).toEqual({ total, commands, queries, audited, publics, publicCommands, publicQueries, services, demo });
  });

  it('every api function has a row, and every row of the built modules has its function', async () => {
    const fns = (await apiFunctions()).map((f) => f.name);
    const names = new Set(rows.map((r) => r.name));
    expect(fns.filter((f) => !names.has(f)), 'api functions missing from section 6').toEqual([]);
    const due = rows.filter((r) => BUILT_MODULES.includes(r.module) || BUILT_EARLY.includes(r.name)).map((r) => r.name);
    expect(due.length).toBeGreaterThan(0);
    expect(due.filter((n) => !fns.includes(n)), 'rows of built modules without a function').toEqual([]);
  });

  it('every endpoint is (p jsonb) returns jsonb, with no overloads', async () => {
    const fns = await apiFunctions();
    expect(new Set(fns.map((f) => f.name)).size).toBe(fns.length);
    expect(fns.filter((f) => f.args !== 'p jsonb' || f.result !== 'jsonb').map((f) => `${f.name}(${f.args}) ${f.result}`)).toEqual([]);
  });

  it('each kind has its security, volatility and grants', async () => {
    const byName = new Map(rows.map((r) => [r.name, r]));
    const wrong: string[] = [];
    for (const f of await apiFunctions()) {
      const row = byName.get(f.name);
      if (!row) continue;
      const kind = row.kind === 'عام' ? `عام ${row.tags[0]}` : row.kind;
      const expected = {
        'أمر': { definer: true, volatile: true, anon: false, authenticated: true, service_role: false },
        'استعلام': { definer: false, volatile: false, anon: false, authenticated: true, service_role: false },
        'قراءة مدققة': { definer: true, volatile: true, anon: false, authenticated: true, service_role: false },
        'عام أمر': { definer: true, volatile: true, anon: true, authenticated: true, service_role: false },
        'عام استعلام': { definer: true, volatile: false, anon: true, authenticated: true, service_role: false },
        'خدمة': { definer: true, volatile: true, anon: false, authenticated: false, service_role: true },
        'ديمو': { definer: true, volatile: true, anon: false, authenticated: true, service_role: false },
      }[kind];
      const actual = {
        definer: f.definer,
        volatile: f.volatility === 'v',
        anon: f.anon,
        authenticated: f.authenticated,
        service_role: f.service_role,
      };
      if (!expected) wrong.push(`${f.name}: unknown kind ${kind}`);
      else if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        wrong.push(`${f.name} (${kind}): ${JSON.stringify(actual)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the commands tagged «قراءة» are exactly the read-only allow-list (1.9)', async () => {
    const tagged = rows.filter((r) => r.tags.includes('قراءة')).map((r) => r.name).sort();
    const [row] = await db().sql<{ allowed: string[] }>('select private.read_only_allowed() as allowed');
    expect([...(row?.allowed ?? [])].sort()).toEqual(tagged);
  });

  it('the commands tagged «تصفية» are exactly the wind-down list (1.9)', async () => {
    const tagged = rows.filter((r) => r.tags.includes('تصفية')).map((r) => r.name).sort();
    const [row] = await db().sql<{ commands: string[] }>('select private.wind_down_commands() as commands');
    expect([...(row?.commands ?? [])].sort()).toEqual(tagged);
    expect(tagged).toHaveLength(5);
  });
});

// ---------------------------------------------------------------------------
// Section 2.4: the error catalog.
// ---------------------------------------------------------------------------
describe('the error catalog (contracts 2.4)', () => {
  interface CatalogRow {
    key: string;
    message_ar: string;
    hint_ar: string | null;
    source: string;
  }

  function contractErrors(): CatalogRow[] {
    const out: CatalogRow[] = [];
    for (const line of section('### 2.4 كتالوج الأخطاء').split('\n')) {
      const m = /^\| `([a-z0-9_]+)` \| ([^|]+) \| ([^|]+) \|$/.exec(line);
      if (!m) continue;
      let message = (m[2] ?? '').trim();
      let source = 'db';
      if (message.endsWith('(الواجهة)')) {
        source = 'port';
        message = message.slice(0, -'(الواجهة)'.length).trim();
      } else if (message.endsWith('(خدمة)')) {
        source = 'service';
        message = message.slice(0, -'(خدمة)'.length).trim();
      }
      const hint = (m[3] ?? '').trim();
      out.push({ key: m[1] ?? '', message_ar: message, hint_ar: hint === '—' ? null : hint, source });
    }
    return out;
  }

  it('has every key of 2.4 with its Arabic message, hint and source', async () => {
    const rows = await db().sql<CatalogRow & Record<string, unknown>>(
      'select key, message_ar, hint_ar, source from private.error_catalog order by key',
    );
    const expected = contractErrors().sort((a, b) => (a.key < b.key ? -1 : 1));
    expect(new Set(expected.map((e) => e.key)).size).toBe(expected.length);
    expect(rows).toEqual(expected);
  });

  it('has an English message for every key', async () => {
    const rows = await db().sql<{ key: string }>(
      `select key from private.error_catalog where coalesce(btrim(message_en), '') = ''`,
    );
    expect(rows).toEqual([]);
  });

  it('every key raised in the migrations is in the catalog, from the database or a service', async () => {
    const raised = new Map<string, string>();
    const patterns = [
      /private\.raise\(\s*'([a-z0-9_]+)'/g,
      /private\.committed_error\(\s*'([a-z0-9_]+)'/g,
      /\bmessage\s*=\s*'([a-z][a-z0-9_]*)'/g,
    ];
    for (const file of migrationFiles()) {
      const sql = stripComments(readSql(file));
      for (const pattern of patterns) {
        for (const m of sql.matchAll(pattern)) raised.set(m[1] ?? '', basename(file));
      }
      if (/private\.invalid\(/.test(sql)) raised.set('validation_failed', basename(file));
    }
    expect(raised.size).toBeGreaterThan(20);
    const rows = await db().sql<{ key: string; source: string }>('select key, source from private.error_catalog');
    const sources = new Map(rows.map((r) => [r.key, r.source]));
    const missing = [...raised].filter(([key]) => !['db', 'service'].includes(sources.get(key) ?? ''));
    expect(missing.map(([key, file]) => `${key} (${file})`)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Tables and functions.
// ---------------------------------------------------------------------------
describe('tables', () => {
  it('row level security is on for every table in app and private', async () => {
    const rows = await db().sql<{ t: string }>(`
      select c.oid::regclass::text as t from pg_class c
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace)
         and c.relkind in ('r', 'p') and not c.relrowsecurity`);
    expect(rows).toEqual([]);
  });

  it('every table has a primary key', async () => {
    const rows = await db().sql<{ t: string }>(`
      select c.oid::regclass::text as t from pg_class c
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace)
         and c.relkind in ('r', 'p')
         and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p')`);
    expect(rows).toEqual([]);
  });

  it('the API roles cannot write any table, and anon cannot read one', async () => {
    const rows = await db().sql<{ t: string; role: string; priv: string }>(`
      select c.oid::regclass::text as t, r.role, x.priv
        from pg_class c
        cross join (values ('anon'), ('authenticated'), ('service_role')) as r(role)
        cross join (values ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger'), ('select')) as x(priv)
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace)
         and c.relkind in ('r', 'p', 'v', 'm')
         and (x.priv <> 'select' or r.role <> 'authenticated')
         and has_table_privilege(r.role, c.oid, x.priv)`);
    expect(rows).toEqual([]);
  });

  it('authenticated reads no private table', async () => {
    const rows = await db().sql<{ t: string }>(`
      select c.oid::regclass::text as t from pg_class c
       where c.relnamespace = 'private'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
         and has_any_column_privilege('authenticated', c.oid, 'select')`);
    expect(rows).toEqual([]);
  });

  it('PIN hashes, card references and staff phones are hidden from members', async () => {
    const rows = await db().sql<{ col: string; readable: boolean }>(`
      select t || '.' || col as col, has_column_privilege('authenticated', t::regclass, col, 'select') as readable
        from (values ('app.memberships', 'pin_hash'), ('app.memberships', 'pin_salt'),
                     ('app.memberships', 'pin_failed_attempts'), ('app.memberships', 'phone'),
                     ('app.shop_subscription', 'card_token_ref')) as v(t, col)`);
    expect(rows.filter((r) => r.readable)).toEqual([]);
  });

  it('generated columns are STORED (D20)', async () => {
    const rows = await db().sql<{ col: string }>(`
      select a.attrelid::regclass::text || '.' || a.attname as col
        from pg_attribute a join pg_class c on c.oid = a.attrelid
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace)
         and a.attgenerated not in ('', 's')`);
    expect(rows).toEqual([]);
  });

  it('a trigger that runs after the row or at commit is SECURITY DEFINER (D20)', async () => {
    const rows = await db().sql<{ trigger: string }>(`
      select t.tgrelid::regclass::text || '.' || t.tgname as trigger
        from pg_trigger t join pg_proc p on p.oid = t.tgfoid
       where not t.tgisinternal
         and (t.tgtype & 2 = 0 or t.tgdeferrable)
         and not p.prosecdef`);
    expect(rows).toEqual([]);
  });
});

/** Every function of ours, with its source and settings. */
const OUR_FUNCTIONS = `
  select p.oid::regprocedure::text as fn, p.prosrc as src, p.proconfig as config, l.lanname as lang,
         p.prosecdef as definer
    from pg_proc p join pg_language l on l.oid = p.prolang
   where p.pronamespace in ('app'::regnamespace, 'private'::regnamespace, 'api'::regnamespace)`;

/**
 * The private functions members may execute: the helpers that SECURITY
 * INVOKER queries and row level security call. A new one is a decision.
 */
const PRIVATE_FOR_MEMBERS = [
  'auth_uid', 'base_ok', 'begin_query', 'branch_summaries', 'check_fields', 'clock_now', 'clock_state', 'ctx_branch',
  'ctx_command', 'ctx_member', 'ctx_shop', 'effective_status', 'entitled', 'ever_entitled', 'get_bool',
  'get_enum', 'get_int', 'get_text', 'get_ts', 'get_uuid', 'has_perm_in', 'invalid', 'jwt_claims', 'member_phone',
  'my_member_ids', 'my_shop_ids', 'ok', 'percent_of', 'price_lines', 'quota', 'raise', 'read_only_allowed',
  'require_any_perm', 'require_feature_ever', 'require_object', 'role_json', 'round_half_up', 'row_entitled',
  'setting_uuid', 'shop_mode', 'shop_profile', 'shops_with_perm', 'uid',
  // Row level security of the documents (2.3).
  'my_branch_ids',
  // M1's queries.
  'category_tree', 'day_start', 'document_no', 'get_date', 'get_enums', 'get_uuids', 'imei_valid', 'like_contains',
  'paged', 'read_page', 'shelf_price', 'stocktake_revealed', 'stocktake_scan_states', 'unit_json', 'variant_label',
  // M2's queries: the till prices as the sale will (price_cart), the shift's
  // totals and whether it awaits review, the documents.
  'approvals_needed', 'cart_parse', 'cart_price', 'cart_resolve', 'document_summary', 'document_visible', 'pos_limits',
  'query_branch', 'read_line_discount', 'settings_defaults', 'shift_needs_review', 'shift_totals', 'shop_setting',
  // The till's tenders: what each pays, what remains, the change (price_cart),
  // each read as complete_sale reads it.
  'plan_payments', 'read_tender',
];

describe('functions', () => {
  it("every function pins search_path = '' and is SQL or PL/pgSQL", async () => {
    const rows = await db().sql<{ fn: string; config: string[] | null; lang: string }>(OUR_FUNCTIONS);
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter((r) => !(r.config ?? []).includes('search_path=""')).map((r) => r.fn)).toEqual([]);
    expect(rows.filter((r) => !['sql', 'plpgsql'].includes(r.lang)).map((r) => r.fn)).toEqual([]);
  });

  it('only private.clock_now reads the time (1.8)', async () => {
    // Also the special input strings: 'now'::timestamptz, timestamptz 'now', cast('now' as ...).
    const special = `'(now|today|tomorrow|yesterday)'`;
    const forbidden = new RegExp(
      [
        String.raw`\b(now|clock_timestamp|statement_timestamp|transaction_timestamp|timeofday)\s*\(`,
        String.raw`\b(current_timestamp|localtimestamp|current_date|current_time|localtime)\b`,
        String.raw`${special}\s*::`,
        String.raw`\b(timestamptz|timestamp|date|time)\s+${special}`,
        String.raw`\bcast\s*\(\s*${special}`,
      ].join('|'),
      'i',
    );
    const rows = await db().sql<{ fn: string; src: string }>(OUR_FUNCTIONS);
    const offenders = rows
      .filter((r) => r.fn !== 'private.clock_now()')
      .filter((r) => forbidden.test(stripComments(r.src)))
      .map((r) => r.fn);
    expect(offenders).toEqual([]);

    const defaults = await db().sql<{ col: string; expr: string }>(`
      select d.adrelid::regclass::text || '.' || a.attname as col, pg_get_expr(d.adbin, d.adrelid) as expr
        from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
        join pg_class c on c.oid = d.adrelid
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace)`);
    expect(defaults.filter((d) => forbidden.test(d.expr))).toEqual([]);

    const policies = await db().sql<{ policy: string; expr: string }>(`
      select p.polrelid::regclass::text || '.' || p.polname as policy,
             coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
        from pg_policy p`);
    expect(policies.filter((p) => forbidden.test(p.expr))).toEqual([]);
  });

  it('nothing uses uuidv7() (Postgres 18+, D20)', async () => {
    const rows = await db().sql<{ fn: string; src: string }>(OUR_FUNCTIONS);
    expect(rows.filter((r) => /uuidv7/i.test(r.src)).map((r) => r.fn)).toEqual([]);
    const defaults = await db().sql<{ expr: string }>(`
      select pg_get_expr(d.adbin, d.adrelid) as expr from pg_attrdef d
        join pg_class c on c.oid = d.adrelid
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace)`);
    expect(defaults.filter((d) => /uuidv7/i.test(d.expr))).toEqual([]);
  });

  it('members may execute only the listed private helpers, and anon none of ours', async () => {
    const forMembers = await db().sql<{ name: string }>(`
      select p.proname as name from pg_proc p
       where p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
       order by 1`);
    expect(forMembers.map((r) => r.name)).toEqual([...PRIVATE_FOR_MEMBERS].sort());

    const forAnon = await db().sql<{ fn: string }>(`
      select p.oid::regprocedure::text as fn from pg_proc p
       where p.pronamespace in ('app'::regnamespace, 'private'::regnamespace, 'api'::regnamespace)
         and has_function_privilege('anon', p.oid, 'execute')`);
    expect(forAnon).toEqual([]);

    const forService = await db().sql<{ fn: string }>(`
      select p.oid::regprocedure::text as fn from pg_proc p
       where p.pronamespace in ('app'::regnamespace, 'private'::regnamespace)
         and has_function_privilege('service_role', p.oid, 'execute')`);
    expect(forService).toEqual([]);
  });

  it('the migrations create nothing in public', async () => {
    const rows = await db().sql<{ object: string }>(`
      select c.oid::regclass::text as object from pg_class c
       where c.relnamespace = 'public'::regnamespace and pg_get_userbyid(c.relowner) = current_user
      union all
      select p.oid::regprocedure::text from pg_proc p
       where p.pronamespace = 'public'::regnamespace and pg_get_userbyid(p.proowner) = current_user
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`);
    expect(rows).toEqual([]);
  });
});

describe('approvals and the demo', () => {
  it('every command that checks an approval has the approval frame (1.6, D26)', async () => {
    const fns = await db().sql<{ fn: string; src: string }>(`
      select p.proname as fn, p.prosrc as src from pg_proc p where p.pronamespace = 'api'::regnamespace`);
    expect(fns.filter((f) => takesApproval(f.src) && !hasApprovalFrame(f.src)).map((f) => f.fn)).toEqual([]);

    // The check itself, on the probes the approval tests use.
    const framed = probeBody('probe');
    expect(takesApproval(framed)).toBe(true);
    expect(hasApprovalFrame(framed)).toBe(true);
    expect(hasApprovalFrame(probeBody('probe', 'unframed'))).toBe(false);
    expect(hasApprovalFrame(probeBody('probe', 'slow_handler'))).toBe(false);
    expect(hasApprovalFrame(framed.replace("sqlstate 'PXA01'", 'others'))).toBe(false);
    expect(
      hasApprovalFrame(framed.replace('perform private.require_writable();', 'begin null; exception when others then null; end;')),
    ).toBe(false);
    expect(takesApproval(`begin perform private.require_perm('pos.discount', v_amount); end`)).toBe(false);
    expect(takesApproval(`begin perform private.require_perm('pos.discount', greatest(1, 2), p -> 'approval'); end`)).toBe(true);
  });

  it('production has no demo: no demo tools, state, triggers or personas (db/pglite/demo.sql)', async () => {
    // private.set_clock is the tests' own (tests/db/setup/helpers.sql).
    const objects = await db().sql<{ object: string }>(`
      select p.oid::regprocedure::text as object from pg_proc p
       where p.pronamespace in ('app'::regnamespace, 'private'::regnamespace, 'api'::regnamespace)
         and (p.proname ~ 'demo|persona' or (p.proname = 'set_clock' and p.pronamespace <> 'private'::regnamespace))
      union all
      select c.oid::regclass::text from pg_class c
       where c.relnamespace in ('app'::regnamespace, 'private'::regnamespace) and c.relname ~ 'demo'
      union all
      select t.tgrelid::regclass::text || '.' || t.tgname from pg_trigger t where t.tgname ~ 'demo'
      union all
      select 'private.clock.' || a.attname from pg_attribute a
       where a.attrelid = 'private.clock'::regclass and a.attnum > 0 and not a.attisdropped
         and a.attname not in ('id', 'offset_by', 'frozen_at')`);
    expect(objects).toEqual([]);
    const demoRows = indexRows().filter((r) => r.kind === 'ديمو');
    expect(demoRows.length).toBeGreaterThan(0);
    const fns = new Set((await apiFunctions()).map((f) => f.name));
    expect(demoRows.filter((r) => fns.has(r.name)).map((r) => r.name)).toEqual([]);
  });

  it('no migration knows the demo personas', () => {
    const personas = /de000000-0000-4000-8000-/i;
    expect(migrationFiles().filter((file) => personas.test(readSql(file))).map((file) => basename(file))).toEqual([]);
  });
});
