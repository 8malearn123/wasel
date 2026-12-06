-- 000_platform.sql
--
-- PGlite-only bootstrap: makes a bare Postgres look like the parts of Supabase
-- our migrations rely on. NEVER apply this to a Supabase database, which
-- already has every object below (and owns them as supabase_admin).
--
-- The spike also applies it to the plain Postgres 17 used for parity tests,
-- for the same reason: that server has no Supabase layer either.
--
-- Mirrors supabase/postgres init scripts (00000000000000-initial-schema.sql,
-- 00000000000001-auth-schema.sql and the later auth.jwt() migration).
-- Keep the shapes identical: if a migration works here, it must work there.

-- ---------------------------------------------------------------------------
-- Roles. Same attributes as Supabase. Idempotent because roles are
-- cluster-wide on a real server (one cluster, many test databases).
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select from pg_catalog.pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select from pg_catalog.pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  -- PostgREST logs in as authenticator and switches role per request.
  if not exists (select from pg_catalog.pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit;
  end if;
  if not pg_catalog.pg_has_role('authenticator', 'anon', 'member') then
    grant anon, authenticated, service_role to authenticator;
  end if;
end
$$;

-- Supabase grants the API roles everything in schema public by default.
-- We keep our objects out of public, but mirror the defaults so a table that
-- lands in public by mistake is exposed here exactly as it would be there.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- auth schema: only the columns our migrations may reference. Every column
-- here exists in Supabase's auth.users; never add one that does not.
-- ---------------------------------------------------------------------------
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  instance_id uuid,
  id uuid not null primary key,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz
);

-- Same bodies as Supabase: read the claims PostgREST puts in
-- request.jwt.claims (and the legacy per-claim settings).
create or replace function auth.uid() returns uuid
language sql stable
as $$
  select
    coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select
    coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
    )::text
$$;

create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select
    coalesce(
      nullif(current_setting('request.jwt.claim', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')
    )::jsonb
$$;

grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;
