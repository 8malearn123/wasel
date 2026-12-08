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
| `20261207090000_inventory.sql` | M1's 21 tables and their row level security (costs need `cost.view`; documents are their branch's members', contracts 2.3), the IMEI registry, the stock ledger, the weighted average (D9), M1's document numbers, `private.invariants_m1()` |
| `20261207090100_inventory_commands.sql` | M1's catalog and stock commands: categories, products, variants, archiving, `receive_goods`, devices, `adjust_stock` |
| `20261207090200_stocktakes_imports.sql` | The stocktake's six commands (contracts 3.8) and `import_batch` |
| `20261207090300_inventory_queries.sql` | M1's 13 queries, and `api.search_global` finding devices and products |
| `20261208090000_sales.sql` | M2's 14 tables and their row level security (a branch's sales, shifts and cash for its members, line costs with `cost.view`, the outbox for the services only), the guards (append-only ledgers, the shift's moves, nothing on a counted or closed shift, payments equal to the amount due at commit), the cart's pricing through `private.price_lines()`, the content hash and the demo's simulated ZATCA chain, `private.invariants_m2()` |
| `20261208090100_sales_commands.sql` | M2's 10 commands: drawers, shifts and their cash, parked carts, `complete_sale`, `send_receipt` |
| `20261208090200_sales_queries.sql` | M2's 9 queries, and `api.search_global` finding documents |
| `20261208100000_list_units_label.sql` | `api.list_units` names each device: its label, product and arrival, for the devices' list |
| `20261208110000_till.sql` | What the till's screens read: `api.price_cart` again, with the tenders (`private.plan_payments`: what each pays, what remains, the change), `api.list_sellables` (the branch's catalog for the screen's own search) and `api.list_approvers` (who may approve here, contracts 1.6); `private.read_tender`, which tenders a sale takes, for `price_cart` and `complete_sale` (`private.read_payment` again) alike |

M1 also edits three M0 files a little: `…120200_tenancy.sql` adds
`private.my_branch_ids()`, the branches whose documents a member reads, and
shows a branch's audit events to its members only (contracts 2.3);
`…120500_m0_api.sql` gives `create_attachment` an extension point
(`private.attachment_entity_exists`); and `…120800_invariants.sql` turns
`private.invariant_violations()` into a dispatcher over each module's
`private.invariants_<module>()`.

M2 adds one entity to attachments, `cash_movement` (the receipt of a
paid-out): in the `entity_type` check of `…120200_tenancy.sql`, and in
`create_attachment` in `…120500_m0_api.sql`, behind `pos` and any grant of
`shift.cash_move`. It also gives a branch document's files its branch
(contracts 2.3): `…120200_tenancy.sql` adds `attachments.branch_id` and
reads a file with a branch by that branch's members only;
`create_attachment` in `…120500_m0_api.sql` refuses a document of another
branch through a second extension point, `private.attachment_entity_branch`,
which M1 (adjustments) and M2 (cash movements) replace; the commands that
file uploads take only the caller's own and give them the document's
branch; and `…120800_invariants.sql` checks that the shop's files carry
none.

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
