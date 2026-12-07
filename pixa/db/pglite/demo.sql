-- The demo database (docs/contracts.md, the demo section; D21, D25). PGlite
-- only: the demo snapshot build (scripts/build-demo-db.ts) and
-- tests/db/demo.test.ts run this file after the migrations, then
-- private.demo_install(). It is not a migration and never reaches Supabase,
-- so production has no demo tools, no demo state and no way to act as
-- anyone but the JWT's subject.
--
-- There is no sign-in in the demo. Its five personas are five users with
-- fixed ids (private.demo_personas), each a member of the demo shop with
-- the built-in role of the same name. The PGlite adapter sends the active
-- persona's id as the subject: switching persona is the port's, not the
-- database's (contracts, the demo section).

-- ---------------------------------------------------------------------------
-- State. One row: the scenario, the demo's shop, and when the seed ran and
-- this copy was first opened (private.demo_boot). Clock time.
-- ---------------------------------------------------------------------------
create table private.demo_state (
  id boolean primary key default true check (id),
  scenario text check (scenario in ('standard', 'empty', 'busy')),
  shop_id uuid,
  seeded_at timestamptz,
  booted_at timestamptz,
  reset_at timestamptz
);
insert into private.demo_state default values;
alter table private.demo_state enable row level security;

-- Where the demo's 'reset' returns the clock to: 0, or the shift of the first
-- boot of a snapshot seeded earlier (D25).
alter table private.clock add column base_offset interval not null default interval '0';

-- ---------------------------------------------------------------------------
-- Personas
-- ---------------------------------------------------------------------------
-- The five, in the order the demo shows them. The app reads this list at
-- build time (scripts/build-demo-db.ts → DEMO_PERSONAS), so the subjects the
-- PGlite adapter sends are these, never a copy.
create function private.demo_personas() returns table (key text, user_id uuid)
language sql immutable set search_path = ''
as $$
  select v.key, v.user_id::uuid
    from (values
      (1, 'owner', 'de000000-0000-4000-8000-000000000001'),
      (2, 'manager', 'de000000-0000-4000-8000-000000000002'),
      (3, 'cashier', 'de000000-0000-4000-8000-000000000003'),
      (4, 'technician', 'de000000-0000-4000-8000-000000000004'),
      (5, 'accountant', 'de000000-0000-4000-8000-000000000005')
    ) as v (sort, key, user_id)
   order by v.sort
$$;

create function private.demo_persona_user(p_persona text) returns uuid
language sql immutable set search_path = ''
as $$
  select p.user_id from private.demo_personas() p where p.key = p_persona
$$;

-- The persona a user is, or null: the demo has no other users.
create function private.demo_persona_of(p_user uuid) returns text
language sql immutable set search_path = ''
as $$
  select p.key from private.demo_personas() p where p.user_id = p_user
$$;

-- Names and PINs are public: this is the demo.
create function private.demo_persona_defaults() returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'manager', jsonb_build_object('name', 'نورة', 'all_branches', true, 'pin', '2580'),
    'cashier', jsonb_build_object('name', 'فهد', 'all_branches', false, 'pin', null),
    'technician', jsonb_build_object('name', 'ماجد', 'all_branches', false, 'pin', null),
    'accountant', jsonb_build_object('name', 'ريم', 'all_branches', true, 'pin', null)
  )
$$;

-- The four staff personas join a shop of the owner persona. M0 has no
-- invitations yet (M8), so they are added directly. The ones that are not on
-- every branch work in the first one.
create function private.demo_add_personas(p_shop uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_persona text;
  v_def jsonb;
  v_member uuid;
  v_first uuid := (select b.id from app.branches b where b.shop_id = p_shop order by b.ordinal limit 1);
begin
  foreach v_persona in array array['manager', 'cashier', 'technician', 'accountant'] loop
    v_def := private.demo_persona_defaults() -> v_persona;
    insert into app.memberships (shop_id, user_id, role_id, display_name, all_branches)
    select p_shop, private.demo_persona_user(v_persona), r.id, v_def ->> 'name', (v_def ->> 'all_branches')::boolean
      from app.roles r
     where r.shop_id = p_shop and r.key = v_persona
    on conflict (shop_id, user_id) do nothing
    returning id into v_member;
    continue when v_member is null;
    if not (v_def ->> 'all_branches')::boolean then
      insert into app.membership_branches (membership_id, shop_id, branch_id) values (v_member, p_shop, v_first);
    end if;
    if v_def ->> 'pin' is not null then
      perform private.set_pin(v_member, v_def ->> 'pin');
    end if;
  end loop;
end
$$;

-- When the owner persona opens a shop (the seed, or the visitor in the
-- 'empty' scenario), the staff personas join it, and the first such shop is
-- the demo's. A trigger, so api.create_shop stays the server's.
create function private.demo_on_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.demo_add_personas(new.shop_id);
  update private.demo_state d set shop_id = coalesce(d.shop_id, new.shop_id) where d.id;
  return null;
end
$$;

create trigger demo_personas_join after insert on app.memberships
  for each row
  when (new.is_owner and new.user_id = 'de000000-0000-4000-8000-000000000001'::uuid)
  execute function private.demo_on_owner();

-- The demo's issuing units sign with the simulated ZATCA signer (contracts
-- 1.10).
create function private.demo_simulated_unit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.egs_status := 'simulated';
  return new;
end
$$;

create trigger demo_simulated_unit before insert on app.issuing_units
  for each row execute function private.demo_simulated_unit();

-- ---------------------------------------------------------------------------
-- The seed, through the commands. Scenarios:
--   standard  a shop in day 4 of its trial, with its five personas
--   busy      the same shop, opened 60 days ago and paying: two paid
--             subscription invoices, two add-ons kept after the trial
--   empty     no shop: the visitor signs up and creates one
-- Later modules add their data (devices, sales, repairs) to these scenarios.
-- ---------------------------------------------------------------------------

-- The seed's commands run as p_user: the claims PostgREST would set.
-- Transaction-local, like everything the adapter sets.
create function private.demo_act_as(p_user uuid, p_name text default null) returns void
language plpgsql set search_path = ''
as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user,
    'role', 'authenticated',
    'user_metadata', case when p_name is null then '{}'::jsonb else jsonb_build_object('name', p_name) end
  )::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
end
$$;

create function private.demo_seed(p_scenario text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_start timestamptz := private.clock_now();
  v_r jsonb;
  v_shop uuid;
  v_cashier_role uuid;
  v_invoice uuid;
  v_from timestamptz;
  v_to timestamptz;
  v_lines jsonb;
  v_address jsonb := jsonb_build_object(
    'building_no', '7284', 'street', 'شارع العليا العام', 'district', 'العليا', 'city', 'الرياض',
    'postal_code', '12214', 'additional_no', '3125', 'short_address', 'RAAB7284');
begin
  if p_scenario = 'empty' then
    return;
  end if;
  if p_scenario not in ('standard', 'busy') then
    raise exception using errcode = '22023', message = 'unknown demo scenario ' || p_scenario;
  end if;

  -- The shop opens 3 days ago (standard) or 60 days ago (busy).
  update private.clock c
     set frozen_at = v_start - case p_scenario when 'busy' then interval '60 days' else interval '3 days' end
   where c.id;
  perform private.demo_act_as(private.demo_persona_user('owner'), 'عبدالله');
  v_r := api.create_shop(jsonb_build_object(
    'idempotency_key', gen_random_uuid(),
    'trade_name', 'النخبة للجوالات',
    'legal_name', 'مؤسسة النخبة للاتصالات',
    'vat_registered', true,
    'vat_number', '310123456700003',
    'cr_number', '1010123456',
    'phone', '0551234567',
    'address', v_address,
    'branch', jsonb_build_object('name', 'فرع العليا', 'code', 'B01', 'address', v_address)
  ));
  v_shop := (v_r #>> '{data,shop_id}')::uuid;
  -- The staff personas joined with the owner (private.demo_on_owner).
  perform private.set_pin((v_r #>> '{data,member_id}')::uuid, '1357');

  v_r := api.update_settings(jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'shop_id', v_shop, 'section', 'receipt', 'version', 1,
    'values', jsonb_build_object('footer', 'شكرًا لتسوقكم من النخبة. الاستبدال خلال 7 أيام بالفاتورة.')));
  select r.id into v_cashier_role from app.roles r where r.shop_id = v_shop and r.key = 'cashier';
  v_r := api.create_role(jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'shop_id', v_shop, 'name', 'مشرف مبيعات',
    'copy_from_role_id', v_cashier_role,
    'permissions', jsonb_build_array(
      jsonb_build_object('key', 'pos.discount', 'mode', 'allow', 'limit', 1500),
      jsonb_build_object('key', 'sales.view_all', 'mode', 'allow'),
      jsonb_build_object('key', 'returns.create', 'mode', 'allow'))));

  if p_scenario = 'busy' then
    -- The trial ends; the owner keeps repairs and accounting, pays monthly,
    -- and renews once.
    v_lines := (
      select jsonb_agg(jsonb_build_object('key', a.key, 'quantity', 1, 'unit_price', a.price_monthly) order by a.sort)
        from app.addons a
       where a.key in ('base', 'repairs', 'accounting')
    );
    v_from := (select s.trial_ends_at from app.shop_subscription s where s.shop_id = v_shop);
    for i in 1 .. 2 loop
      v_to := v_from + interval '1 month';
      update private.clock c set frozen_at = v_from where c.id;
      v_invoice := private.create_subscription_invoice(v_shop, 'subscription', 'monthly', v_from, v_to, v_lines);
      perform private.apply_billing_event(jsonb_build_object(
        'event_id', 'demo_seed_' || i, 'provider', 'demo', 'type', 'payment_succeeded', 'shop_id', v_shop,
        'invoice_id', v_invoice, 'occurred_at', v_from));
      v_from := v_to;
    end loop;
    perform private.apply_billing_event(jsonb_build_object(
      'event_id', 'demo_seed_card', 'provider', 'demo', 'type', 'card_saved', 'shop_id', v_shop,
      'occurred_at', private.clock_now(),
      'card', jsonb_build_object('brand', 'mada', 'last4', '4242', 'token_ref', 'demo_card')));
  end if;

  -- The time runs again, from the moment the seed started.
  update private.clock c set frozen_at = null where c.id;
  update private.demo_state d set seeded_at = private.clock_now() where d.id;
end
$$;

-- Empties the demo database: every shop and everything that belongs to one,
-- the idempotency keys and PIXA's invoice series. Only inside a reset. The
-- ledgers are append-only, so the triggers that guard them are skipped for
-- this transaction (session_replication_role: the definer is PGlite's
-- superuser; this never runs on a server).
create function private.demo_wipe() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tables text;
begin
  if current_setting('pixa.demo_reset', true) is distinct from 'on' then
    raise exception using errcode = '55000', message = 'demo_wipe runs only inside a demo reset';
  end if;
  select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by c.relname)
    into v_tables
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'app'
     and c.relkind = 'r'
     and (c.relname = 'shops' or exists (
       select 1 from pg_catalog.pg_attribute a
        where a.attrelid = c.oid and a.attname = 'shop_id' and not a.attisdropped
     ));
  perform set_config('session_replication_role', 'replica', true);
  execute 'truncate ' || v_tables || ', private.idempotency cascade';
  perform set_config('session_replication_role', 'origin', true);
  update private.platform_series s set next_no = 1;
end
$$;

-- Builds the demo database: only on an empty database, only from the
-- snapshot build or a test. Not granted to any API role.
create function private.demo_install(p_scenario text default 'standard') returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from app.shops) then
    raise exception using errcode = '55000', message = 'demo_install needs an empty database';
  end if;
  update private.demo_state d
     set scenario = p_scenario, shop_id = null, seeded_at = null, booted_at = null, reset_at = null
   where d.id;
  update private.clock c set offset_by = interval '0', base_offset = interval '0', frozen_at = null where c.id;
  perform private.demo_seed(p_scenario);
  return (select to_jsonb(d) from private.demo_state d where d.id);
end
$$;

-- Called once by the PGlite leader each time it opens the database, as the
-- database owner, before switching to `authenticator`. The first time a copy
-- of the snapshot is opened, the clock moves back to the moment the seed ran,
-- so the demo starts where its data starts (the trial in its 4th day, today's
-- sales today) however old the build is. Later openings change nothing.
create function private.demo_boot() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_state private.demo_state;
  v_shift interval;
begin
  select * into v_state from private.demo_state d where d.id for update;
  if v_state.booted_at is null and v_state.seeded_at is not null then
    v_shift := v_state.seeded_at - private.clock_now();
    update private.clock c
       set offset_by = c.offset_by + v_shift, base_offset = c.base_offset + v_shift
     where c.id;
    update private.demo_state d set booted_at = private.clock_now() where d.id;
  end if;
  return jsonb_build_object('now', private.clock_now(), 'seeded_at', v_state.seeded_at);
end
$$;

-- ---------------------------------------------------------------------------
-- The tools' frame: one of the personas, the key in the nil scope (contracts
-- 1.4), and the demo's shop with the caller's membership in it. Any persona
-- may use them, with no feature, permission or subscription mode: they
-- change what the visitor sees, not the shop's business.
-- ---------------------------------------------------------------------------
create function private.demo_begin(p_command text, p jsonb) returns private.command_ctx
language plpgsql security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  ctx := private.begin_command(p_command, p, 'user');
  if ctx.replay is not null then
    return ctx;
  end if;
  if private.demo_persona_of(ctx.user_id) is null then
    perform private.raise('shop_not_member');
  end if;
  select d.shop_id into ctx.shop_id from private.demo_state d where d.id;
  select m.id into ctx.member_id from app.memberships m where m.shop_id = ctx.shop_id and m.user_id = ctx.user_id;
  perform set_config('pixa.shop_id', coalesce(ctx.shop_id::text, ''), true);
  perform set_config('pixa.member_id', coalesce(ctx.member_id::text, ''), true);
  return ctx;
end
$$;

-- ---------------------------------------------------------------------------
-- api.demo_reset · demo
-- ---------------------------------------------------------------------------
create function api.demo_reset(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_scenario text;
  v_state private.demo_state;
begin
  ctx := private.demo_begin('demo_reset', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.check_fields(p, array['scenario']);
  v_scenario := coalesce(private.get_enum(p, 'scenario', false, array['standard', 'empty', 'busy']), 'standard');

  perform set_config('pixa.demo_reset', 'on', true);
  perform private.demo_wipe();
  update private.demo_state d
     set scenario = v_scenario, shop_id = null, seeded_at = null, booted_at = null
   where d.id;
  update private.clock c set offset_by = interval '0', base_offset = interval '0', frozen_at = null where c.id;
  perform private.demo_seed(v_scenario);
  perform set_config('pixa.demo_reset', 'off', true);
  update private.demo_state d
     set reset_at = private.clock_now(), seeded_at = coalesce(d.seeded_at, private.clock_now()),
         booted_at = private.clock_now()
   where d.id
  returning * into v_state;

  -- The caller's old shop and membership are gone: the reset is recorded in
  -- the new demo shop (none in 'empty'), by the caller's persona there. The
  -- demo starts again as the owner: the port switches to that persona.
  ctx.shop_id := v_state.shop_id;
  ctx.member_id := (select m.id from app.memberships m where m.shop_id = v_state.shop_id and m.user_id = ctx.user_id);
  ctx.branch_id := null;
  return private.finish_command(
    ctx,
    jsonb_build_object('reset_at', v_state.reset_at, 'shop_id', v_state.shop_id, 'persona', 'owner'),
    jsonb_build_object('summary', 'demo_reset:' || v_scenario, 'entity_type', 'demo', 'after',
                       jsonb_build_object('scenario', v_scenario))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.demo_toggle_addon · demo. Sets the row's dates so that the requested
-- state holds at the current clock.
-- ---------------------------------------------------------------------------
create function private.demo_row_dates(
  p_state text, p_now timestamptz, p_trial_ends_at timestamptz, p_annual boolean
) returns jsonb
language sql stable set search_path = ''
as $$
  with t as (
    select case when p_trial_ends_at > p_now then p_now else p_trial_ends_at end as trial_capped,
           case when p_annual then interval '1 year' else interval '1 month' end as period
  )
  select case p_state
    when 'trialing' then jsonb_build_object(
      'status', 'trialing',
      'trial_ends_at', case when p_trial_ends_at > p_now then p_trial_ends_at else p_now + interval '14 days' end,
      'current_period_start', null, 'current_period_end', null, 'grace_ends_at', null)
    when 'active' then jsonb_build_object(
      'status', 'active', 'trial_ends_at', t.trial_capped,
      'current_period_start', p_now, 'current_period_end', p_now + t.period,
      'grace_ends_at', p_now + t.period + interval '7 days')
    when 'past_due' then jsonb_build_object(
      'status', 'past_due', 'trial_ends_at', t.trial_capped,
      'current_period_start', p_now - interval '1 day' - t.period, 'current_period_end', p_now - interval '1 day',
      'grace_ends_at', p_now + interval '6 days')
    when 'lapsed' then jsonb_build_object(
      'status', 'past_due', 'trial_ends_at', t.trial_capped,
      'current_period_start', p_now - interval '8 days' - t.period, 'current_period_end', p_now - interval '8 days',
      'grace_ends_at', p_now - interval '1 day')
    when 'canceled' then jsonb_build_object(
      'status', 'canceled', 'trial_ends_at', t.trial_capped,
      'current_period_start', null, 'current_period_end', null, 'grace_ends_at', null)
  end
  from t
$$;

create function api.demo_toggle_addon(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_key text;
  v_state text;
  v_quantity int;
  v_now timestamptz := private.clock_now();
  v_dates jsonb;
  v_sub app.shop_subscription;
  v_row app.shop_addons;
  v_used int;
  v_out jsonb;
begin
  ctx := private.demo_begin('demo_toggle_addon', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.check_fields(p, array['addon_key', 'state', 'quantity']);
  v_key := private.get_enum(p, 'addon_key', true,
    array['base', 'extra_branch', 'repairs', 'online_store', 'loyalty_marketing', 'accounting']);
  v_state := private.get_enum(p, 'state', true, array['trialing', 'active', 'past_due', 'lapsed', 'canceled']);
  v_quantity := private.get_int(p, 'quantity', false, 0, 100);
  if v_quantity is not null and v_key <> 'extra_branch' then
    perform private.invalid('quantity', 'unexpected');
  end if;
  if ctx.shop_id is null then
    perform private.raise('not_found', jsonb_build_object('entity', 'shop'));
  end if;

  select * into v_sub from app.shop_subscription s where s.shop_id = ctx.shop_id for update;
  if v_key = 'base' then
    v_dates := private.demo_row_dates(v_state, v_now, v_sub.trial_ends_at, v_sub.cycle = 'annual');
    update app.shop_subscription s
       set status = v_dates ->> 'status',
           trial_ends_at = (v_dates ->> 'trial_ends_at')::timestamptz,
           current_period_start = (v_dates ->> 'current_period_start')::timestamptz,
           current_period_end = (v_dates ->> 'current_period_end')::timestamptz,
           grace_ends_at = (v_dates ->> 'grace_ends_at')::timestamptz,
           cancel_at_period_end = false,
           trial_used = s.trial_used or v_state = 'trialing',
           version = s.version + 1,
           updated_at = v_now
     where s.shop_id = ctx.shop_id;
  else
    select * into v_row from app.shop_addons sa where sa.shop_id = ctx.shop_id and sa.addon_key = v_key for update;
    if v_key = 'extra_branch' then
      v_quantity := coalesce(v_quantity, nullif(v_row.quantity, 0), 1);
      select count(*) into v_used from app.branches b where b.shop_id = ctx.shop_id and b.active;
      if v_quantity < v_used - 1 then
        perform private.raise('addon_quantity_below_usage', jsonb_build_object('used', v_used));
      end if;
    else
      v_quantity := 1;
    end if;
    v_dates := private.demo_row_dates(v_state, v_now, v_row.trial_ends_at, v_sub.cycle = 'annual');
    insert into app.shop_addons as sa (
      shop_id, addon_key, status, quantity, trial_ends_at, current_period_start, current_period_end,
      grace_ends_at, trial_used
    ) values (
      ctx.shop_id, v_key, v_dates ->> 'status', v_quantity, (v_dates ->> 'trial_ends_at')::timestamptz,
      (v_dates ->> 'current_period_start')::timestamptz, (v_dates ->> 'current_period_end')::timestamptz,
      (v_dates ->> 'grace_ends_at')::timestamptz, v_state = 'trialing'
    )
    on conflict (shop_id, addon_key) do update
      set status = excluded.status,
          quantity = excluded.quantity,
          pending_quantity = null,
          trial_ends_at = excluded.trial_ends_at,
          current_period_start = excluded.current_period_start,
          current_period_end = excluded.current_period_end,
          grace_ends_at = excluded.grace_ends_at,
          cancel_at_period_end = false,
          trial_used = sa.trial_used or excluded.trial_used,
          version = sa.version + 1,
          updated_at = v_now;
  end if;

  v_out := jsonb_build_object(
    'features', (
      select jsonb_agg(jsonb_build_object('key', f.key, 'entitled', private.entitled(ctx.shop_id, f.key))
                       order by f.sort)
        from app.features f),
    'shop_mode', private.shop_mode(ctx.shop_id)
  );
  return private.finish_command(
    ctx, v_out,
    jsonb_build_object('summary', 'demo_toggle_addon:' || v_key || ':' || v_state,
                       'entity_type', 'addon', 'after', jsonb_build_object('addon_key', v_key, 'state', v_state,
                                                                           'quantity', v_quantity))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.demo_set_clock · demo
-- ---------------------------------------------------------------------------
create function api.demo_set_clock(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_action text;
  v_seconds bigint;
  v_at timestamptz;
  v_now timestamptz;
begin
  ctx := private.demo_begin('demo_set_clock', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.check_fields(p, array['action', 'seconds', 'at']);
  v_action := private.get_enum(p, 'action', true, array['advance', 'freeze', 'reset']);
  v_seconds := private.get_int(p, 'seconds', v_action = 'advance', 1, 31622400);
  v_at := private.get_ts(p, 'at', false);
  if v_seconds is not null and v_action <> 'advance' then
    perform private.invalid('seconds', 'unexpected');
  end if;
  if v_at is not null and v_action <> 'freeze' then
    perform private.invalid('at', 'unexpected');
  end if;

  if v_action = 'advance' then
    update private.clock c
       set offset_by = c.offset_by + make_interval(secs => v_seconds),
           frozen_at = c.frozen_at + make_interval(secs => v_seconds)
     where c.id;
  elsif v_action = 'freeze' then
    v_at := coalesce(v_at, private.clock_now());
    update private.clock c set frozen_at = v_at where c.id;
  else
    update private.clock c set offset_by = c.base_offset, frozen_at = null where c.id;
  end if;
  v_now := private.clock_now();

  return private.finish_command(
    ctx,
    jsonb_build_object('now', v_now),
    jsonb_build_object('summary', 'demo_set_clock:' || v_action, 'entity_type', 'clock',
                       'after', jsonb_build_object('now', v_now))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.demo_simulate_payment · demo. checkout_id is the pending invoice that
-- start_checkout returns (M8). Store orders arrive with M9; until then no
-- order_id can be found.
-- ---------------------------------------------------------------------------
create function api.demo_simulate_payment(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_invoice_id uuid;
  v_order_id uuid;
  v_outcome text;
  v_inv app.subscription_invoices;
  v_result jsonb;
begin
  ctx := private.demo_begin('demo_simulate_payment', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.check_fields(p, array['checkout_id', 'invoice_id', 'order_id', 'outcome']);
  v_outcome := private.get_enum(p, 'outcome', true, array['paid', 'failed']);
  if (p ? 'checkout_id')::int + (p ? 'invoice_id')::int + (p ? 'order_id')::int <> 1 then
    perform private.invalid('invoice_id', 'exactly_one', to_jsonb(array['checkout_id', 'invoice_id', 'order_id']));
  end if;
  v_invoice_id := coalesce(private.get_uuid(p, 'checkout_id', false), private.get_uuid(p, 'invoice_id', false));
  v_order_id := private.get_uuid(p, 'order_id', false);
  if v_order_id is not null then
    perform private.raise('not_found', jsonb_build_object('entity', 'order', 'id', v_order_id));
  end if;

  select * into v_inv from app.subscription_invoices i where i.id = v_invoice_id and i.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'invoice', 'id', v_invoice_id));
  end if;
  if not (v_inv.status = 'pending' or (v_inv.status = 'failed' and v_outcome = 'paid')) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'demo_simulate_payment', 'entity', 'invoice', 'state', v_inv.status));
  end if;

  v_result := private.apply_billing_event(jsonb_build_object(
    'event_id', 'demo_' || gen_random_uuid(),
    'provider', 'demo',
    'type', case v_outcome when 'paid' then 'payment_succeeded' else 'payment_failed' end,
    'shop_id', ctx.shop_id,
    'invoice_id', v_inv.id,
    'amount', v_inv.total,
    'occurred_at', private.clock_now()
  ));

  return private.finish_command(
    ctx,
    jsonb_build_object('applied', true, 'result', v_result),
    jsonb_build_object('summary', 'demo_simulate_payment:' || v_outcome, 'entity_type', 'subscription_invoice',
                       'entity_id', v_inv.id)
  );
end
$$;

grant execute on function
  api.demo_reset(jsonb),
  api.demo_toggle_addon(jsonb),
  api.demo_set_clock(jsonb),
  api.demo_simulate_payment(jsonb)
to authenticated;
