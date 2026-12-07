import { defineConfig } from 'vitest/config';

// The database tests (plan 3.6): `npm run test:db` on PGlite in Node, and
// `npm run test:db:pg17` on a local Postgres 17 (Supabase's image in CI).
const pg17 = process.env.PIXA_DB === 'pg17';

export default defineConfig({
  test: {
    name: pg17 ? 'db-pg17' : 'db-pglite',
    environment: 'node',
    include: ['tests/db/**/*.test.ts'],
    globalSetup: ['tests/db/setup/global.ts'],
    // PGlite: one database per file, 2 to 4 at a time for memory (about
    // 150 MB each). Postgres 17: one shared database, one file at a time.
    fileParallelism: !pg17,
    maxWorkers: pg17 ? 1 : process.env.CI ? 2 : 4,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
