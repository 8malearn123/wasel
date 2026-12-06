# db/pglite

PGlite-only SQL. Never run on Supabase.

- `000_platform.sql`: makes a bare Postgres look like the parts of Supabase
  the migrations rely on (the `anon`, `authenticated`, `service_role` and
  `authenticator` roles, the `auth` schema). It runs before the migrations in
  PGlite (tests and the demo snapshot). The Postgres 17 CI job runs the
  migrations on Supabase's own image without it, so a migration that only
  works because of this file fails there.

The demo snapshot (the migrations plus `private.demo_install()`, served from
`/v2/demo/`) is built from here in plan step 3.4.
