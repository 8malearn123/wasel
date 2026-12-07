# db/pglite

PGlite-only SQL. Never run on Supabase.

- `000_platform.sql`: makes a bare Postgres look like the parts of Supabase
  the migrations rely on (the `anon`, `authenticated`, `service_role` and
  `authenticator` roles, the `auth` schema). It runs before the migrations in
  PGlite (tests and the demo snapshot). The Postgres 17 CI job runs the
  migrations on Supabase's own image without it, so a migration that only
  works because of this file fails there.
- `demo.sql`: the demo (contracts, the demo section; D21, D25). Its state
  (`private.demo_state`, the clock's `base_offset`), its five personas, its
  seed (`private.demo_install(scenario, at)`, `private.demo_boot()`) and its four
  tools (`api.demo_reset`, `demo_toggle_addon`, `demo_set_clock`,
  `demo_simulate_payment`). It runs after the migrations, and only in the demo
  snapshot and `tests/db/demo.test.ts`: it is not a migration, so production
  has none of it (`tests/db/catalog.test.ts` checks that on both engines).

The personas (owner, manager, cashier, technician, accountant) are five users
with fixed ids (`private.demo_persona_user`), each a member of the demo shop
with the built-in role of the same name. There is no sign-in in the demo: the
PGlite adapter sends the active persona's id as the JWT subject, so switching
persona is the port's job and the database only ever sees ordinary users. A
trigger gives every shop the owner persona creates the four staff personas
too, and issuing units in the demo are `simulated` (no ZATCA).

The demo snapshot (the migrations plus `demo.sql` and
`private.demo_install()`, served from `/v2/demo/`) is built from here in plan
step 3.4.
