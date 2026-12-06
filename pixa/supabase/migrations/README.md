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
| `…120700_demo.sql` | The demo tools and seed (they refuse to run outside the demo) |
| `…120800_invariants.sql` | `private.invariant_violations()` |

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
