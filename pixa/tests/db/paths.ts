import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** pixa/ */
export const PIXA_ROOT = resolve(import.meta.dirname, '../..');
export const MIGRATIONS_DIR = join(PIXA_ROOT, 'supabase/migrations');
/** Roles and auth stand-ins that Supabase has and PGlite lacks. Never run on Supabase. */
export const PGLITE_BOOTSTRAP = join(PIXA_ROOT, 'db/pglite/000_platform.sql');
/** The demo: PGlite only, after the migrations (the snapshot build and demo.test.ts). */
export const DEMO_SQL = join(PIXA_ROOT, 'db/pglite/demo.sql');
/** Test-only functions (private.set_clock), on both engines after the migrations. */
export const TEST_HELPERS = join(PIXA_ROOT, 'tests/db/setup/helpers.sql');
export const CONTRACTS = resolve(PIXA_ROOT, '../docs/contracts.md');
export const VAT_VECTORS = join(PIXA_ROOT, 'tests/vectors/vat.json');

/** The migrations in the order they run. */
export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((f) => join(MIGRATIONS_DIR, f));
}

export function readSql(file: string): string {
  return readFileSync(file, 'utf8');
}
