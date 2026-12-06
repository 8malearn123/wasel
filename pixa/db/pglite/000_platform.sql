-- 000_platform.sql: PGlite-only bootstrap.
--
-- Makes a bare Postgres look like the parts of Supabase that PIXA's
-- migrations rely on. NEVER run this on Supabase: Supabase already has every
-- object below, owned by its own admin roles. The Postgres 17 gate in CI runs
-- the migrations on Supabase's own image without this file, so a migration
-- that only works because of something here fails there.
--
-- Mirrors supabase/postgres (migrations/db/init-scripts/00000000000000-initial-
-- schema.sql and 00000000000001-auth-schema.sql, then 20230529180330_alter_
-- api_roles_for_inherit.sql) and GoTrue's later auth.uid()/auth.jwt().
-- Keep the shapes identical; never add a column Supabase's auth.users lacks.

-- ---------------------------------------------------------------------------
-- Roles. Same attributes as Supabase. Idempotent, because roles are
-- cluster-wide on a real server (one cluster, many test databases).
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'anon') then
    create role anon nologin inherit;
  end if;
  if not exists (select from pg_catalog.pg_roles where rolname = 'authenticated') then
    create role authenticated nologin inherit;
  end if;
  if not exists (select from pg_catalog.pg_roles where rolname = 'service_role') then
    create role service_role nologin inherit bypassrls;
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

-- Supabase grants the API roles everything in schema public by default. PIXA
-- keeps its objects out of public, but mirrors the defaults so that a table
-- created in public by mistake is exposed here exactly as it would be there.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Schema auth: only columns that exist in Supabase's auth.users, both in the
-- bare image and after GoTrue's migrations.
-- ---------------------------------------------------------------------------
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  instance_id uuid,
  id uuid not null primary key,
  aud varchar(255),
  role varchar(255),
  email varchar(255) unique,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz
);

-- GoTrue's bodies: read the claims PostgREST puts in request.jwt.claims, and
-- the legacy per-claim settings.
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
