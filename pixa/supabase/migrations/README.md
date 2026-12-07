# migrations

v2's SQL (plan phase 3, `docs/contracts.md`). The same files run unchanged on
PGlite (Postgres 19 in wasm, the demo) and on Supabase's Postgres 17 (the
product). Nothing here is ever applied to v1's live database.

| File | What |
|---|---|
| `…120000_platform.sql` | Schemas, the clock, errors, idempotency storage, input readers, money |
| `…120100_catalogs.sql` | Features, add-ons and prices, permissions, built-in roles, the error catalog |
| `…120200_tenancy.sql` | Shops, branches, issuing units, roles, memberships, approvals, audit, attachments, settings |
| `…120300_subscription.sql` | The plan, add-ons, billing events, platform invoices, message credits, entitlement |
| `…120400_commands.sql` | The command and query frames, permission and approval checks, numbering |
| `…120500_m0_api.sql` | The 14 M0 endpoints |
| `…120600_billing.sql` | `api.billing_apply` and PIXA's own invoices |
| `…120800_invariants.sql` | `private.invariant_violations()` |
| `…120900_port.sql` | What the app's port needs: `api.get_clock` and the demo's `demo_unavailable` error |

The demo (its tools, state, personas and seed) is not a migration: it lives in
`db/pglite/demo.sql` and runs on the demo snapshot only (D21). Production has
none of it, and `tests/db/catalog.test.ts` checks that on both engines. The DB
tests add `tests/db/setup/helpers.sql` (`private.set_clock`) on top.

## Rules

- **Postgres 17 and 19 both (D20):** no `uuidv7()`, generated columns are
  `STORED`, no `RETURNING old/new`, jsonb scalars are read as text
  (`(p->>'x')::int`), and trigger functions that read tables are
  `SECURITY DEFINER`. Orders users see use `collate "und-x-icu"`.
- **No superuser:** Supabase runs migrations as `postgres`, not a superuser.
  No extensions, roles, `ALTER SYSTEM`, event triggers or `OWNER TO`; what
  only PGlite needs goes in `db/pglite/000_platform.sql`.
- **Schemas:** `app` (tables), `private` (helpers) and `api` (endpoints), all
  qualified, every function `set search_path = ''`. Nothing in `public`.
- **Time:** only through `private.clock_now()` (contracts 1.8).
- **Editing a file:** fine until the first production database (phase 5),
  because the demo snapshot and the tests build from nothing. After that,
  every change is a new file.

`node scripts/check-sql.mjs` checks the statements it can see (CI job
`sql (forbidden statements)`); `tests/db` checks the rest on both engines.

## إعدادات الخادم (server settings)

The migrations count on three settings of the self-hosted Supabase (phase 5).
They are configuration, not SQL, so no test here can see them: check them on
every deploy.

- **PostgREST exposes only `api`:** `PGRST_DB_SCHEMAS=api` (PostgREST's
  `db-schemas`). `app` and `private` stay out of reach over HTTP whatever
  their grants.
- **`db-tx-end` stays `commit`, with no client override:**
  `PGRST_DB_TX_END=commit`, never `commit-allow-override` or `rollback`. A
  wrong approval PIN is an error whose count must commit (D26, contracts
  1.6); a client allowed to send `Prefer: tx=rollback` would get unlimited
  PIN guesses.
- **Anonymous sign-ins off in GoTrue:**
  `GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false` (`ENABLE_ANONYMOUS_USERS`
  in Supabase's compose file). An anonymous user gets the `authenticated`
  role, and with it `create_shop` and a trial: D28 counts shops per user, and
  anonymous users cost nothing to make.
