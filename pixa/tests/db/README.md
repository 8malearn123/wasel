# tests/db

The database tests (plan 3.6). The same files run on two engines:

| Command | Engine | Where |
|---|---|---|
| `npm run test:db` | PGlite 0.6.1 (Postgres 19, the demo's engine) in Node | locally and in CI (`sql (PGlite)`) |
| `npm run test:db:pg17` | Supabase's Postgres 17 image, as in production | CI (`sql (Postgres 17)`), or a local server |

Both must pass before a merge (D20, D27).

## How it works

- `setup/global.ts` builds the database once per run. On PGlite: the bootstrap
  `db/pglite/000_platform.sql` and the migrations, dumped to a template that
  each test file loads as its own copy. On Postgres 17: the migrations run
  once, as the image's `postgres` role (not a superuser) and without the
  bootstrap; the files share the database and run one at a time.
- `harness.ts`: `setupTestDb()` gives a file its database. `rpc()` calls an
  endpoint the way the app does: on PGlite through the app's own adapter
  (`src/backend/adapters/pglite/rpc.ts`), on Postgres 17 logged in as
  `authenticator`, switching role per transaction like PostgREST.
- After every test `private.invariant_violations()` must be empty, and the
  clock goes back to real time.
- `fixtures.ts`: shops, members, branches, billing events and error checks.
- `concurrency.test.ts` needs real connections, so it runs on Postgres 17
  only. `demo.test.ts` runs on PGlite only (the demo lives there).
- `catalog.test.ts` checks the database against `docs/contracts.md`: the
  endpoint index (section 6), the error catalog (2.4), grants, row level
  security, and the read-only allow-list. A new module adds itself to
  `BUILT` there.

## Postgres 17 on your machine

Only a local server: `target.ts` refuses any other host. Never point these
tests at a real database; they drop and recreate the `api`, `app` and
`private` schemas.

With Docker, the same image CI uses:

```sh
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres supabase/postgres:17.12.0.006
PGHOST=localhost PIXA_PG_ADMIN_USER=supabase_admin PIXA_PG_ADMIN_PASSWORD=postgres \
  PIXA_PG_OWNER_USER=postgres npm run test:db:pg17
```

A plain Postgres 17 without Supabase's roles also works: set
`PIXA_PG_BOOTSTRAP=1` to create them first, and pick another owner name:

```sh
PGHOST=localhost PGPORT=54329 PIXA_PG_ADMIN_USER=postgres PIXA_PG_ADMIN_PASSWORD=postgres \
  PIXA_PG_OWNER_USER=migrator PIXA_PG_BOOTSTRAP=1 npm run test:db:pg17
```
