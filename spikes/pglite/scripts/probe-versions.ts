// Probe every installed PGlite version: which Postgres it runs, how long a
// cold create takes, and whether the platform + sample migration apply.
// Usage: npm run probe:versions
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { MIGRATIONS, packageVersion } from '../src/migrations.node.ts'

const candidates = [
  { pkg: 'pglite-v03', label: '0.3.x' },
  { pkg: 'pglite-v04', label: '0.4.x' },
  { pkg: 'pglite-v05', label: '0.5.x' },
  { pkg: '@electric-sql/pglite', label: 'pinned' },
]

type Row = Record<string, unknown>
const out: Row[] = []

for (const c of candidates) {
  const pkgJson = { version: packageVersion(c.pkg) }
  const { PGlite } = (await import(c.pkg)) as typeof import('@electric-sql/pglite')
  const t0 = performance.now()
  const db = await PGlite.create()
  const createMs = performance.now() - t0
  const v = await db.query<{ version: string; server_version_num: string; user: string; super: boolean }>(
    `select version() as version, current_setting('server_version_num') as server_version_num,
            current_user as user, (select rolsuper from pg_roles where rolname = current_user) as super`,
  )
  let migrate = 'ok'
  let migrateMs = 0
  try {
    const t1 = performance.now()
    for (const m of MIGRATIONS) await db.exec(m.sql)
    migrateMs = performance.now() - t1
  } catch (e) {
    migrate = `FAILED: ${(e as Error).message}`
  }
  // convert_to() had a PGlite bug before 0.5.7; our request hash depends on it.
  const ct = await db
    .query<{ h: string }>(`select encode(sha256(convert_to('{"a": "ü"}', 'UTF8')), 'hex') as h`)
    .then((r) => r.rows[0].h)
    .catch((e: Error) => `ERR ${e.message}`)
  const row: Row = {
    package: pkgJson.version,
    postgres: v.rows[0].version.split(' on ')[0],
    server_version_num: v.rows[0].server_version_num,
    default_user: v.rows[0].user,
    superuser: v.rows[0].super,
    cold_create_ms: Math.round(createMs),
    migrate,
    migrate_ms: Math.round(migrateMs),
    convert_to_sha256: ct,
  }
  out.push(row)
  console.log(row)
  await db.close()
}

writeFileSync(new URL('../results/versions.json', import.meta.url), JSON.stringify(out, null, 2) + '\n')
