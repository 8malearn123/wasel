// @ts-check
/**
 * Forbidden SQL in the migrations (plan 2.3, D20). The same migrations run on
 * PGlite (Postgres 19 in wasm) and on Supabase's Postgres 17, as Supabase's
 * `postgres` role, which is not a superuser. This fails on SQL that only one
 * of them runs, that needs a superuser, or that breaks a rule of the schema:
 *
 * - Postgres 18+ only: uuidv7(), virtual generated columns, RETURNING old/new,
 *   WITHOUT OVERLAPS, NOT ENFORCED, casefold().
 * - Extensions: PIXA uses none (sha256() and gen_random_uuid() are core).
 *   PGlite bundles few, and Supabase installs them in another schema.
 * - Superuser or platform statements: ALTER SYSTEM, roles, databases, COPY
 *   with a file or a program, event triggers, languages, foreign servers,
 *   session_replication_role, OWNER TO. Also inside DO blocks and functions.
 * - Transaction control: each migration runs as one transaction.
 * - Time: only private.clock_now() reads it (contracts 1.8).
 * - Objects only in the schemas app, private and api; nothing in public.
 *
 *   node scripts/check-sql.mjs [files or directories…]   default: supabase/migrations
 *
 * The PGlite bootstrap (db/pglite/) is not checked: it makes the roles and
 * the auth schema Supabase already has, and never runs there.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PIXA_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRATIONS_DIR = path.join(PIXA_ROOT, 'supabase/migrations');

/** @typedef {{ file: string, line: number, rule: string, message: string }} Problem */

/**
 * Where a rule looks (see views()):
 * - 'code': statements and function bodies, without comments or strings;
 * - 'top': top-level statements only, outside function bodies;
 * - 'text': like 'code' but with the strings, for patterns that are strings.
 * @typedef {'code' | 'top' | 'text'} Scope
 * @typedef {{ id: string, pattern: RegExp, why: string, scope?: Scope }} Rule
 */

/** @type {Rule[]} */
export const RULES = [
  // Postgres 18 and later (PGlite runs 19, Supabase 17).
  { id: 'uuidv7', pattern: /\buuidv7\s*\(/gi, why: 'Postgres 18+; use gen_random_uuid() (D20)' },
  {
    id: 'virtual-generated-column',
    pattern: /\bgenerated\s+always\s+as\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*virtual\b/gi,
    why: 'virtual generated columns are Postgres 18+; add STORED (D20)',
  },
  {
    id: 'returning-old-new',
    pattern: /\breturning\s+(?:with\s*\(|old\b|new\b)|\breturning\b[^;]*?\b(?:old|new)\.\w/gi,
    why: 'RETURNING old/new is Postgres 18+; read the row first (D20)',
  },
  { id: 'without-overlaps', pattern: /\bwithout\s+overlaps\b/gi, why: 'temporal keys are Postgres 18+' },
  { id: 'not-enforced', pattern: /\bnot\s+enforced\b/gi, why: 'NOT ENFORCED constraints are Postgres 18+' },
  { id: 'casefold', pattern: /\bcasefold\s*\(/gi, why: 'casefold() is Postgres 18+; use lower()' },

  // Extensions and their functions.
  { id: 'extension', pattern: /\b(?:create|alter|drop)\s+extension\b/gi, why: 'PIXA uses no extension (D20)' },
  {
    id: 'extension-function',
    pattern: /\b(?:uuid_generate_v[14]|crypt|gen_salt|digest|hmac|pgp_sym_encrypt|pgp_sym_decrypt|gen_random_bytes)\s*\(/gi,
    why: 'an extension function; use the core sha256() and gen_random_uuid()',
  },

  // Superuser and platform statements.
  { id: 'alter-system', pattern: /\balter\s+system\b/gi, why: 'needs a superuser' },
  {
    id: 'role',
    pattern: /\b(?:create|alter|drop)\s+(?:role|user|group)\b/gi,
    why: 'roles belong to the platform (Supabase has them; db/pglite/ makes them for PGlite)',
  },
  { id: 'database', pattern: /\b(?:create|alter|drop)\s+database\b/gi, why: 'the database belongs to the platform' },
  {
    id: 'copy-file',
    pattern: /\bcopy\b[^;]*\b(?:from|to)\s+(?:program\b|'\/)/gi,
    why: 'COPY with a file or a program needs a superuser',
    scope: 'text',
  },
  { id: 'event-trigger', pattern: /\bcreate\s+event\s+trigger\b/gi, why: 'needs a superuser' },
  {
    id: 'language',
    pattern: /\bcreate\s+(?:or\s+replace\s+)?(?:trusted\s+)?(?:procedural\s+)?language\b/gi,
    why: 'needs a superuser',
  },
  {
    id: 'foreign-server',
    pattern: /\bcreate\s+(?:foreign\s+data\s+wrapper|server|user\s+mapping|subscription)\b/gi,
    why: 'needs a superuser or an extension',
  },
  { id: 'replication-role', pattern: /\bsession_replication_role\b/gi, why: 'needs a superuser, and skips triggers' },
  { id: 'owner-to', pattern: /\bowner\s+to\b/gi, why: 'objects stay with the role that runs the migrations' },
  { id: 'load', pattern: /\bload\s+'/gi, why: 'needs a superuser', scope: 'text' },
  {
    id: 'superuser-function',
    pattern: /\bpg_(?:read_file|read_binary_file|ls_dir|stat_file)\s*\(|\blo_(?:import|export)\s*\(/gi,
    why: 'needs a superuser',
  },

  // Each migration runs as one transaction.
  {
    id: 'transaction-control',
    pattern: /(?:^|;)\s*(?:begin|commit|rollback|abort|start\s+transaction|end)\s*(?:work|transaction)?\s*;/gi,
    why: 'a migration runs as one transaction; do not end it',
    scope: 'top',
  },
  { id: 'concurrently', pattern: /\bconcurrently\b/gi, why: 'cannot run inside the migration transaction' },
  { id: 'vacuum', pattern: /(?:^|;)\s*vacuum\b/gi, why: 'cannot run inside the migration transaction', scope: 'top' },
];

/** The time, read anywhere but in private.clock_now() (contracts 1.8). */
const TIME = {
  id: 'time',
  pattern: new RegExp(
    [
      String.raw`\b(?:now|clock_timestamp|statement_timestamp|transaction_timestamp|timeofday)\s*\(`,
      String.raw`\b(?:current_timestamp|localtimestamp|current_date|current_time|localtime)\b`,
      String.raw`'(?:now|today|tomorrow|yesterday)'\s*::`,
      String.raw`\b(?:timestamptz|timestamp|date|time)\s+'(?:now|today|tomorrow|yesterday)'`,
      String.raw`\bcast\s*\(\s*'(?:now|today|tomorrow|yesterday)'`,
    ].join('|'),
    'gi',
  ),
  why: 'read the time with private.clock_now() (contracts 1.8)',
};

/** Objects are made in app, private or api; never in public. */
const CREATE_OBJECT =
  /\bcreate\s+(?:or\s+replace\s+)?(?:unlogged\s+|temporary\s+|temp\s+)?(table|function|procedure|view|materialized\s+view|type|sequence|domain|aggregate|operator|schema)\s+(?:if\s+not\s+exists\s+)?("?[a-z_][\w$]*"?)(\s*\.\s*"?[a-z_][\w$]*"?)?/gi;
const SCHEMAS = new Set(['app', 'private', 'api']);

/**
 * Three views of the SQL, each as long as the source and with the same line
 * breaks, so an offset in a view is an offset in the source:
 * - `text`: comments blanked;
 * - `code`: also the contents of strings blanked;
 * - `top`: also function bodies and DO blocks blanked.
 * @param {string} sql
 * @returns {Record<Scope, string>}
 */
export function views(sql) {
  let text = '';
  let code = '';
  let top = '';
  /** @param {string} s */
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  /** @type {string | null} a quote character while inside a string */
  let quote = null;
  /** @type {string | null} the dollar tag while inside a dollar-quoted body */
  let dollar = null;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i] ?? '';
    if (quote) {
      text += ch;
      const kept = ch === quote || ch === '\n' ? ch : ' ';
      code += kept;
      top += dollar ? blank(ch) : kept;
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (sql.startsWith('--', i) || sql.startsWith('/*', i)) {
      const line = sql.startsWith('--', i);
      const end = line ? sql.indexOf('\n', i) : sql.indexOf('*/', i + 2);
      const stop = end < 0 ? sql.length : line ? end : end + 2;
      const gap = blank(sql.slice(i, stop));
      text += gap;
      code += gap;
      top += gap;
      i = stop;
      continue;
    }
    if (dollar && sql.startsWith(dollar, i)) {
      text += dollar;
      code += dollar;
      top += dollar;
      i += dollar.length;
      dollar = null;
      continue;
    }
    if (!dollar) {
      const tag = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64));
      if (tag) {
        dollar = tag[0];
        text += dollar;
        code += dollar;
        top += dollar;
        i += dollar.length;
        continue;
      }
    }
    if (ch === "'" || ch === '"') quote = ch;
    text += ch;
    code += ch;
    top += dollar ? blank(ch) : ch;
    i++;
  }
  return { text, code, top };
}

/**
 * The span of private.clock_now()'s body: the one place that reads the time.
 * @param {string} sql
 * @returns {[number, number] | null}
 */
function clockNowBody(sql) {
  const head = /\bcreate\s+(?:or\s+replace\s+)?function\s+private\.clock_now\s*\(\s*\)/i.exec(sql);
  if (!head) return null;
  const open = /\$[A-Za-z_]*\$/.exec(sql.slice(head.index));
  if (!open) return null;
  const start = head.index + open.index;
  const end = sql.indexOf(open[0], start + open[0].length);
  return end < 0 ? null : [start, end + open[0].length];
}

/**
 * @param {string} sql
 * @param {number} offset
 */
function lineAt(sql, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) if (sql.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * The problems in the text of one migration.
 * @param {string} source
 * @param {string} file
 * @returns {Problem[]}
 */
export function checkSql(source, file) {
  const view = views(source);
  const lines = source.split('\n');
  /** @type {Problem[]} */
  const problems = [];
  /**
   * @param {number} at
   * @param {string} rule
   * @param {string} why
   */
  const report = (at, rule, why) => {
    const line = lineAt(source, at);
    problems.push({ file, line, rule, message: `${why}: ${(lines[line - 1] ?? '').trim()}` });
  };

  for (const rule of RULES) {
    for (const m of view[rule.scope ?? 'code'].matchAll(rule.pattern)) {
      // A pattern may start at the `;` or line break before the statement.
      const lead = /^[;\s]*/.exec(m[0])?.[0].length ?? 0;
      report(m.index + lead, rule.id, rule.why);
    }
  }

  const clock = clockNowBody(view.text);
  for (const m of view.text.matchAll(TIME.pattern)) {
    if (clock && m.index >= clock[0] && m.index < clock[1]) continue;
    report(m.index, TIME.id, TIME.why);
  }

  for (const m of view.top.matchAll(CREATE_OBJECT)) {
    const kind = (m[1] ?? '').toLowerCase().replace(/\s+/g, ' ');
    const first = (m[2] ?? '').replaceAll('"', '').toLowerCase();
    if (kind === 'schema') {
      if (!SCHEMAS.has(first)) report(m.index, 'schema', `only the schemas app, private and api, not ${first}`);
    } else if (!m[3]) {
      report(m.index, 'unqualified', `name the schema (app, private or api) of ${kind} ${first}`);
    } else if (!SCHEMAS.has(first)) {
      report(m.index, 'schema', `${kind} in schema ${first}: only app, private and api`);
    }
  }

  return problems.sort((a, b) => a.line - b.line);
}

/**
 * The .sql files at the given paths, directories in name order.
 * @param {string[]} paths
 */
export function sqlFiles(paths) {
  /** @type {string[]} */
  const files = [];
  for (const p of paths) {
    if (statSync(p).isDirectory()) {
      for (const f of readdirSync(p).filter((x) => x.endsWith('.sql')).sort()) files.push(path.join(p, f));
    } else {
      files.push(p);
    }
  }
  return files;
}

/**
 * @param {string[]} args
 * @returns {number} the exit code
 */
export function main(args) {
  const files = sqlFiles(args.length > 0 ? args : [MIGRATIONS_DIR]);
  const problems = files.flatMap((f) => checkSql(readFileSync(f, 'utf8'), path.relative(process.cwd(), f)));
  for (const p of problems) console.error(`${p.file}:${p.line}: [${p.rule}] ${p.message}`);
  if (problems.length > 0) {
    console.error(`check-sql: ${problems.length} problem(s) in ${files.length} file(s)`);
    return 1;
  }
  console.info(`check-sql: ${files.length} file(s), no forbidden SQL`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
