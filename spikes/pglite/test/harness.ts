// One database per test FILE, the same API on both engines. Tests stay
// independent by creating a fresh shop (and fresh users) per test.
import { inject } from 'vitest'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import {
  createPgliteRpc,
  createRpc,
  loadCatalog,
  pgliteRunner,
  pgRunner,
  type QueryFn,
  type Rpc,
  type Session,
  type TxRunner,
} from '../src/rpc.ts'

export interface Backend {
  name: 'pglite' | 'pg17'
  label: string
  serverVersionNum: number
  rpc: Rpc
  /** A new rpc() of the same kind, with the allow-list read again (for functions a test adds). */
  makeRpc(): Promise<Rpc>
  runner: TxRunner
  /** Owner/superuser connection, no role switch: setup and assertions. */
  admin: QueryFn
  /** One admin transaction (COMMIT-time errors surface from here). */
  adminTx<T>(fn: (q: QueryFn) => Promise<T>): Promise<T>
  /** Raw SQL inside one transaction as an API role, exactly like rpc() sets it up. */
  asRole<T>(session: Session, fn: (q: QueryFn) => Promise<T>): Promise<T>
  newUser(label?: string): Promise<Session & { userId: string }>
  close(): Promise<void>
}

export async function openBackend(): Promise<Backend> {
  return inject('backend') === 'pg17' ? openPg17() : openPGlite()
}

function sessionFor(userId: string): Session & { userId: string } {
  return { userId, claims: { sub: userId, role: 'authenticated' } }
}

async function asRoleWith<T>(
  runner: TxRunner,
  session: Session,
  fn: (q: QueryFn) => Promise<T>,
): Promise<T> {
  const role = session.role ?? (session.claims ? 'authenticated' : 'anon')
  return runner.transaction(async (q) => {
    await q(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [
      role,
      JSON.stringify(session.claims ?? { role }),
    ])
    return fn(q)
  })
}

async function openPGlite(): Promise<Backend> {
  const tpl = inject('pgliteTemplate')
  if (!tpl) throw new Error('global setup did not build a PGlite template')
  const { PGlite } = (await import(tpl.pkg)) as typeof import('@electric-sql/pglite')
  const db = await PGlite.create({
    loadDataDir: new Blob([readFileSync(tpl.path)], { type: 'application/x-tar' }),
  })
  const admin: QueryFn = async (sql, params) => {
    const r = await db.query(sql, params)
    return { rows: r.rows as Record<string, unknown>[] }
  }
  const runner = pgliteRunner(db)
  // SPIKE_RPC=pipeline: the one-round-trip adapter the browser leader uses.
  const pipeline = process.env.SPIKE_RPC === 'pipeline'
  const makeRpc = async () => {
    const catalog = await loadCatalog(admin)
    return pipeline ? createPgliteRpc(db, catalog) : createRpc(runner, catalog)
  }
  const rpc = await makeRpc()
  const v = await admin(`select version() as v, current_setting('server_version_num')::int as n`)
  return {
    name: 'pglite',
    label: `${tpl.pkg}${pipeline ? ' (pipeline rpc)' : ''} / ${String(v.rows[0].v).split(' on ')[0]}`,
    serverVersionNum: Number(v.rows[0].n),
    rpc,
    makeRpc,
    runner,
    admin,
    adminTx: (fn) => db.transaction((tx) => fn(async (sql, params) => {
      const r = await tx.query(sql, params)
      return { rows: r.rows as Record<string, unknown>[] }
    })),
    asRole: (session, fn) => asRoleWith(runner, session, fn),
    newUser: async (label = 'user') => {
      const id = randomUUID()
      await admin(`insert into auth.users (id, email, role, aud) values ($1, $2, 'authenticated', 'authenticated')`, [
        id,
        `${label}-${id.slice(0, 8)}@example.test`,
      ])
      return sessionFor(id)
    },
    close: () => db.close(),
  }
}

async function openPg17(): Promise<Backend> {
  const info = inject('pg17')
  if (!info) throw new Error('global setup did not start Postgres 17')
  const dbName = `t_${randomUUID().replaceAll('-', '').slice(0, 16)}`
  const root = new pg.Client({
    host: info.host,
    port: info.port,
    user: info.adminUser,
    password: info.adminPassword,
    database: 'postgres',
  })
  await root.connect()
  await root.query(`create database ${dbName} template ${info.template}`)
  await root.end()

  const adminPool = new pg.Pool({
    host: info.host,
    port: info.port,
    user: info.adminUser,
    password: info.adminPassword,
    database: dbName,
    max: 4,
  })
  // API calls log in as authenticator (NOT a superuser), like PostgREST.
  const apiPool = new pg.Pool({
    host: info.host,
    port: info.port,
    user: info.apiUser,
    password: info.apiPassword,
    database: dbName,
    max: 8,
  })
  const admin: QueryFn = async (sql, params) => {
    const r = await adminPool.query(sql, params as unknown[])
    return { rows: r.rows as Record<string, unknown>[] }
  }
  const runner = pgRunner(apiPool)
  const makeRpc = async () => createRpc(runner, await loadCatalog(admin))
  const rpc = await makeRpc()
  const v = await admin(`select version() as v, current_setting('server_version_num')::int as n`)
  return {
    name: 'pg17',
    label: `embedded-postgres / ${String(v.rows[0].v).split(' on ')[0]}`,
    serverVersionNum: Number(v.rows[0].n),
    rpc,
    makeRpc,
    runner,
    admin,
    adminTx: (fn) => pgRunner(adminPool).transaction(fn),
    asRole: (session, fn) => asRoleWith(runner, session, fn),
    newUser: async (label = 'user') => {
      const id = randomUUID()
      await admin(`insert into auth.users (id, email, role, aud) values ($1, $2, 'authenticated', 'authenticated')`, [
        id,
        `${label}-${id.slice(0, 8)}@example.test`,
      ])
      return sessionFor(id)
    },
    close: async () => {
      await apiPool.end()
      await adminPool.end()
      const r = new pg.Client({
        host: info.host,
        port: info.port,
        user: info.adminUser,
        password: info.adminPassword,
        database: 'postgres',
      })
      await r.connect()
      await r.query(`drop database if exists ${dbName} with (force)`)
      await r.end()
    },
  }
}
