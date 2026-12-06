// Real Postgres 17 without Docker: embedded-postgres ships the server
// binaries as an npm package (nothing is installed system-wide).
import EmbeddedPostgres from 'embedded-postgres'
import pg from 'pg'
import { mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { MIGRATIONS } from '../src/migrations.node.ts'

export interface Pg17Info {
  host: string
  port: number
  /** Superuser that runs migrations, like `postgres` in the Supabase CLI. */
  adminUser: string
  adminPassword: string
  /** PostgREST's login role; switches to anon/authenticated per request. */
  apiUser: string
  apiPassword: string
  template: string
}

export async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = createServer()
    srv.unref()
    srv.on('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => resolve(typeof addr === 'object' && addr ? addr.port : 0))
    })
  })
}

export async function startPg17(): Promise<{
  info: Pg17Info
  stop: () => Promise<void>
  timings: Record<string, number>
}> {
  const databaseDir = mkdtempSync(join(tmpdir(), 'pixa-spike-pg17-'))
  const port = await freePort()
  const info: Pg17Info = {
    host: '127.0.0.1',
    port,
    adminUser: 'postgres',
    adminPassword: 'postgres',
    apiUser: 'authenticator',
    apiPassword: 'authenticator-local-test-only',
    template: 'pixa_template',
  }
  const server = new EmbeddedPostgres({
    databaseDir,
    port,
    user: info.adminUser,
    password: info.adminPassword,
    authMethod: 'scram-sha-256',
    persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    // Supabase runs in UTC; without this initdb copies the host's zone.
    postgresFlags: ['-c', 'timezone=UTC'],
    onLog: () => {},
    onError: (e) => {
      const s = String(e)
      if (!/database system is (ready|shut down)|checkpoint/i.test(s)) console.error('[pg17]', s.trim())
    },
  })
  const timings: Record<string, number> = {}
  let t = performance.now()
  await server.initialise()
  timings.initdb_ms = performance.now() - t
  t = performance.now()
  await server.start()
  timings.start_ms = performance.now() - t

  const admin = new pg.Client({
    host: info.host,
    port,
    user: info.adminUser,
    password: info.adminPassword,
    database: 'postgres',
  })
  await admin.connect()
  await admin.query(`create database ${info.template}`)
  await admin.end()

  t = performance.now()
  const tpl = new pg.Client({
    host: info.host,
    port,
    user: info.adminUser,
    password: info.adminPassword,
    database: info.template,
  })
  await tpl.connect()
  for (const m of MIGRATIONS) await tpl.query(m.sql)
  // The platform file creates authenticator without a password (Supabase
  // sets it from its own secrets); give it a local one so pg can log in.
  await tpl.query(`alter role authenticator with login password '${info.apiPassword}'`)
  await tpl.end()
  timings.migrate_ms = performance.now() - t

  return {
    info,
    timings,
    stop: async () => {
      await server.stop()
    },
  }
}
