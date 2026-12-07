/**
 * Builds the database once per run (plan 3.6).
 *
 * PGlite (default): the PGlite bootstrap, the migrations and the test helpers
 * (setup/helpers.sql) in one in-memory database, dumped to a tar file. Each
 * test file then loads its own copy.
 *
 * Postgres 17 (PIXA_DB=pg17): the migrations and the test helpers run once on
 * a local server, Supabase's Postgres image in CI, as its non-superuser
 * `postgres`. The test files share that database and run one at a time.
 */
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrationFiles, PGLITE_BOOTSTRAP, readSql, TEST_HELPERS } from '../paths.ts';
import { pg17Settings, type DbTarget } from '../target.ts';

export default async function setup(project: TestProject): Promise<() => void> {
  if (process.env.PIXA_DB === 'pg17') {
    const target = await migratePg17();
    project.provide('pixaDb', target);
    return () => {};
  }
  const started = performance.now();
  const db = await PGlite.create();
  await db.exec(readSql(PGLITE_BOOTSTRAP));
  for (const file of migrationFiles()) {
    try {
      await db.exec(readSql(file));
    } catch (e) {
      throw new Error(`migration ${file} failed on PGlite: ${(e as Error).message}`, { cause: e });
    }
  }
  await db.exec(readSql(TEST_HELPERS));
  const dump = await db.dumpDataDir('none');
  await db.close();
  const templatePath = join(tmpdir(), `pixa-db-template-${process.pid}-${randomUUID()}.tar`);
  writeFileSync(templatePath, new Uint8Array(await dump.arrayBuffer()));
  console.info(`[db] PGlite template built in ${Math.round(performance.now() - started)} ms`);
  const target: DbTarget = { engine: 'pglite', templatePath };
  project.provide('pixaDb', target);
  return () => rmSync(templatePath, { force: true });
}

async function migratePg17(): Promise<DbTarget> {
  const s = pg17Settings();
  const started = performance.now();
  const admin = new pg.Client({ host: s.host, port: s.port, database: s.database, user: s.adminUser, password: s.adminPassword });
  await admin.connect();
  try {
    if (s.bootstrap) await admin.query(readSql(PGLITE_BOOTSTRAP));
    const ownerPassword = s.ownerUser === s.adminUser ? s.adminPassword : randomUUID();
    const apiPassword = randomUUID();
    // Supabase's `postgres` exists; a plain Postgres gets the same kind of
    // role: not a superuser, a member of the API roles, may create schemas.
    await admin.query(`
      do $$
      begin
        if not exists (select 1 from pg_roles where rolname = '${s.ownerUser}') then
          create role "${s.ownerUser}" login nosuperuser createrole;
        end if;
      end $$`);
    if (s.ownerUser !== s.adminUser) {
      await admin.query(`alter role "${s.ownerUser}" with login password '${ownerPassword}'`);
      await admin.query(`grant anon, authenticated, service_role to "${s.ownerUser}"`);
      await admin.query(`grant create on database "${s.database}" to "${s.ownerUser}"`);
    }
    await admin.query(`alter role authenticator with login password '${apiPassword}'`);

    const owner = new pg.Client({ host: s.host, port: s.port, database: s.database, user: s.ownerUser, password: ownerPassword });
    await owner.connect();
    try {
      const version = await owner.query<{ v: string; su: boolean }>(
        `select current_setting('server_version') as v, (select rolsuper from pg_roles where rolname = current_user) as su`,
      );
      console.info(`[db] Postgres ${version.rows[0]?.v}, migrating as ${s.ownerUser} (superuser: ${version.rows[0]?.su})`);
      // A local test database: start from nothing.
      await owner.query('drop schema if exists api, app, private cascade');
      for (const file of migrationFiles()) {
        try {
          await owner.query(readSql(file));
        } catch (e) {
          throw new Error(`migration ${file} failed on Postgres 17: ${(e as Error).message}`, { cause: e });
        }
      }
      await owner.query(readSql(TEST_HELPERS));
    } finally {
      await owner.end();
    }
    console.info(`[db] Postgres 17 migrated in ${Math.round(performance.now() - started)} ms`);
    return {
      engine: 'pg17',
      host: s.host,
      port: s.port,
      database: s.database,
      ownerUser: s.ownerUser,
      ownerPassword,
      apiUser: 'authenticator',
      apiPassword,
    };
  } finally {
    await admin.end();
  }
}
