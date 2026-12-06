/** Which database the tests run on, passed from the global setup to each file. */
export type DbTarget =
  | { engine: 'pglite'; templatePath: string }
  | {
      engine: 'pg17';
      host: string;
      port: number;
      database: string;
      /** Owns the schemas: fixtures and assertions. */
      ownerUser: string;
      ownerPassword: string;
      /** Like PostgREST: logs in as `authenticator`, then switches role per call. */
      apiUser: string;
      apiPassword: string;
    };

declare module 'vitest' {
  export interface ProvidedContext {
    pixaDb: DbTarget;
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * Postgres 17 settings from the environment. Only a local server: the tests
 * create roles' passwords and drop schemas, and must never reach a real
 * database.
 */
export function pg17Settings() {
  const host = process.env.PGHOST ?? 'localhost';
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`PIXA_DB=pg17 runs only against a local server, not ${host}`);
  }
  return {
    host,
    port: Number(process.env.PGPORT ?? 5432),
    database: process.env.PGDATABASE ?? 'postgres',
    /** Superuser: supabase_admin in Supabase's image. */
    adminUser: process.env.PIXA_PG_ADMIN_USER ?? 'supabase_admin',
    adminPassword: process.env.PIXA_PG_ADMIN_PASSWORD ?? 'postgres',
    /** Runs the migrations: Supabase's `postgres`, not a superuser. */
    ownerUser: process.env.PIXA_PG_OWNER_USER ?? 'postgres',
    /** A plain Postgres needs the roles Supabase has (db/pglite/000_platform.sql). */
    bootstrap: process.env.PIXA_PG_BOOTSTRAP === '1',
  };
}
