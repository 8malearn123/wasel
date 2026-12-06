// Node-side migration list, used by the tests, the benchmarks and the
// snapshot build. The browser never runs migrations: it boots from the
// snapshot (except in the "migrate" benchmark mode, which gets them from
// web/generated/migrations.json, written by scripts/build-snapshot.ts).
import { readFileSync, readdirSync } from 'node:fs'

export interface Migration {
  name: string
  sql: string
}

const SQL_DIR = new URL('../sql/', import.meta.url)

/** 000_platform.sql first: it exists only where Supabase is absent. */
export const MIGRATIONS: Migration[] = readdirSync(SQL_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((name) => ({ name, sql: readFileSync(new URL(name, SQL_DIR), 'utf8') }))

export const DOMAIN = MIGRATIONS.filter((m) => !m.name.startsWith('000_'))

export const DEMO_SEED = readFileSync(new URL('seed/demo.sql', SQL_DIR), 'utf8')

/** Settings baked into the demo snapshot (postgresql.auto.conf). See build-snapshot.ts. */
export const SNAPSHOT_TUNING = [
  `alter system set max_wal_size = '32MB'`,
  `alter system set min_wal_size = '4MB'`,
  `alter system set shared_buffers = '16MB'`,
]

/**
 * Benchmark padding: copies of the domain migration under renamed schemas
 * (app_padN, api_padN, private_padN), so boot timings reflect a realistic
 * migration volume (~50 KB) instead of this spike's ~20 KB.
 */
export function paddedMigrations(copies: number): Migration[] {
  const domain = DOMAIN.map((m) => m.sql).join('\n')
  return Array.from({ length: copies }, (_, k) => {
    const n = k + 1
    const sql = domain
      .replace(/\bschema private, app, api\b/g, `schema private_pad${n}, app_pad${n}, api_pad${n}`)
      .replace(/\bschema (app|api|private)\b/g, `schema $1_pad${n}`)
      .replace(/\b(app|api|private)\./g, `$1_pad${n}.`)
    return { name: `9${String(n).padStart(2, '0')}_padding_copy_${n}.sql`, sql }
  })
}

/** Version of an installed package (its package.json is not in "exports"). */
export function packageVersion(pkg = '@electric-sql/pglite'): string {
  const url = new URL(`../node_modules/${pkg}/package.json`, import.meta.url)
  return (JSON.parse(readFileSync(url, 'utf8')) as { version: string }).version
}
