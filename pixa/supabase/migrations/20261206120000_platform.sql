-- Platform: schemas, the clock, errors, idempotency storage, input readers and
-- money helpers. Shared by every module (docs/contracts.md section 1).
--
-- Runs unchanged on PGlite (Postgres 19 in wasm) and on Supabase's Postgres 17,
-- so it follows D20: no uuidv7(), generated columns are STORED, no RETURNING
-- old/new, jsonb scalars are read as text ((p->>'x')::int), and trigger
-- functions that read tables are SECURITY DEFINER with search_path = ''.

-- ---------------------------------------------------------------------------
-- Schemas (contracts 1.1)
--   app      tables. Not exposed by PostgREST. authenticated may SELECT through
--            row level security; nobody writes except the commands.
--   private  helpers and internal tables. Not exposed.
--   api      endpoints only: api.<name>(p jsonb) returns jsonb.
-- ---------------------------------------------------------------------------
create schema app;
create schema private;
create schema api;

revoke all on schema app, private, api from public;
grant usage on schema api to anon, authenticated, service_role;
-- Queries are SECURITY INVOKER: they read app tables and call private helpers
-- as `authenticated`, under row level security.
grant usage on schema app, private to authenticated;

-- Functions created from here on are not executable by PUBLIC. Each one is
-- granted by name, to the role that needs it. (The per-schema form of this
-- statement does nothing for PUBLIC; the spike verified it on both engines.)
alter default privileges revoke execute on functions from public;

-- ---------------------------------------------------------------------------
-- The clock (contracts 1.8). The only source of time. Nobody owns it on the
-- server; the demo and the tests move it through api.demo_set_clock and
-- private.set_clock. A table, not a per-call setting, so the demo's time is
-- part of its data: it survives a reload and every tab sees the same time.
--   offset_by    added to now() (the contract's `offset`, a reserved word)
--   frozen_at    when set, the time stands still there
--   base_offset  where 'reset' returns to: 0, except in a demo database
--                booted from a snapshot seeded earlier (private.demo_boot)
-- ---------------------------------------------------------------------------
create table private.clock (
  id boolean primary key default true check (id),
  offset_by interval not null default interval '0',
  frozen_at timestamptz,
  base_offset interval not null default interval '0'
);
insert into private.clock default values;
alter table private.clock enable row level security;

create function private.clock_now() returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select coalesce(c.frozen_at, now() + c.offset_by) from private.clock c where c.id),
    now()
  )
$$;

-- ---------------------------------------------------------------------------
-- Demo marker (contracts, demo section). False everywhere except the demo
-- snapshot, which private.demo_install() builds at build time.
-- ---------------------------------------------------------------------------
create table private.demo_state (
  id boolean primary key default true check (id),
  is_demo boolean not null default false,
  scenario text check (scenario in ('standard', 'empty', 'busy')),
  shop_id uuid,
  persona text check (persona in ('owner', 'manager', 'cashier', 'technician', 'accountant')),
  member_id uuid,
  branch_id uuid,
  -- { persona: member_id } of the demo shop
  personas jsonb not null default '{}'::jsonb,
  -- When the seed ran, and when this copy of the database was first opened
  -- (private.demo_boot). Clock time.
  seeded_at timestamptz,
  booted_at timestamptz,
  reset_at timestamptz
);
insert into private.demo_state default values;
alter table private.demo_state enable row level security;

create function private.is_demo() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select d.is_demo from private.demo_state d where d.id), false)
$$;

-- True only inside api.demo_reset, in the demo database. Lets the reset clear
-- ledgers that are otherwise append-only.
create function private.demo_resetting() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(current_setting('pixa.demo_reset', true), '') = 'on' and private.is_demo()
$$;

-- ---------------------------------------------------------------------------
-- Errors (contracts 1.3). Every key raised here is in private.error_catalog
-- (seeded by the catalogs migration); a catalog test checks both directions.
-- ---------------------------------------------------------------------------
create table private.error_catalog (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  message_ar text not null,
  hint_ar text,
  message_en text not null,
  hint_en text,
  -- db: raised in SQL. port: made by the client port. service: server services.
  source text not null default 'db' check (source in ('db', 'port', 'service'))
);
alter table private.error_catalog enable row level security;

create function private.raise(p_key text, p_details jsonb default null) returns void
language plpgsql set search_path = ''
as $$
begin
  raise exception using
    errcode = 'P0001',
    message = p_key,
    detail = coalesce(p_details, '{}'::jsonb)::text;
end
$$;

-- validation_failed carries { field, rule, expected? } (contracts 1.3).
create function private.invalid(p_field text, p_rule text, p_expected jsonb default null) returns void
language plpgsql set search_path = ''
as $$
begin
  perform private.raise(
    'validation_failed',
    jsonb_build_object('field', p_field, 'rule', p_rule)
      || case when p_expected is null then '{}'::jsonb else jsonb_build_object('expected', p_expected) end
  );
end
$$;

-- A failure that must be committed (a wrong approval PIN counts towards the
-- lockout, contracts 1.6). The command catches it, records what must stay,
-- and returns this body instead of raising. PostgREST answers with the status
-- in response.status and COMMITs; the PGlite adapter reads the same setting.
create function private.committed_error(p_key text, p_details jsonb default null) returns jsonb
language plpgsql set search_path = ''
as $$
begin
  perform set_config('response.status', '400', true);
  return jsonb_build_object(
    'code', 'P0001',
    'message', p_key,
    'details', coalesce(p_details, '{}'::jsonb)::text,
    'hint', null
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Responses (contracts 1.2)
-- ---------------------------------------------------------------------------
create function private.ok(p_data jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'data', p_data,
    'meta', jsonb_build_object('server_time', private.clock_now())
  )
$$;

-- ---------------------------------------------------------------------------
-- Idempotency (contracts 1.4). Key (shop_id, key); commands outside a shop
-- (create_shop, the demo tools) use the nil uuid as shop_id, and the actor is
-- part of the match. The row is inserted first and its response filled in by
-- private.finish_command; a failed command rolls the row back with it.
-- ---------------------------------------------------------------------------
create table private.idempotency (
  shop_id uuid not null,
  key uuid not null,
  command text not null,
  actor_user_id uuid not null,
  request_hash bytea not null,
  response jsonb,
  created_at timestamptz not null default private.clock_now(),
  primary key (shop_id, key)
);
alter table private.idempotency enable row level security;

create type private.command_ctx as (
  command text,
  scope_id uuid,          -- private.idempotency.shop_id
  shop_id uuid,
  branch_id uuid,
  member_id uuid,
  user_id uuid,           -- who the request acts as
  actor_user_id uuid,     -- who the key belongs to (the demo visitor in the demo)
  role_id uuid,
  is_owner boolean,
  idempotency_key uuid,
  request_hash bytea,
  replay jsonb            -- set when the key was already used: return it as is
);

-- ---------------------------------------------------------------------------
-- Request context. The commands set these transaction-local settings in
-- begin_command; helpers read them so they take one argument (contracts 1.5).
-- ---------------------------------------------------------------------------
create function private.setting_uuid(p_name text) returns uuid
language sql stable set search_path = ''
as $$
  select nullif(current_setting(p_name, true), '')::uuid
$$;

create function private.ctx_shop() returns uuid
language sql stable set search_path = ''
as $$ select private.setting_uuid('pixa.shop_id') $$;

create function private.ctx_branch() returns uuid
language sql stable set search_path = ''
as $$ select private.setting_uuid('pixa.branch_id') $$;

create function private.ctx_member() returns uuid
language sql stable set search_path = ''
as $$ select private.setting_uuid('pixa.member_id') $$;

-- The JWT claims PostgREST sets for the request (and the PGlite adapter, the
-- same way). Read directly, so nothing depends on which auth.* helpers the
-- server's auth schema has.
create function private.jwt_claims() returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

-- The authenticated user, as auth.uid() computes it.
create function private.auth_uid() returns uuid
language sql stable set search_path = ''
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    private.jwt_claims() ->> 'sub'
  )::uuid
$$;

-- ---------------------------------------------------------------------------
-- Input readers. Every endpoint reads its input through these, so the errors
-- are the same everywhere: validation_failed with { field, rule, expected? }.
-- Scalars are read as text first (D20).
-- ---------------------------------------------------------------------------
create function private.require_object(p jsonb, p_field text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    perform private.invalid(p_field, 'type', to_jsonb('object'::text));
  end if;
  return p;
end
$$;

-- Rejects unknown fields (contracts 1.2). At the top level the envelope
-- fields are always allowed.
create function private.check_fields(p jsonb, p_allowed text[], p_path text default '') returns void
language plpgsql immutable set search_path = ''
as $$
declare
  k text;
begin
  perform private.require_object(p, coalesce(nullif(rtrim(p_path, '.'), ''), 'p'));
  for k in select jsonb_object_keys(p) order by 1 loop
    if not (k = any (p_allowed))
       and not (p_path = '' and k in ('idempotency_key', 'shop_id', 'branch_id')) then
      perform private.invalid(p_path || k, 'unknown_field');
    end if;
  end loop;
end
$$;

-- Text: trimmed; '' counts as absent. Names <= 120, notes <= 500,
-- descriptions <= 2000 (contracts 1.13).
create function private.get_text(
  p jsonb, p_key text, p_required boolean, p_max int default 120, p_path text default ''
) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('string'::text));
  end if;
  t := btrim(p ->> p_key);
  if t = '' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  if char_length(t) > p_max then
    perform private.invalid(p_path || p_key, 'max_length', to_jsonb(p_max));
  end if;
  return t;
end
$$;

create function private.get_bool(p jsonb, p_key text, p_required boolean, p_path text default '')
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'boolean' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('boolean'::text));
  end if;
  return (p ->> p_key)::boolean;
end
$$;

create function private.get_int(
  p jsonb, p_key text, p_required boolean,
  p_min bigint default null, p_max bigint default null, p_path text default ''
) returns bigint
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  t text;
  n bigint;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  t := p ->> p_key;
  if jsonb_typeof(v) <> 'number' or t !~ '^-?[0-9]{1,18}$' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('integer'::text));
  end if;
  n := t::bigint;
  if p_min is not null and n < p_min then
    perform private.invalid(p_path || p_key, 'min', to_jsonb(p_min));
  end if;
  if p_max is not null and n > p_max then
    perform private.invalid(p_path || p_key, 'max', to_jsonb(p_max));
  end if;
  return n;
end
$$;

create function private.get_uuid(p jsonb, p_key text, p_required boolean, p_path text default '')
returns uuid
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  t := p ->> p_key;
  if jsonb_typeof(v) <> 'string'
     or t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('uuid'::text));
  end if;
  return t::uuid;
end
$$;

create function private.get_enum(
  p jsonb, p_key text, p_required boolean, p_allowed text[], p_path text default ''
) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' or not ((p ->> p_key) = any (p_allowed)) then
    perform private.invalid(p_path || p_key, 'one_of', to_jsonb(p_allowed));
  end if;
  return p ->> p_key;
end
$$;

-- ISO 8601 timestamp with an offset.
create function private.get_ts(p jsonb, p_key text, p_required boolean, p_path text default '')
returns timestamptz
language plpgsql stable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  t := p ->> p_key;
  if jsonb_typeof(v) <> 'string'
     or t !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}(:?\d{2})?)$' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('timestamp'::text));
  end if;
  begin
    return t::timestamptz;
  exception when others then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('timestamp'::text));
  end;
  return null;
end
$$;

-- ---------------------------------------------------------------------------
-- Formats (contracts 1.13)
-- ---------------------------------------------------------------------------

-- Luhn over 15 digits.
create function private.imei_valid(p_imei text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  s int := 0;
  d int;
  i int;
begin
  if p_imei is null or p_imei !~ '^[0-9]{15}$' then return false; end if;
  for i in 1..15 loop
    d := substr(p_imei, 16 - i, 1)::int;
    if i % 2 = 0 then
      d := d * 2;
      if d > 9 then d := d - 9; end if;
    end if;
    s := s + d;
  end loop;
  return s % 10 = 0;
end
$$;

create function private.validate_imei(p_imei text, p_field text default 'imei') returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if not private.imei_valid(p_imei) then
    perform private.raise('imei_invalid', jsonb_build_object('field', p_field));
  end if;
  return p_imei;
end
$$;

create function private.validate_vat_number(p_value text, p_field text default 'vat_number') returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null then return null; end if;
  if p_value !~ '^3[0-9]{13}3$' then
    perform private.raise('vat_number_invalid', jsonb_build_object('field', p_field));
  end if;
  return p_value;
end
$$;

create function private.validate_cr_number(p_value text, p_field text default 'cr_number') returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null then return null; end if;
  if p_value !~ '^[0-9]{10}$' then
    perform private.raise('cr_number_invalid', jsonb_build_object('field', p_field));
  end if;
  return p_value;
end
$$;

-- Saudi mobile. Stored as +9665XXXXXXXX; 05XXXXXXXX, 9665XXXXXXXX and
-- 5XXXXXXXX are accepted.
create function private.normalize_phone(p_value text, p_field text default 'phone') returns text
language plpgsql immutable set search_path = ''
as $$
declare
  t text;
begin
  if p_value is null then return null; end if;
  t := regexp_replace(p_value, '[\s-]', '', 'g');
  if t ~ '^\+9665[0-9]{8}$' then return t; end if;
  if t ~ '^9665[0-9]{8}$' then return '+' || t; end if;
  if t ~ '^05[0-9]{8}$' then return '+966' || substr(t, 2); end if;
  if t ~ '^5[0-9]{8}$' then return '+966' || t; end if;
  perform private.raise('phone_invalid', jsonb_build_object('field', p_field));
  return null;
end
$$;

create function private.validate_email(p_value text, p_field text default 'email') returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null then return null; end if;
  if char_length(p_value) > 254 or p_value !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.invalid(p_field, 'format');
  end if;
  return lower(p_value);
end
$$;

-- The national address: building number 4 digits, postal code 5 digits,
-- additional number 4 digits, short address 4 letters and 4 digits.
create function private.read_address(p jsonb, p_field text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  a jsonb;
  out jsonb := '{}'::jsonb;
  k text;
  t text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  perform private.check_fields(
    p,
    array['building_no', 'street', 'district', 'city', 'postal_code', 'additional_no', 'short_address'],
    p_field || '.'
  );
  a := p;
  foreach k in array array['building_no', 'street', 'district', 'city', 'postal_code'] loop
    t := private.get_text(a, k, false, 120, p_field || '.');
    if t is null then
      perform private.raise('national_address_invalid', jsonb_build_object('field', p_field || '.' || k));
    end if;
    out := out || jsonb_build_object(k, t);
  end loop;
  if out ->> 'building_no' !~ '^[0-9]{4}$' then
    perform private.raise('national_address_invalid', jsonb_build_object('field', p_field || '.building_no'));
  end if;
  if out ->> 'postal_code' !~ '^[0-9]{5}$' then
    perform private.raise('national_address_invalid', jsonb_build_object('field', p_field || '.postal_code'));
  end if;
  t := private.get_text(a, 'additional_no', false, 120, p_field || '.');
  if t is not null then
    if t !~ '^[0-9]{4}$' then
      perform private.raise('national_address_invalid', jsonb_build_object('field', p_field || '.additional_no'));
    end if;
    out := out || jsonb_build_object('additional_no', t);
  end if;
  t := private.get_text(a, 'short_address', false, 120, p_field || '.');
  if t is not null then
    t := upper(t);
    if t !~ '^[A-Z]{4}[0-9]{4}$' then
      perform private.raise('national_address_invalid', jsonb_build_object('field', p_field || '.short_address'));
    end if;
    out := out || jsonb_build_object('short_address', t);
  end if;
  return out;
end
$$;

-- ---------------------------------------------------------------------------
-- Money (contracts 1.7). Integer halalas, rates in basis points.
-- ---------------------------------------------------------------------------

-- round_half_up(a / b) = floor((2a + b) / (2b)), for a >= 0 and b > 0.
-- div() is exact integer division on numeric: no float, no overflow.
create function private.round_half_up(a numeric, b numeric) returns bigint
language plpgsql immutable strict set search_path = ''
as $$
begin
  if a < 0 or b <= 0 or a <> trunc(a) or b <> trunc(b) then
    raise exception using errcode = '22023', message = 'round_half_up needs integers a >= 0 and b > 0';
  end if;
  return div(2 * a + b, 2 * b)::bigint;
end
$$;

-- A percent discount: round_half_up(gross * bp / 10000).
create function private.percent_of(p_amount bigint, p_bp int) returns bigint
language sql immutable strict set search_path = ''
as $$ select private.round_half_up(p_amount::numeric * p_bp, 10000) $$;

-- The only place money is computed (contracts 1.7, invariant 8).
--
-- p_lines: [{ unit_price, qty, line_discount?, tax_category?, vat_rate_bp? }]
-- p_opts:  { prices_include_vat?: true, doc_discount?: 0, prepaid_amount?: 0 }
--
-- Per line: gross, line_discount, doc_discount (the document discount
-- allocated by largest remainder over gross - line_discount, ties by line
-- order), discount, amount = gross - discount, net, vat, total = net + vat.
-- Per category: taxable = sum(net), vat = round_half_up(taxable * rate).
-- Document: vat_adjustment = vat_total - sum(line vat), and
-- payable_rounding = sum(line totals) - total_with_vat = -vat_adjustment, so the
-- customer pays the line totals (the shelf prices after discount when prices
-- include VAT) and the shop carries the halala.
create function private.price_lines(p_lines jsonb, p_opts jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_incl boolean := coalesce(private.get_bool(p_opts, 'prices_include_vat', false), true);
  v_doc_discount bigint := coalesce(private.get_int(p_opts, 'doc_discount', false, 0), 0);
  v_prepaid bigint := coalesce(private.get_int(p_opts, 'prepaid_amount', false, 0), 0);
  v_n int;
  v_line jsonb;
  v_path text;
  i int;
  v_unit bigint[] := '{}';
  v_qty bigint[] := '{}';
  v_ldisc bigint[] := '{}';
  v_cat text[] := '{}';
  v_rate int[] := '{}';
  v_gross bigint[] := '{}';
  v_base bigint[] := '{}';
  v_alloc bigint[] := '{}';
  v_base_total bigint := 0;
  v_alloc_total bigint := 0;
  v_amount bigint;
  v_net bigint;
  v_vat bigint;
  v_out_lines jsonb := '[]'::jsonb;
  v_cats jsonb := '[]'::jsonb;
  v_gross_total bigint := 0;
  v_discount_total bigint := 0;
  v_net_total bigint := 0;
  v_vat_lines bigint := 0;
  v_vat_total bigint := 0;
  v_line_totals bigint := 0;
  v_total_with_vat bigint;
  v_payable_rounding bigint;
  r record;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    perform private.invalid('lines', 'type', to_jsonb('array'::text));
  end if;
  v_n := jsonb_array_length(p_lines);
  if v_n = 0 then
    perform private.raise('cart_empty');
  end if;

  for i in 1..v_n loop
    v_line := p_lines -> (i - 1);
    v_path := 'lines[' || (i - 1) || '].';
    perform private.require_object(v_line, rtrim(v_path, '.'));
    v_unit := v_unit || private.get_int(v_line, 'unit_price', true, 0, null, v_path);
    if v_unit[i] > 10000000 then
      perform private.raise('amount_out_of_range', jsonb_build_object('field', v_path || 'unit_price', 'max', 10000000));
    end if;
    v_qty := v_qty || private.get_int(v_line, 'qty', true, 1, 100000, v_path);
    v_ldisc := v_ldisc || coalesce(private.get_int(v_line, 'line_discount', false, 0, null, v_path), 0);
    v_cat := v_cat || coalesce(private.get_enum(v_line, 'tax_category', false, array['S', 'Z', 'E', 'O'], v_path), 'S');
    v_rate := v_rate || coalesce(
      private.get_int(v_line, 'vat_rate_bp', false, 0, 10000, v_path)::int,
      case when v_cat[i] = 'S' then 1500 else 0 end
    );
    if v_cat[i] <> 'S' and v_rate[i] <> 0 then
      perform private.invalid(v_path || 'vat_rate_bp', 'category_rate', to_jsonb(0));
    end if;
    v_gross := v_gross || (v_unit[i] * v_qty[i]);
    if v_ldisc[i] > v_gross[i] then
      perform private.raise('discount_invalid', jsonb_build_object('line', i, 'field', v_path || 'line_discount'));
    end if;
    v_base := v_base || (v_gross[i] - v_ldisc[i]);
    v_base_total := v_base_total + v_base[i];
  end loop;

  -- Document discount: largest remainder.
  if v_doc_discount > v_base_total then
    perform private.raise('discount_invalid', jsonb_build_object('field', 'doc_discount'));
  end if;
  for i in 1..v_n loop
    if v_base_total = 0 then
      v_alloc := v_alloc || 0::bigint;
    else
      v_alloc := v_alloc || div(v_doc_discount::numeric * v_base[i], v_base_total)::bigint;
    end if;
    v_alloc_total := v_alloc_total + v_alloc[i];
  end loop;
  if v_doc_discount - v_alloc_total > 0 then
    for r in
      select o.idx
        from generate_subscripts(v_base, 1) as o(idx)
       order by mod(v_doc_discount::numeric * v_base[o.idx], v_base_total) desc, o.idx
       limit (v_doc_discount - v_alloc_total)
    loop
      v_alloc[r.idx] := v_alloc[r.idx] + 1;
    end loop;
  end if;

  for i in 1..v_n loop
    v_amount := v_gross[i] - v_ldisc[i] - v_alloc[i];
    if v_incl then
      v_net := private.round_half_up(v_amount::numeric * 10000, 10000 + v_rate[i]);
      v_vat := v_amount - v_net;
    else
      v_net := v_amount;
      v_vat := private.round_half_up(v_net::numeric * v_rate[i], 10000);
    end if;
    v_gross_total := v_gross_total + v_gross[i];
    v_discount_total := v_discount_total + v_ldisc[i] + v_alloc[i];
    v_vat_lines := v_vat_lines + v_vat;
    v_line_totals := v_line_totals + v_net + v_vat;
    v_out_lines := v_out_lines || jsonb_build_array(jsonb_build_object(
      'line_no', i,
      'unit_price', v_unit[i],
      'qty', v_qty[i],
      'gross', v_gross[i],
      'line_discount', v_ldisc[i],
      'doc_discount', v_alloc[i],
      'discount', v_ldisc[i] + v_alloc[i],
      'amount', v_amount,
      'net', v_net,
      'vat', v_vat,
      'total', v_net + v_vat,
      'vat_rate_bp', v_rate[i],
      'tax_category', v_cat[i]
    ));
  end loop;

  for r in
    select l ->> 'tax_category' as cat, (l ->> 'vat_rate_bp')::int as rate, sum((l ->> 'net')::bigint) as taxable
      from jsonb_array_elements(v_out_lines) l
     group by 1, 2
     order by 1, 2
  loop
    v_vat := private.round_half_up(r.taxable * r.rate, 10000);
    v_net_total := v_net_total + r.taxable;
    v_vat_total := v_vat_total + v_vat;
    v_cats := v_cats || jsonb_build_array(jsonb_build_object(
      'tax_category', r.cat, 'vat_rate_bp', r.rate, 'taxable', r.taxable::bigint, 'vat', v_vat
    ));
  end loop;

  v_total_with_vat := v_net_total + v_vat_total;
  v_payable_rounding := v_line_totals - v_total_with_vat;
  if v_prepaid > v_total_with_vat + v_payable_rounding then
    perform private.invalid('prepaid_amount', 'max', to_jsonb(v_total_with_vat + v_payable_rounding));
  end if;

  return jsonb_build_object(
    'lines', v_out_lines,
    'categories', v_cats,
    'totals', jsonb_build_object(
      'gross', v_gross_total,
      'discount_total', v_discount_total,
      'net_total', v_net_total,
      'vat_lines_total', v_vat_lines,
      'vat_total', v_vat_total,
      'vat_adjustment', v_vat_total - v_vat_lines,
      'total_with_vat', v_total_with_vat,
      'payable_rounding', v_payable_rounding,
      'prepaid_amount', v_prepaid,
      'amount_due', v_total_with_vat - v_prepaid + v_payable_rounding
    )
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Append-only tables and issued documents (contracts 1.10, invariant 4).
-- ---------------------------------------------------------------------------
create function private.forbid_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if private.demo_resetting() then
    if tg_level = 'STATEMENT' then return null; end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception using
    errcode = 'P0001',
    message = 'document_immutable',
    detail = jsonb_build_object('table', tg_table_schema || '.' || tg_table_name, 'op', lower(tg_op))::text;
end
$$;

-- Attaches the triggers: no UPDATE, DELETE or TRUNCATE.
create function private.make_append_only(p_table regclass) returns void
language plpgsql set search_path = ''
as $$
begin
  execute format(
    'create trigger forbid_update_delete before update or delete on %s for each row execute function private.forbid_change()',
    p_table
  );
  execute format(
    'create trigger forbid_truncate before truncate on %s for each statement execute function private.forbid_change()',
    p_table
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Grants. Helpers the queries and row level security call as authenticated.
-- Everything else in private is reachable only from SECURITY DEFINER code.
-- ---------------------------------------------------------------------------
grant execute on function
  private.clock_now(),
  private.is_demo(),
  private.raise(text, jsonb),
  private.invalid(text, text, jsonb),
  private.ok(jsonb),
  private.setting_uuid(text),
  private.ctx_shop(),
  private.ctx_branch(),
  private.ctx_member(),
  private.jwt_claims(),
  private.auth_uid(),
  private.require_object(jsonb, text),
  private.check_fields(jsonb, text[], text),
  private.get_text(jsonb, text, boolean, int, text),
  private.get_bool(jsonb, text, boolean, text),
  private.get_int(jsonb, text, boolean, bigint, bigint, text),
  private.get_uuid(jsonb, text, boolean, text),
  private.get_enum(jsonb, text, boolean, text[], text),
  private.get_ts(jsonb, text, boolean, text),
  private.round_half_up(numeric, numeric),
  private.percent_of(bigint, int),
  private.price_lines(jsonb, jsonb)
to authenticated;
