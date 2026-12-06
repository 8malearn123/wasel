// Builds the database ONCE per test run (plan 3.6):
//   pglite: apply migrations to a fresh PGlite and dump its data dir to a
//           tarball; every test file then loads its own copy (loadDataDir).
//   pg17:   start one embedded Postgres 17 and build a template database;
//           every test file gets `create database ... template` (a copy).
import type { TestProject } from 'vitest/node'
import { rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { MIGRATIONS } from '../src/migrations.node.ts'
import { startPg17, type Pg17Info } from './pg17.ts'

declare module 'vitest' {
  export interface ProvidedContext {
    backend: 'pglite' | 'pg17'
    pg17: Pg17Info | null
    pgliteTemplate: { path: string; pkg: string; buildMs: number } | null
  }
}

export default async function setup(project: TestProject) {
  const backend = process.env.SPIKE_BACKEND === 'pg17' ? 'pg17' : 'pglite'
  project.provide('backend', backend)

  if (backend === 'pg17') {
    const { info, stop, timings } = await startPg17()
    console.log(`[global-setup] Postgres 17 ready`, Object.fromEntries(
      Object.entries(timings).map(([k, v]) => [k, Math.round(v)])))
    project.provide('pg17', info)
    project.provide('pgliteTemplate', null)
    return stop
  }

  const pkg = process.env.SPIKE_PGLITE_PKG ?? '@electric-sql/pglite'
  const { PGlite } = (await import(pkg)) as typeof import('@electric-sql/pglite')
  const t0 = performance.now()
  const db = await PGlite.create()
  for (const m of MIGRATIONS) await db.exec(m.sql)
  const tar = await db.dumpDataDir('none')
  await db.close()
  const buildMs = performance.now() - t0
  const path = join(tmpdir(), `pixa-spike-template-${process.pid}.tar`)
  writeFileSync(path, Buffer.from(await tar.arrayBuffer()))
  console.log(`[global-setup] ${pkg} template built in ${Math.round(buildMs)} ms`)
  project.provide('pg17', null)
  project.provide('pgliteTemplate', { path, pkg, buildMs })
  return () => rmSync(path, { force: true })
}
