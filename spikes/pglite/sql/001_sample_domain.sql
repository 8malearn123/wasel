-- 001_sample_domain.sql
--
-- A small slice of the PIXA domain, written once and run unchanged on PGlite
-- (after 000_platform.sql) and on Supabase / Postgres 17.
--
-- Rules it exercises (plan 3.3):
--   * every exposed function is api.<name>(p jsonb) returns jsonb;
--   * commands are SECURITY DEFINER with search_path = '' and check access
--     themselves; reads are SECURITY INVOKER, so RLS and GRANTs apply;
--   * errors are P0001 with a stable key in MESSAGE and JSON in DETAIL;
--   * no extensions: only core gen_random_uuid() and sha256();
--   * time comes from private.clock_now(), never from pg_cron.

create schema private;
create schema app;
create schema api;

revoke all on schema private, app, api from public;
grant usage on schema api to anon, authenticated, service_role;
grant usage on schema app to authenticated, service_role;
-- INVOKER reads and RLS policies call a few private helpers (granted one by
-- one below); private tables get no grants at all.
grant usage on schema private to anon, authenticated, service_role;

-- PUBLIC gets EXECUTE on every new function. "alter default privileges IN
-- SCHEMA api revoke ... from public" does nothing (per-schema defaults can
-- only add to the global ones), so revoke the global default for the role
-- running migrations and grant every function explicitly.
alter default privileges revoke execute on functions from public;

-- ---------------------------------------------------------------------------
-- Time. Tests and the demo set pixa.clock_now for one transaction (rpc()
-- does it); PostgREST clients cannot set arbitrary settings, so production
-- always gets now().
-- ---------------------------------------------------------------------------
create function private.clock_now() returns timestamptz
language sql stable
set search_path = ''
as $$
  select coalesce(
    nullif(pg_catalog.current_setting('pixa.clock_now', true), '')::timestamptz,
    pg_catalog.now()
  )
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table app.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default private.clock_now()
);

create table app.branches (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  name text not null,
  code text not null check (code ~ '^[A-Z]{2,5}$'),
  unique (shop_id, id),
  unique (shop_id, code)
);

create table app.memberships (
  shop_id uuid not null references app.shops (id),
  user_id uuid not null references auth.users (id),
  role text not null check (role in ('owner', 'cashier', 'technician', 'accountant')),
  primary key (shop_id, user_id)
);
create index memberships_user_idx on app.memberships (user_id);

create table app.device_units (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  model text not null,
  imei text not null check (imei ~ '^[0-9]{15}$'),
  price_halalas bigint not null check (price_halalas > 0),
  status text not null default 'in_stock' check (status in ('in_stock', 'sold')),
  received_at timestamptz not null default private.clock_now(),
  foreign key (shop_id, branch_id) references app.branches (shop_id, id),
  constraint device_units_imei_key unique (shop_id, imei)
);

-- One gapless counter row per branch, updated under a row lock.
create table app.invoice_series (
  branch_id uuid primary key,
  shop_id uuid not null,
  prefix text not null,
  next_number bigint not null default 1 check (next_number > 0),
  foreign key (shop_id, branch_id) references app.branches (shop_id, id)
);

create table app.invoices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  number bigint not null,
  code text not null,
  total_halalas bigint not null check (total_halalas >= 0),
  issued_at timestamptz not null,
  issued_by uuid not null,
  foreign key (shop_id, branch_id) references app.branches (shop_id, id),
  unique (branch_id, number)
);

create table app.invoice_lines (
  invoice_id uuid not null references app.invoices (id),
  shop_id uuid not null,
  line_no int not null check (line_no > 0),
  unit_id uuid not null references app.device_units (id),
  price_halalas bigint not null check (price_halalas >= 0),
  primary key (invoice_id, line_no),
  -- Backstop for "a unit is sold once": it can be on one sale line, ever.
  constraint invoice_lines_unit_once unique (unit_id)
);

create table app.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references app.invoices (id),
  shop_id uuid not null,
  method text not null check (method in ('cash', 'mada', 'card')),
  amount_halalas bigint not null check (amount_halalas > 0)
);
create index payments_invoice_idx on app.payments (invoice_id);

-- Idempotency: one row per (shop, key). Same key + same request hash replays
-- the stored response; same key + different request is rejected.
create table private.idempotency (
  shop_id uuid not null,
  key text not null,
  fn text not null,
  request_hash text not null,
  response jsonb,
  created_at timestamptz not null default private.clock_now(),
  primary key (shop_id, key)
);

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

-- Shops the caller belongs to. SECURITY DEFINER so RLS policies can use it
-- without granting SELECT on memberships to everyone.
create function private.my_shop_ids() returns setof uuid
language sql stable
security definer
set search_path = ''
as $$
  select m.shop_id from app.memberships m where m.user_id = auth.uid()
$$;

-- Commands call this first. Returns the caller's role in the shop.
create function private.require_member(p_shop uuid, p_roles text[]) returns text
language plpgsql stable
set search_path = ''
as $$
declare
  v_role text;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'auth.required';
  end if;
  select m.role into v_role
    from app.memberships m
   where m.shop_id = p_shop and m.user_id = auth.uid();
  if v_role is null then
    -- Same answer whether the shop exists or not: no probing other tenants.
    raise exception using errcode = 'P0001', message = 'shop.not_member';
  end if;
  if not (v_role = any (p_roles)) then
    raise exception using errcode = 'P0001', message = 'auth.forbidden',
      detail = pg_catalog.jsonb_build_object('role', v_role, 'allowed', p_roles)::text;
  end if;
  return v_role;
end
$$;

-- Typed parameter readers: bad input becomes a keyed error, not 22P02.
create function private.req_uuid(p jsonb, k text) returns uuid
language plpgsql immutable
set search_path = ''
as $$
begin
  if p ->> k is null then
    raise exception using errcode = 'P0001', message = 'input.required',
      detail = pg_catalog.jsonb_build_object('field', k)::text;
  end if;
  return (p ->> k)::uuid;
exception
  when invalid_text_representation then
    raise exception using errcode = 'P0001', message = 'input.invalid',
      detail = pg_catalog.jsonb_build_object('field', k)::text;
end
$$;

-- ---------------------------------------------------------------------------
-- Row level security. Reads go through INVOKER functions as `authenticated`;
-- writes only through DEFINER commands, so no write policies or grants.
-- ---------------------------------------------------------------------------
alter table app.shops enable row level security;
alter table app.branches enable row level security;
alter table app.memberships enable row level security;
alter table app.device_units enable row level security;
alter table app.invoice_series enable row level security;
alter table app.invoices enable row level security;
alter table app.invoice_lines enable row level security;
alter table app.payments enable row level security;
alter table private.idempotency enable row level security; -- no policy: owner only

create policy shops_member_read on app.shops for select to authenticated
  using (id in (select private.my_shop_ids()));
create policy branches_member_read on app.branches for select to authenticated
  using (shop_id in (select private.my_shop_ids()));
create policy memberships_member_read on app.memberships for select to authenticated
  using (shop_id in (select private.my_shop_ids()));
create policy units_member_read on app.device_units for select to authenticated
  using (shop_id in (select private.my_shop_ids()));
create policy series_member_read on app.invoice_series for select to authenticated
  using (shop_id in (select private.my_shop_ids()));
create policy invoices_member_read on app.invoices for select to authenticated
  using (shop_id in (select private.my_shop_ids()));
create policy lines_member_read on app.invoice_lines for select to authenticated
  using (shop_id in (select private.my_shop_ids()));
create policy payments_member_read on app.payments for select to authenticated
  using (shop_id in (select private.my_shop_ids()));

grant select on app.shops, app.branches, app.memberships, app.device_units,
  app.invoice_series, app.invoices, app.invoice_lines, app.payments to authenticated;

-- ---------------------------------------------------------------------------
-- Issued documents are immutable; a correction is a new document.
-- ---------------------------------------------------------------------------
create function private.forbid_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = 'P0001', message = 'document.immutable',
    detail = pg_catalog.jsonb_build_object('table', tg_table_name, 'op', tg_op)::text;
end
$$;

create trigger invoices_immutable before update or delete on app.invoices
  for each row execute function private.forbid_change();
create trigger invoices_no_truncate before truncate on app.invoices
  for each statement execute function private.forbid_change();
create trigger invoice_lines_immutable before update or delete on app.invoice_lines
  for each row execute function private.forbid_change();
create trigger payments_immutable before update or delete on app.payments
  for each row execute function private.forbid_change();

-- Payments add up to the invoice total, checked at COMMIT (deferred), so a
-- command can insert the invoice first and its payments after.
-- Which role runs it differs: Postgres 17 uses the role active at COMMIT
-- (`authenticated`, the DEFINER command has returned by then), 18+ the role
-- that queued the event. It works on both here only because members may read
-- their own invoices and payments (RLS). PIXA rule: a deferred or AFTER
-- trigger function that reads tables is SECURITY DEFINER.
create function private.assert_invoice_balanced() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_invoice uuid;
  v_total bigint;
  v_paid bigint;
begin
  if tg_table_name = 'invoices' then
    v_invoice := new.id;
  else
    v_invoice := new.invoice_id;
  end if;
  select i.total_halalas into v_total from app.invoices i where i.id = v_invoice;
  select coalesce(sum(p.amount_halalas), 0) into v_paid
    from app.payments p where p.invoice_id = v_invoice;
  if v_total is distinct from v_paid then
    raise exception using errcode = 'P0001', message = 'invoice.unbalanced',
      detail = pg_catalog.jsonb_build_object('invoice_id', v_invoice, 'total', v_total, 'paid', v_paid)::text;
  end if;
  return null;
end
$$;

create constraint trigger invoices_balanced after insert on app.invoices
  deferrable initially deferred
  for each row execute function private.assert_invoice_balanced();
create constraint trigger payments_balanced after insert on app.payments
  deferrable initially deferred
  for each row execute function private.assert_invoice_balanced();

-- ---------------------------------------------------------------------------
-- Commands (SECURITY DEFINER, volatile)
-- ---------------------------------------------------------------------------

-- Creates a shop, its branches (each with an invoice series) and makes the
-- caller its owner.
create function api.create_shop(p jsonb) returns jsonb
language plpgsql volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_shop uuid;
  v_branch uuid;
  v_b jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'auth.required';
  end if;
  if coalesce(p ->> 'name', '') = '' then
    raise exception using errcode = 'P0001', message = 'input.required',
      detail = '{"field": "name"}';
  end if;
  insert into app.shops (name) values (p ->> 'name') returning id into v_shop;
  insert into app.memberships (shop_id, user_id, role) values (v_shop, v_uid, 'owner');
  for v_b in
    select value from pg_catalog.jsonb_array_elements(
      coalesce(p -> 'branches', '[{"name": "Main", "code": "MAIN"}]'::jsonb))
  loop
    insert into app.branches (shop_id, name, code)
    values (v_shop, v_b ->> 'name', v_b ->> 'code')
    returning id into v_branch;
    insert into app.invoice_series (branch_id, shop_id, prefix)
    values (v_branch, v_shop, v_b ->> 'code');
    v_out := v_out || pg_catalog.jsonb_build_object('id', v_branch, 'code', v_b ->> 'code');
  end loop;
  return pg_catalog.jsonb_build_object('shop_id', v_shop, 'branches', v_out);
end
$$;

-- Owner adds an existing user to the shop with a role.
create function api.add_member(p jsonb) returns jsonb
language plpgsql volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.req_uuid(p, 'shop_id');
  v_user uuid := private.req_uuid(p, 'user_id');
begin
  perform private.require_member(v_shop, array['owner']);
  insert into app.memberships (shop_id, user_id, role)
  values (v_shop, v_user, p ->> 'role')
  on conflict (shop_id, user_id) do update set role = excluded.role;
  return pg_catalog.jsonb_build_object('shop_id', v_shop, 'user_id', v_user, 'role', p ->> 'role');
exception
  when foreign_key_violation then
    raise exception using errcode = 'P0001', message = 'user.not_found';
  when check_violation then
    raise exception using errcode = 'P0001', message = 'input.invalid',
      detail = '{"field": "role"}';
end
$$;

-- Receives one serialised unit into a branch.
create function api.receive_unit(p jsonb) returns jsonb
language plpgsql volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.req_uuid(p, 'shop_id');
  v_branch uuid := private.req_uuid(p, 'branch_id');
  v_id uuid;
begin
  perform private.require_member(v_shop, array['owner']);
  begin
    insert into app.device_units (shop_id, branch_id, model, imei, price_halalas)
    values (v_shop, v_branch, p ->> 'model', p ->> 'imei', (p ->> 'price_halalas')::bigint)
    returning id into v_id;
  exception
    when unique_violation then
      raise exception using errcode = 'P0001', message = 'unit.imei_taken',
        detail = pg_catalog.jsonb_build_object('imei', p ->> 'imei')::text;
    when foreign_key_violation then
      raise exception using errcode = 'P0001', message = 'branch.not_found';
    when check_violation or not_null_violation or invalid_text_representation then
      raise exception using errcode = 'P0001', message = 'input.invalid',
        detail = pg_catalog.jsonb_build_object('reason', sqlerrm)::text;
  end;
  return pg_catalog.jsonb_build_object('unit_id', v_id);
end
$$;

-- Sells one unit. Safe to retry with the same idempotency_key.
-- Lock order (plan 3.3): units, then stock, then shift, then series.
create function api.sell_unit(p jsonb) returns jsonb
language plpgsql volatile
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.req_uuid(p, 'shop_id');
  v_branch uuid := private.req_uuid(p, 'branch_id');
  v_unit uuid := private.req_uuid(p, 'unit_id');
  v_key text := p ->> 'idempotency_key';
  v_hash text;
  v_prev record;
  v_price bigint;
  v_rows int;
  v_no bigint;
  v_prefix text;
  v_code text;
  v_invoice uuid;
  v_pay jsonb;
  v_paid bigint := 0;
  v_now timestamptz := private.clock_now();
  v_result jsonb;
begin
  perform private.require_member(v_shop, array['owner', 'cashier']);

  -- 1. Idempotency. The key is not part of the request hash. jsonb::text is
  --    canonical (sorted keys, normalised spacing), so equal requests hash equal.
  if v_key is null or length(v_key) not between 8 and 100 then
    raise exception using errcode = 'P0001', message = 'idempotency.key_required';
  end if;
  v_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to((p - 'idempotency_key')::text, 'UTF8')), 'hex');
  insert into private.idempotency (shop_id, key, fn, request_hash)
  values (v_shop, v_key, 'sell_unit', v_hash)
  on conflict (shop_id, key) do nothing;
  if not found then
    -- On a real server a concurrent twin waits on the insert above until the
    -- first transaction ends, then lands here and reads its committed row.
    select i.fn, i.request_hash, i.response into v_prev
      from private.idempotency i
     where i.shop_id = v_shop and i.key = v_key;
    if v_prev.fn <> 'sell_unit' or v_prev.request_hash <> v_hash then
      raise exception using errcode = 'P0001', message = 'idempotency.key_reused';
    end if;
    return v_prev.response || '{"replayed": true}'::jsonb;
  end if;

  -- 2. The unit: conditional update, then check the row count.
  update app.device_units u
     set status = 'sold'
   where u.id = v_unit
     and u.shop_id = v_shop
     and u.branch_id = v_branch
     and u.status = 'in_stock'
  returning u.price_halalas into v_price;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    if exists (select from app.device_units u where u.id = v_unit and u.shop_id = v_shop) then
      raise exception using errcode = 'P0001', message = 'unit.not_in_stock',
        detail = pg_catalog.jsonb_build_object('unit_id', v_unit)::text;
    end if;
    raise exception using errcode = 'P0001', message = 'unit.not_found',
      detail = pg_catalog.jsonb_build_object('unit_id', v_unit)::text;
  end if;

  -- 3. Gapless number: lock this branch's series row. A rollback anywhere
  --    below also rolls the counter back, so numbers never skip.
  select s.next_number, s.prefix into v_no, v_prefix
    from app.invoice_series s
   where s.branch_id = v_branch and s.shop_id = v_shop
     for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'branch.not_found';
  end if;
  update app.invoice_series s set next_number = v_no + 1 where s.branch_id = v_branch;
  v_code := v_prefix || '-' || pg_catalog.lpad(v_no::text, 6, '0');

  insert into app.invoices (shop_id, branch_id, number, code, total_halalas, issued_at, issued_by)
  values (v_shop, v_branch, v_no, v_code, v_price, v_now, auth.uid())
  returning id into v_invoice;
  insert into app.invoice_lines (invoice_id, shop_id, line_no, unit_id, price_halalas)
  values (v_invoice, v_shop, 1, v_unit, v_price);

  -- 4. Payments. Default: cash for the full amount.
  for v_pay in
    select value from pg_catalog.jsonb_array_elements(coalesce(
      p -> 'payments',
      pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('method', 'cash', 'amount_halalas', v_price))))
  loop
    insert into app.payments (invoice_id, shop_id, method, amount_halalas)
    values (v_invoice, v_shop, v_pay ->> 'method', (v_pay ->> 'amount_halalas')::bigint);
    v_paid := v_paid + (v_pay ->> 'amount_halalas')::bigint;
  end loop;
  if v_paid <> v_price then
    raise exception using errcode = 'P0001', message = 'sale.payment_mismatch',
      detail = pg_catalog.jsonb_build_object('total', v_price, 'paid', v_paid)::text;
  end if;

  v_result := pg_catalog.jsonb_build_object(
    'invoice_id', v_invoice, 'number', v_no, 'code', v_code,
    'total_halalas', v_price, 'issued_at', v_now);
  update private.idempotency i set response = v_result
   where i.shop_id = v_shop and i.key = v_key;
  return v_result || '{"replayed": false}'::jsonb;
end
$$;

-- ---------------------------------------------------------------------------
-- Reads (SECURITY INVOKER, stable): RLS decides what the caller sees.
-- ---------------------------------------------------------------------------
create function api.list_units(p jsonb) returns jsonb
language sql stable
security invoker
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', u.id, 'branch_id', u.branch_id, 'model', u.model, 'imei', u.imei,
           'status', u.status, 'price_halalas', u.price_halalas)
           order by u.imei), '[]'::jsonb)
    from app.device_units u
   where u.shop_id = private.req_uuid(p, 'shop_id')
     and (p ->> 'status' is null or u.status = p ->> 'status')
$$;

create function api.list_invoices(p jsonb) returns jsonb
language sql stable
security invoker
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', i.id, 'branch_id', i.branch_id, 'number', i.number, 'code', i.code,
           'total_halalas', i.total_halalas, 'issued_at', i.issued_at)
           order by i.branch_id, i.number), '[]'::jsonb)
    from app.invoices i
   where i.shop_id = private.req_uuid(p, 'shop_id')
$$;

-- The caller's shops and branches (RLS does the filtering).
create function api.my_shops(p jsonb) returns jsonb
language sql stable
security invoker
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'shop_id', s.id, 'name', s.name, 'role', m.role,
           'branches', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', b.id, 'code', b.code) order by b.code)
                          from app.branches b where b.shop_id = s.id))
           order by s.created_at), '[]'::jsonb)
    from app.shops s
    join app.memberships m on m.shop_id = s.id and m.user_id = auth.uid()
$$;

-- The only function a visitor (anon) may call.
create function api.public_info(p jsonb) returns jsonb
language sql stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'server_version_num', pg_catalog.current_setting('server_version_num')::int,
    'now', private.clock_now())
$$;

-- ---------------------------------------------------------------------------
-- Grants: deny by default, then name every caller explicitly.
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema api from public;
revoke execute on all functions in schema private from public;
grant execute on function
  api.create_shop(jsonb), api.add_member(jsonb), api.receive_unit(jsonb),
  api.sell_unit(jsonb), api.list_units(jsonb), api.list_invoices(jsonb), api.my_shops(jsonb)
  to authenticated, service_role;
grant execute on function api.public_info(jsonb) to anon, authenticated, service_role;
-- Helpers that INVOKER reads and RLS policies run as the caller:
grant execute on function private.my_shop_ids() to authenticated;
grant execute on function private.req_uuid(jsonb, text) to authenticated;
grant execute on function private.clock_now() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Invariants (plan 3.6): tests assert this returns no rows after every test.
-- ---------------------------------------------------------------------------
create function private.invariant_violations()
returns table (invariant text, detail jsonb)
language sql stable
set search_path = ''
as $$
  select 'sold_unit_without_line', pg_catalog.jsonb_build_object('unit_id', u.id)
    from app.device_units u
   where u.status = 'sold'
     and not exists (select from app.invoice_lines l where l.unit_id = u.id)
  union all
  select 'line_unit_not_sold', pg_catalog.jsonb_build_object('unit_id', l.unit_id)
    from app.invoice_lines l
    join app.device_units u on u.id = l.unit_id
   where u.status <> 'sold'
  union all
  select 'invoice_numbers_not_gapless',
         pg_catalog.jsonb_build_object('branch_id', s.branch_id, 'next', s.next_number,
                                       'count', count(i.id), 'max', max(i.number))
    from app.invoice_series s
    left join app.invoices i on i.branch_id = s.branch_id
   group by s.branch_id, s.next_number
  having count(i.id) <> s.next_number - 1 or coalesce(max(i.number), 0) <> s.next_number - 1
  union all
  select 'invoice_unbalanced', pg_catalog.jsonb_build_object('invoice_id', i.id)
    from app.invoices i
   where i.total_halalas <> (select coalesce(sum(p.amount_halalas), 0)
                               from app.payments p where p.invoice_id = i.id)
  union all
  select 'idempotency_without_response', pg_catalog.jsonb_build_object('key', k.key)
    from private.idempotency k
   where k.response is null
$$;
