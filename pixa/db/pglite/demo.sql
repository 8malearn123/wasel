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
--   standard  a shop in day 4 of its trial, with its five personas, a paid
--             extra branch, M1's catalog and stock in its two branches, and
--             M2's shifts and sales on days 2 and 3 and today, today's
--             shifts still open
--   busy      the same shop, opened 60 days ago and paying: an extra branch
--             paid in the trial, two paid subscription invoices, three
--             add-ons kept after the trial; and a shift a day in each
--             branch in the last five days
--   empty     no shop: the visitor signs up and creates one
-- Later modules add their data (repairs, customers) to these scenarios.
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

-- One command of the seed, as a persona of the shop: its data. An error the
-- command returns instead of raising (a wrong PIN) stops the seed too.
create function private.demo_cmd(p_persona text, p_shop uuid, p_command text, p jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_r jsonb;
begin
  perform private.demo_act_as(private.demo_persona_user(p_persona));
  execute format('select api.%I($1)', p_command) into v_r
    using jsonb_build_object('idempotency_key', gen_random_uuid(), 'shop_id', p_shop) || p;
  if not v_r ? 'data' then
    raise exception 'demo seed: % returned %', p_command, v_r;
  end if;
  return v_r -> 'data';
end
$$;

-- The seed's clock, frozen at p_at (D25).
create function private.demo_at(p_at timestamptz) returns void
language sql set search_path = ''
as $$
  update private.clock c set frozen_at = p_at where c.id;
$$;

-- A time of a day in the shop's time zone: the seed's days follow the
-- shop's calendar, whatever the time of the build.
create function private.demo_local(p_shop uuid, p_day date, p_time time) returns timestamptz
language sql stable set search_path = ''
as $$
  select (p_day + p_time) at time zone s.timezone from app.shops s where s.id = p_shop
$$;

create function private.demo_at(p_shop uuid, p_day date, p_time time) returns void
language sql set search_path = ''
as $$
  select private.demo_at(private.demo_local(p_shop, p_day, p_time));
$$;

-- A valid IMEI for the demo: the TAC, a 6-digit serial, the Luhn digit
-- (D30).
create function private.demo_imei(p_tac text, p_serial int) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_body text := p_tac || lpad(p_serial::text, 6, '0');
  v_sum int := 0;
  v_d int;
begin
  for i in 1 .. 14 loop
    v_d := substr(v_body, 15 - i, 1)::int;
    if i % 2 = 1 then
      v_d := v_d * 2;
      if v_d > 9 then
        v_d := v_d - 9;
      end if;
    end if;
    v_sum := v_sum + v_d;
  end loop;
  return v_body || ((10 - v_sum % 10) % 10)::text;
end
$$;

-- n new devices of a TAC, scanned: [{ imei1, imei2 (dual SIM), condition }].
create function private.demo_devices(p_tac text, p_from int, p_n int, p_dual boolean default false) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_agg(
           jsonb_build_object('imei1', private.demo_imei(p_tac, p_from + 2 * i), 'condition', 'new')
           || case when p_dual then jsonb_build_object('imei2', private.demo_imei(p_tac, p_from + 2 * i + 1))
                   else '{}'::jsonb end
           order by i)
    from generate_series(0, p_n - 1) as i
$$;

-- ---------------------------------------------------------------------------
-- M2's seed helpers. A sale is made as the till makes it: the cart priced
-- (price_cart), then complete_sale paid to the halala. A drawer is counted
-- as its cashier would: the card slips as expected, the cash as told.
-- ---------------------------------------------------------------------------

-- A branch of the shop, by its code.
create function private.demo_branch(p_shop uuid, p_code text) returns uuid
language sql stable set search_path = ''
as $$
  select b.id from app.branches b where b.shop_id = p_shop and b.code = p_code
$$;

-- A branch's drawer, by its name.
create function private.demo_register(p_shop uuid, p_branch text, p_name text default 'الدرج 1') returns uuid
language sql stable set search_path = ''
as $$
  select r.id from app.registers r
   where r.shop_id = p_shop and r.branch_id = private.demo_branch(p_shop, p_branch) and r.name = p_name
$$;

-- A LineDiscount (1.13).
create function private.demo_discount(p_kind text, p_value int, p_reason text default null) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('kind', p_kind, 'value', p_value, 'reason', p_reason))
$$;

-- A cart line: a variant by its SKU (a new device by its model: the till
-- picks the oldest one in the branch).
create function private.demo_line(p_shop uuid, p_sku text, p_qty int default 1, p_discount jsonb default null)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('variant_id', v.id, 'qty', p_qty, 'discount', p_discount))
    from app.variants v
   where v.shop_id = p_shop and v.sku = p_sku
$$;

-- A cart line for a used device: by its IMEI.
create function private.demo_unit_line(p_shop uuid, p_imei text) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('unit_id', u.id, 'qty', 1)
    from app.device_units u
   where u.shop_id = p_shop and u.imei1 = p_imei
$$;

-- Tenders. Without an amount, the tender takes what is left of the amount
-- due (private.demo_sale); cash may say what the customer handed over.
create function private.demo_card(p_amount bigint default null, p_network text default 'mada') returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('tender', 'card', 'card_network', p_network, 'amount', p_amount))
$$;

create function private.demo_cash(p_tendered bigint default null, p_amount bigint default null) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('tender', 'cash', 'tendered', p_tendered, 'amount', p_amount))
$$;

-- A shift opened on the branch's first drawer, with the float counted: its
-- id.
create function private.demo_open(p_persona text, p_shop uuid, p_branch text, p_float bigint, p_note text default null)
returns uuid
language sql security definer set search_path = ''
as $$
  select (private.demo_cmd(p_persona, p_shop, 'open_shift', jsonb_strip_nulls(jsonb_build_object(
            'branch_id', private.demo_branch(p_shop, p_branch), 'register_id', private.demo_register(p_shop, p_branch),
            'opening_counted', p_float, 'note', p_note))) ->> 'shift_id')::uuid
$$;

-- One sale at the branch's first drawer. p_extra: doc_discount, approval.
create function private.demo_sale(
  p_persona text, p_shop uuid, p_branch text, p_lines jsonb, p_payments jsonb, p_extra jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_branch uuid := private.demo_branch(p_shop, p_branch);
  v_due bigint;
  v_rest bigint;
begin
  perform private.demo_act_as(private.demo_persona_user(p_persona));
  v_due := (api.price_cart(jsonb_build_object('shop_id', p_shop, 'branch_id', v_branch, 'lines', p_lines)
                           || (p_extra - 'approval')) #>> '{data,totals,amount_due}')::bigint;
  v_rest := v_due - (select coalesce(sum((x ->> 'amount')::bigint), 0) from jsonb_array_elements(p_payments) x);
  return private.demo_cmd(p_persona, p_shop, 'complete_sale', jsonb_build_object(
    'branch_id', v_branch,
    'register_id', private.demo_register(p_shop, p_branch),
    'lines', p_lines,
    'payments', (select jsonb_agg(case when t.x ? 'amount' then t.x else t.x || jsonb_build_object('amount', v_rest) end
                                  order by t.n)
                   from jsonb_array_elements(p_payments) with ordinality as t(x, n)),
    'invoice', jsonb_build_object('subtype', 'simplified'),
    'expected_amount_due', v_due) || p_extra);
end
$$;

-- Cash paid out of a shift's drawer.
create function private.demo_paid_out(p_persona text, p_shop uuid, p_shift uuid, p_amount bigint, p_reason text)
returns void
language sql security definer set search_path = ''
as $$
  select private.demo_cmd(p_persona, p_shop, 'record_cash_movement', jsonb_build_object(
    'branch_id', s.branch_id, 'shift_id', s.id, 'type', 'paid_out', 'amount', p_amount, 'reason', p_reason))
    from app.shifts s
   where s.id = p_shift;
$$;

-- The drawer counted: every tender as expected, the cash p_short below.
create function private.demo_count(p_persona text, p_shop uuid, p_shift uuid, p_short bigint default 0) returns void
language sql security definer set search_path = ''
as $$
  select private.demo_cmd(p_persona, p_shop, 'submit_shift_count', jsonb_build_object(
    'branch_id', s.branch_id, 'shift_id', s.id,
    'counts', (select jsonb_agg(jsonb_build_object(
                        'tender', t.e ->> 'tender',
                        'counted', (t.e ->> 'expected')::bigint - case when t.e ->> 'tender' = 'cash' then p_short else 0 end)
                      order by t.n)
                 from jsonb_array_elements(private.shift_totals(s.id)) with ordinality as t(e, n))))
    from app.shifts s
   where s.id = p_shift;
$$;

-- The shift closed, keeping p_float in the drawer and the rest to the safe.
create function private.demo_close(p_persona text, p_shop uuid, p_shift uuid, p_float bigint, p_note text default null)
returns void
language sql security definer set search_path = ''
as $$
  select private.demo_cmd(p_persona, p_shop, 'close_shift', jsonb_strip_nulls(jsonb_build_object(
    'branch_id', s.branch_id, 'shift_id', s.id, 'float_kept', p_float, 'note', p_note)))
    from app.shifts s
   where s.id = p_shift;
$$;

-- ---------------------------------------------------------------------------
-- M2's days (contracts, the demo section), on the shop's calendar: p_day is
-- a date in its time zone, and each runs in the afternoon and evening,
-- after M1's steps of that day.
-- ---------------------------------------------------------------------------

-- Day 2: B01's first shift. The owner adds a second drawer for busy hours.
-- فهد opens the first with the owner's float (nothing was expected: the
-- drawer's first shift), sells an iPhone with its case and screen protector
-- (a round price, by card and cash), chargers for cash, and a Galaxy at a
-- competitor's price, over his 5%: نورة approves it with her PIN. He pays
-- for the shop's water and coffee from the drawer, نورة sells at it too,
-- and he counts and closes, keeping the float.
create function private.demo_seed_day2_sales(p_shop uuid, p_day date) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_shift uuid;
  v_pin jsonb := jsonb_build_object(
    'approver_member_id', (select m.id from app.memberships m
                            where m.shop_id = p_shop and m.user_id = private.demo_persona_user('manager')),
    'pin', '2580');
begin
  perform private.demo_at(p_shop, p_day, '13:30');
  perform private.demo_cmd('owner', p_shop, 'save_register', jsonb_build_object(
    'branch_id', private.demo_branch(p_shop, 'B01'), 'name', 'الدرج 2'));
  perform private.demo_at(p_shop, p_day, '14:00');
  v_shift := private.demo_open('cashier', p_shop, 'B01', 50000, 'عهدة الدرج من المالك');
  perform private.demo_at(p_shop, p_day, '15:00');
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'IP15-128-BK'), private.demo_line(p_shop, 'ACC-CASE15'),
                      private.demo_line(p_shop, 'ACC-GLASS')),
    jsonb_build_array(private.demo_card(300000), private.demo_cash(60000)),
    jsonb_build_object('doc_discount', private.demo_discount('amount', 2700, 'سعر الباقة')));
  perform private.demo_at(p_shop, p_day, '16:30');
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'ACC-CHG20', 2), private.demo_line(p_shop, 'ACC-USBC1')),
    jsonb_build_array(private.demo_cash(20000)));
  perform private.demo_at(p_shop, p_day, '18:00');
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'S24-256-BK', 1, private.demo_discount('amount', 20000, 'مطابقة سعر منافس'))),
    jsonb_build_array(private.demo_card()),
    jsonb_build_object('approval', v_pin));
  perform private.demo_at(p_shop, p_day, '19:00');
  perform private.demo_paid_out('cashier', p_shop, v_shift, 3000, 'ماء وقهوة للمحل');
  perform private.demo_at(p_shop, p_day, '20:30');
  perform private.demo_sale('manager', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'A55-128-NV'), private.demo_line(p_shop, 'ACC-EAR')),
    jsonb_build_array(private.demo_card(100000, 'visa'), private.demo_cash(55000)));
  perform private.demo_at(p_shop, p_day, '22:30');
  perform private.demo_count('cashier', p_shop, v_shift);
  perform private.demo_close('cashier', p_shop, v_shift, 50000);
end
$$;

-- Day 3: both branches. In B02, نورة opens its drawer's first shift, sells
-- an iPhone and a case (cash and card), and screen protectors with 10% off,
-- counts and closes. In B01, فهد sells a Pro Max by card, a used iPhone 13
-- by its IMEI for cash, and cases with his own 5%, and pays the courier;
-- his count is 10 riyals short, نورة asks for a recount, it is short again,
-- and she closes his shift.
create function private.demo_seed_day3_sales(p_shop uuid, p_day date) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_b01 uuid;
  v_b02 uuid;
begin
  perform private.demo_at(p_shop, p_day, '13:30');
  v_b01 := private.demo_open('cashier', p_shop, 'B01', 50000);
  perform private.demo_at(p_shop, p_day, '14:00');
  v_b02 := private.demo_open('manager', p_shop, 'B02', 30000, 'عهدة الدرج من المالك');
  perform private.demo_at(p_shop, p_day, '15:00');
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'IP15PM-256-NT')),
    jsonb_build_array(private.demo_card()));
  perform private.demo_at(p_shop, p_day, '16:00');
  perform private.demo_sale('manager', p_shop, 'B02',
    jsonb_build_array(private.demo_line(p_shop, 'IP15-128-BK'), private.demo_line(p_shop, 'ACC-CASE15')),
    jsonb_build_array(private.demo_cash(null, 100000), private.demo_card()));
  perform private.demo_at(p_shop, p_day, '17:30');
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_unit_line(p_shop, private.demo_imei('35332811', 731000))),
    jsonb_build_array(private.demo_cash(190000)));
  perform private.demo_at(p_shop, p_day, '18:30');
  perform private.demo_sale('manager', p_shop, 'B02',
    jsonb_build_array(private.demo_line(p_shop, 'ACC-GLASS', 3), private.demo_line(p_shop, 'ACC-CHG20')),
    jsonb_build_array(private.demo_card()),
    jsonb_build_object('doc_discount', private.demo_discount('percent', 1000, 'عرض الإكسسوارات')));
  perform private.demo_at(p_shop, p_day, '19:30');
  perform private.demo_paid_out('cashier', p_shop, v_b01, 15000, 'أجرة توصيل شحنة الموزع');
  perform private.demo_at(p_shop, p_day, '20:30');
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'ACC-CASE15', 2), private.demo_line(p_shop, 'ACC-EAR')),
    jsonb_build_array(private.demo_cash(14000)),
    jsonb_build_object('doc_discount', private.demo_discount('percent', 500)));
  perform private.demo_at(p_shop, p_day, '21:30');
  perform private.demo_count('manager', p_shop, v_b02);
  perform private.demo_close('manager', p_shop, v_b02, 30000);
  perform private.demo_at(p_shop, p_day, '22:00');
  perform private.demo_count('cashier', p_shop, v_b01, 1000);
  perform private.demo_at(p_shop, p_day, '22:10');
  perform private.demo_cmd('manager', p_shop, 'request_shift_recount', jsonb_build_object(
    'branch_id', private.demo_branch(p_shop, 'B01'), 'shift_id', v_b01, 'reason', 'العد ناقص 10 ريال، أعد العد'));
  perform private.demo_at(p_shop, p_day, '22:20');
  perform private.demo_count('cashier', p_shop, v_b01, 1000);
  perform private.demo_at(p_shop, p_day, '22:30');
  perform private.demo_close('manager', p_shop, v_b01, 50000, 'نقص 10 ريال بعد إعادة العد، نُبّه الكاشير');
end
$$;

-- The busy shop's last p_days days, before today in the shop's time zone:
-- a shift a day in each branch, counted and closed. فهد sells accessories
-- in B01 every day and a phone every other day (by card and cash); نورة
-- sells accessories in B02.
create function private.demo_seed_recent_days(p_shop uuid, p_now timestamptz, p_days int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (select (p_now at time zone s.timezone)::date from app.shops s where s.id = p_shop);
  v_phones text[] := array['A55-128-NV', 'S24-256-BK', 'IP15-256-BL'];
  v_day date;
  v_b01 uuid;
  v_b02 uuid;
begin
  for i in reverse p_days .. 1 loop
    v_day := v_today - i;
    perform private.demo_at(p_shop, v_day, '10:00');
    v_b01 := private.demo_open('cashier', p_shop, 'B01', 50000);
    perform private.demo_at(p_shop, v_day, '10:30');
    v_b02 := private.demo_open('manager', p_shop, 'B02', 30000);
    perform private.demo_at(p_shop, v_day, '13:00');
    perform private.demo_sale('cashier', p_shop, 'B01',
      jsonb_build_array(private.demo_line(p_shop, 'ACC-CHG20'), private.demo_line(p_shop, 'ACC-USBC1')),
      jsonb_build_array(private.demo_cash(20000)));
    perform private.demo_at(p_shop, v_day, '16:00');
    perform private.demo_sale('manager', p_shop, 'B02',
      jsonb_build_array(private.demo_line(p_shop, 'ACC-GLASS', 2), private.demo_line(p_shop, 'ACC-CASE15')),
      jsonb_build_array(private.demo_card()));
    perform private.demo_at(p_shop, v_day, '18:00');
    perform private.demo_sale('cashier', p_shop, 'B01',
      jsonb_build_array(private.demo_line(p_shop, 'ACC-CASE15'), private.demo_line(p_shop, 'ACC-GLASS')),
      jsonb_build_array(private.demo_card(null, 'visa')));
    if i % 2 = 1 then
      perform private.demo_at(p_shop, v_day, '20:00');
      perform private.demo_sale('cashier', p_shop, 'B01',
        jsonb_build_array(private.demo_line(p_shop, v_phones[(i + 1) / 2])),
        jsonb_build_array(private.demo_card(100000), private.demo_cash()));
    end if;
    perform private.demo_at(p_shop, v_day, '22:00');
    perform private.demo_count('manager', p_shop, v_b02);
    perform private.demo_close('manager', p_shop, v_b02, 30000);
    perform private.demo_at(p_shop, v_day, '22:30');
    perform private.demo_count('cashier', p_shop, v_b01);
    perform private.demo_close('cashier', p_shop, v_b01, 50000);
  end loop;
end
$$;

-- Today: both branches' first drawers open, their shifts still open. فهد
-- sells a Galaxy by card and cables for cash, parks a cart for a customer
-- who will be back, and sells an iPhone with 3% off by card and cash; نورة
-- sells B02's last Galaxy A55. All of it within today's date in the shop's
-- time zone, in the last hours before p_now.
create function private.demo_seed_today(p_shop uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tz text := (select s.timezone from app.shops s where s.id = p_shop);
  v_from timestamptz;
  v_span interval;
begin
  v_from := greatest(p_now - interval '150 minutes', date_trunc('day', p_now at time zone v_tz) at time zone v_tz);
  v_span := p_now - v_from;
  perform private.demo_at(v_from + v_span * 0.1);
  perform private.demo_open('cashier', p_shop, 'B01', 50000);
  perform private.demo_at(v_from + v_span * 0.2);
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'S24-512-VT')),
    jsonb_build_array(private.demo_card()));
  perform private.demo_at(v_from + v_span * 0.3);
  perform private.demo_open('manager', p_shop, 'B02', 30000);
  perform private.demo_at(v_from + v_span * 0.4);
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'ACC-USBC1', 2), private.demo_line(p_shop, 'ACC-CHG20')),
    jsonb_build_array(private.demo_cash(15000)));
  perform private.demo_at(v_from + v_span * 0.55);
  perform private.demo_sale('manager', p_shop, 'B02',
    jsonb_build_array(private.demo_line(p_shop, 'A55-128-NV')),
    jsonb_build_array(private.demo_cash(null, 49900), private.demo_card()));
  perform private.demo_at(v_from + v_span * 0.7);
  perform private.demo_cmd('cashier', p_shop, 'park_cart', jsonb_build_object(
    'branch_id', private.demo_branch(p_shop, 'B01'), 'label', 'زبون يعود بعد قليل',
    'lines', jsonb_build_array(private.demo_line(p_shop, 'IP15-256-BL'), private.demo_line(p_shop, 'ACC-CASE15'))));
  perform private.demo_at(v_from + v_span * 0.85);
  perform private.demo_sale('cashier', p_shop, 'B01',
    jsonb_build_array(private.demo_line(p_shop, 'IP15-128-BK', 1, private.demo_discount('percent', 300)),
                      private.demo_line(p_shop, 'ACC-GLASS')),
    jsonb_build_array(private.demo_card(300000), private.demo_cash(50000)));
end
$$;

-- M1's seed and M2's first days (contracts, M1 and the demo section), in
-- the shop's first three days on its calendar (day 1 is the day it opened,
-- from 9:00 or its opening if later), as the personas whose roles allow
-- each step:
--   day 1  the owner pays for an extra branch and opens «فرع الملز» (B02;
--          directly, until create_branch arrives with M6); the manager
--          files the catalog: iPhone and Galaxy phones, accessories, parts;
--          the owner imports the opening stock of accessories and parts
--          (GR-000001)
--   day 2  the manager receives scanned phones into B01 (GR-000002); the
--          cashier buys two used iPhones with the manager's PIN (GR-000003);
--          B01's first shift (private.demo_seed_day2_sales)
--   day 3  the manager receives phones and accessories into B02
--          (GR-000004), writes off two broken screen protectors (ADJ-000001)
--          and marks a Galaxy faulty in B02 (ADJ-000002); a shift in each
--          branch (private.demo_seed_day3_sales); after closing, the cashier
--          counts B01's accessories blind (ST-000001), and the manager
--          applies the missing case (ADJ-000003)
create function private.demo_seed_first_days(p_shop uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_opened timestamptz := private.clock_now();
  v_day1 date := (select (v_opened at time zone s.timezone)::date from app.shops s where s.id = p_shop);
  v_open timestamptz := greatest(v_opened, private.demo_local(p_shop, v_day1, '09:00'));
  v_b01 uuid := (select b.id from app.branches b where b.shop_id = p_shop and b.code = 'B01');
  v_b02 uuid;
  v_manager uuid := (select m.id from app.memberships m
                      where m.shop_id = p_shop and m.user_id = private.demo_persona_user('manager'));
  v_invoice uuid;
  v_phones uuid;
  v_apple uuid;
  v_samsung uuid;
  v_accessories uuid;
  v_parts uuid;
  v_ip15 jsonb;
  v_pro jsonb;
  v_ip13 jsonb;
  v_s24 jsonb;
  v_a55 jsonb;
  v_stocktake uuid;
  v_unit uuid;
  r record;
begin
  -- Day 1: the second branch. An extra branch is not in the trial: paid.
  perform private.demo_at(v_open + interval '30 minutes');
  v_invoice := private.create_subscription_invoice(
    p_shop, 'addon', 'monthly', private.clock_now(), private.clock_now() + interval '1 month',
    (select jsonb_build_array(jsonb_build_object('key', a.key, 'quantity', 1, 'unit_price', a.price_monthly))
       from app.addons a where a.key = 'extra_branch'));
  perform private.apply_billing_event(jsonb_build_object(
    'event_id', 'demo_seed_extra_branch', 'provider', 'demo', 'type', 'payment_succeeded', 'shop_id', p_shop,
    'invoice_id', v_invoice, 'occurred_at', private.clock_now()));
  insert into app.branches (shop_id, name, code, ordinal, address)
  values (p_shop, 'فرع الملز', 'B02', 2, jsonb_build_object(
    'building_no', '3519', 'street', 'شارع صلاح الدين الأيوبي', 'district', 'الملز', 'city', 'الرياض',
    'postal_code', '12836', 'additional_no', '7742', 'short_address', 'RMAA3519'))
  returning id into v_b02;
  insert into app.issuing_units (shop_id, branch_id, code) values (p_shop, v_b02, 'B02');
  insert into app.registers (shop_id, branch_id, name) values (p_shop, v_b02, 'الدرج 1');

  -- Day 1: the catalog, by the manager.
  perform private.demo_at(v_open + interval '1 hour');
  v_phones := private.demo_cmd('manager', p_shop, 'save_category', jsonb_build_object('name', 'جوالات')) ->> 'category_id';
  v_apple := private.demo_cmd('manager', p_shop, 'save_category',
    jsonb_build_object('name', 'آيفون', 'parent_id', v_phones)) ->> 'category_id';
  v_samsung := private.demo_cmd('manager', p_shop, 'save_category',
    jsonb_build_object('name', 'سامسونج', 'parent_id', v_phones)) ->> 'category_id';
  v_accessories := private.demo_cmd('manager', p_shop, 'save_category', jsonb_build_object('name', 'إكسسوارات')) ->> 'category_id';
  v_parts := private.demo_cmd('manager', p_shop, 'save_category', jsonb_build_object('name', 'قطع غيار')) ->> 'category_id';

  v_ip15 := private.demo_cmd('manager', p_shop, 'create_product', jsonb_build_object(
    'kind', 'device', 'name', 'iPhone 15', 'brand', 'Apple', 'category_id', v_apple, 'tracking', 'serialized',
    'warranty_months', 12, 'tac_codes', jsonb_build_array('35693803'),
    'variants', jsonb_build_array(
      jsonb_build_object('storage', '128GB', 'color', 'أسود', 'identity', 'imei', 'price', 349900,
                         'sku', 'IP15-128-BK', 'reorder_point', 2),
      jsonb_build_object('storage', '256GB', 'color', 'أزرق', 'identity', 'imei', 'price', 399900,
                         'sku', 'IP15-256-BL')))) -> 'variant_ids';
  v_pro := private.demo_cmd('manager', p_shop, 'create_product', jsonb_build_object(
    'kind', 'device', 'name', 'iPhone 15 Pro Max', 'brand', 'Apple', 'category_id', v_apple, 'tracking', 'serialized',
    'warranty_months', 12, 'tac_codes', jsonb_build_array('35491124'),
    'variants', jsonb_build_array(
      jsonb_build_object('storage', '256GB', 'color', 'تيتانيوم طبيعي', 'identity', 'imei', 'price', 529900,
                         'sku', 'IP15PM-256-NT'),
      jsonb_build_object('storage', '512GB', 'color', 'تيتانيوم أسود', 'identity', 'imei', 'price', 619900,
                         'sku', 'IP15PM-512-BK')))) -> 'variant_ids';
  v_ip13 := private.demo_cmd('manager', p_shop, 'create_product', jsonb_build_object(
    'kind', 'device', 'name', 'iPhone 13', 'brand', 'Apple', 'category_id', v_apple, 'tracking', 'serialized',
    'warranty_months', 3, 'tac_codes', jsonb_build_array('35332811'),
    'variants', jsonb_build_array(
      jsonb_build_object('storage', '128GB', 'color', 'أبيض', 'identity', 'imei', 'price', 219900,
                         'sku', 'IP13-128-WH')))) -> 'variant_ids';
  v_s24 := private.demo_cmd('manager', p_shop, 'create_product', jsonb_build_object(
    'kind', 'device', 'name', 'Galaxy S24', 'brand', 'Samsung', 'category_id', v_samsung, 'tracking', 'serialized',
    'warranty_months', 24, 'tac_codes', jsonb_build_array('35260528'),
    'variants', jsonb_build_array(
      jsonb_build_object('storage', '256GB', 'color', 'أسود', 'identity', 'imei_dual', 'price', 329900,
                         'sku', 'S24-256-BK', 'reorder_point', 1),
      jsonb_build_object('storage', '512GB', 'color', 'بنفسجي', 'identity', 'imei_dual', 'price', 379900,
                         'sku', 'S24-512-VT')))) -> 'variant_ids';
  v_a55 := private.demo_cmd('manager', p_shop, 'create_product', jsonb_build_object(
    'kind', 'device', 'name', 'Galaxy A55', 'brand', 'Samsung', 'category_id', v_samsung, 'tracking', 'serialized',
    'warranty_months', 24, 'tac_codes', jsonb_build_array('35880741'),
    'variants', jsonb_build_array(
      jsonb_build_object('storage', '128GB', 'color', 'كحلي', 'identity', 'imei_dual', 'price', 149900,
                         'sku', 'A55-128-NV')))) -> 'variant_ids';
  for r in
    select * from (values
      (1, 'accessory', 'شاحن أبل 20 واط', 'Apple', 'ACC-CHG20', '6281101000016', 7900, 10, 'quantity'),
      (2, 'accessory', 'كفر شفاف iPhone 15', null, 'ACC-CASE15', '6281101000023', 4900, 10, 'quantity'),
      (3, 'accessory', 'لاصقة شاشة زجاج', null, 'ACC-GLASS', '6281101000030', 2900, 20, 'quantity'),
      (4, 'accessory', 'كيبل USB-C بطول متر', null, 'ACC-USBC1', '6281101000047', 2500, null, 'quantity'),
      (5, 'accessory', 'سماعات سلكية USB-C', null, 'ACC-EAR', '6281101000054', 3900, null, 'quantity'),
      (6, 'part', 'شاشة iPhone 13 أصلية', 'Apple', 'PRT-SCR13', null, 65000, null, 'serialized'),
      (7, 'part', 'بطارية Galaxy A54', 'Samsung', 'PRT-BATA54', null, 12000, 2, 'quantity'),
      (8, 'part', 'منفذ شحن Type-C', null, 'PRT-PORTC', null, 3500, null, 'quantity')
    ) as x (sort, kind, name, brand, sku, barcode, price, reorder_point, tracking)
    order by x.sort
  loop
    perform private.demo_cmd('manager', p_shop, 'create_product', jsonb_build_object(
      'kind', r.kind, 'name', r.name, 'brand', r.brand, 'tracking', r.tracking,
      'category_id', case r.kind when 'part' then v_parts else v_accessories end,
      'variants', jsonb_build_array(jsonb_build_object(
        'identity', case r.tracking when 'serialized' then 'serial' else 'none' end, 'price', r.price,
        'sku', r.sku, 'barcode', r.barcode, 'reorder_point', r.reorder_point))));
  end loop;

  -- Day 1: the opening stock of accessories and parts, imported by SKU.
  perform private.demo_at(v_open + interval '2 hours');
  perform private.demo_cmd('owner', p_shop, 'import_batch', jsonb_build_object(
    'branch_id', v_b01, 'kind', 'opening_stock', 'mode', 'commit', 'rows', jsonb_build_array(
      jsonb_build_object('sku', 'ACC-CHG20', 'qty', 25, 'unit_cost', 4500),
      jsonb_build_object('sku', 'ACC-CASE15', 'qty', 40, 'unit_cost', 1800),
      jsonb_build_object('sku', 'ACC-GLASS', 'qty', 60, 'unit_cost', 800),
      jsonb_build_object('sku', 'ACC-USBC1', 'qty', 30, 'unit_cost', 900),
      jsonb_build_object('sku', 'ACC-EAR', 'qty', 15, 'unit_cost', 1700),
      jsonb_build_object('sku', 'PRT-BATA54', 'qty', 6, 'unit_cost', 7000),
      jsonb_build_object('sku', 'PRT-PORTC', 'qty', 10, 'unit_cost', 1200),
      jsonb_build_object('sku', 'PRT-SCR13', 'unit_cost', 42000, 'serial_no', 'SCR13-0001'),
      jsonb_build_object('sku', 'PRT-SCR13', 'unit_cost', 42000, 'serial_no', 'SCR13-0002'))));

  -- Day 2: phones scanned into B01; then two used iPhones, bought by the
  -- cashier with the manager's PIN (inventory.receive needs her approval).
  perform private.demo_at(p_shop, v_day1 + 1, '11:00');
  perform private.demo_cmd('manager', p_shop, 'receive_goods', jsonb_build_object(
    'branch_id', v_b01, 'supplier_ref', 'INV-24117', 'note', 'شحنة الموزع الأسبوعية',
    'lines', jsonb_build_array(
      jsonb_build_object('variant_id', v_ip15 ->> 0, 'unit_cost', 283000, 'units', private.demo_devices('35693803', 104000, 4)),
      jsonb_build_object('variant_id', v_ip15 ->> 1, 'unit_cost', 322000, 'units', private.demo_devices('35693803', 105000, 2)),
      jsonb_build_object('variant_id', v_pro ->> 0, 'unit_cost', 428000, 'units', private.demo_devices('35491124', 301000, 2)),
      jsonb_build_object('variant_id', v_pro ->> 1, 'unit_cost', 501000, 'units', private.demo_devices('35491124', 302000, 1)),
      jsonb_build_object('variant_id', v_s24 ->> 0, 'unit_cost', 264000,
                         'units', private.demo_devices('35260528', 210000, 3, true)),
      jsonb_build_object('variant_id', v_s24 ->> 1, 'unit_cost', 305000,
                         'units', private.demo_devices('35260528', 211000, 1, true)),
      jsonb_build_object('variant_id', v_a55 ->> 0, 'unit_cost', 118000,
                         'units', private.demo_devices('35880741', 420000, 3, true)))));
  perform private.demo_at(p_shop, v_day1 + 1, '12:30');
  perform private.demo_cmd('cashier', p_shop, 'receive_goods', jsonb_build_object(
    'branch_id', v_b01, 'note', 'مستعمل من تاجر جملة، مفحوص',
    'approval', jsonb_build_object('approver_member_id', v_manager, 'pin', '2580'),
    'lines', jsonb_build_array(
      jsonb_build_object('variant_id', v_ip13 ->> 0, 'unit_cost', 135000, 'units', jsonb_build_array(jsonb_build_object(
        'imei1', private.demo_imei('35332811', 731000), 'condition', 'used', 'grade', 'A', 'price', 189900))),
      jsonb_build_object('variant_id', v_ip13 ->> 0, 'unit_cost', 125000, 'units', jsonb_build_array(jsonb_build_object(
        'imei1', private.demo_imei('35332811', 731002), 'condition', 'used', 'grade', 'B', 'price', 174900))))));

  -- Day 2: B01's first shift (M2).
  perform private.demo_seed_day2_sales(p_shop, v_day1 + 1);

  -- Day 3: B02's stock.
  perform private.demo_at(p_shop, v_day1 + 2, '10:30');
  perform private.demo_cmd('manager', p_shop, 'receive_goods', jsonb_build_object(
    'branch_id', v_b02, 'supplier_ref', 'INV-24163',
    'lines', jsonb_build_array(
      jsonb_build_object('variant_id', v_ip15 ->> 0, 'unit_cost', 284000, 'units', private.demo_devices('35693803', 106000, 2)),
      jsonb_build_object('variant_id', v_s24 ->> 0, 'unit_cost', 265000,
                         'units', private.demo_devices('35260528', 212000, 2, true)),
      jsonb_build_object('variant_id', v_a55 ->> 0, 'unit_cost', 117000,
                         'units', private.demo_devices('35880741', 421000, 2, true)),
      jsonb_build_object('variant_id', (select v.id from app.variants v where v.shop_id = p_shop and v.sku = 'ACC-CHG20'),
                         'qty', 10, 'unit_cost', 4600),
      jsonb_build_object('variant_id', (select v.id from app.variants v where v.shop_id = p_shop and v.sku = 'ACC-CASE15'),
                         'qty', 15, 'unit_cost', 1850),
      jsonb_build_object('variant_id', (select v.id from app.variants v where v.shop_id = p_shop and v.sku = 'ACC-GLASS'),
                         'qty', 20, 'unit_cost', 800))));

  -- Day 3: two broken screen protectors in B01, a Galaxy that does not
  -- charge in B02.
  perform private.demo_at(p_shop, v_day1 + 2, '11:30');
  perform private.demo_cmd('manager', p_shop, 'adjust_stock', jsonb_build_object(
    'branch_id', v_b01, 'reason', 'damaged', 'note', 'انكسرت أثناء التركيب',
    'lines', jsonb_build_array(jsonb_build_object(
      'variant_id', (select v.id from app.variants v where v.shop_id = p_shop and v.sku = 'ACC-GLASS'), 'qty_delta', -2))));
  select u.id into v_unit from app.device_units u
   where u.variant_id = (v_a55 ->> 0)::uuid and u.branch_id = v_b02
   order by u.imei1
   limit 1;
  perform private.demo_cmd('manager', p_shop, 'adjust_stock', jsonb_build_object(
    'branch_id', v_b02, 'reason', 'mark_faulty', 'note', 'لا يشحن، يُعاد للمورد',
    'lines', jsonb_build_array(jsonb_build_object('unit_id', v_unit))));

  -- Day 3: a shift in each branch (M2).
  perform private.demo_seed_day3_sales(p_shop, v_day1 + 2);

  -- Day 3, closing: the accessories of B01 counted blind by the cashier,
  -- after the day's sales; one case is missing, and the manager applies it.
  perform private.demo_at(p_shop, v_day1 + 2, '23:00');
  v_stocktake := private.demo_cmd('cashier', p_shop, 'start_stocktake', jsonb_build_object(
    'branch_id', v_b01, 'scope', jsonb_build_object('kind', 'category', 'ids', jsonb_build_array(v_accessories)),
    'note', 'جرد الإكسسوارات الأسبوعي')) ->> 'stocktake_id';
  perform private.demo_cmd('cashier', p_shop, 'record_stocktake_counts', jsonb_build_object(
    'branch_id', v_b01, 'stocktake_id', v_stocktake,
    'counts', (select jsonb_agg(jsonb_build_object(
                        'variant_id', v.id,
                        'qty', l.on_hand - case when v.sku = 'ACC-CASE15' then 1 else 0 end)
                      order by v.sku)
                 from app.variants v
                 join app.stock_levels l on l.variant_id = v.id and l.branch_id = v_b01
                where v.shop_id = p_shop and v.sku in ('ACC-CHG20', 'ACC-CASE15', 'ACC-GLASS', 'ACC-USBC1', 'ACC-EAR'))));
  perform private.demo_cmd('cashier', p_shop, 'submit_stocktake', jsonb_build_object(
    'branch_id', v_b01, 'stocktake_id', v_stocktake));
  perform private.demo_at(p_shop, v_day1 + 2, '23:30');
  perform private.demo_cmd('manager', p_shop, 'apply_stocktake', jsonb_build_object(
    'branch_id', v_b01, 'stocktake_id', v_stocktake,
    'resolutions', (select jsonb_agg(jsonb_build_object('line_id', l.id, 'reason', 'lost'))
                      from app.stocktake_lines l where l.stocktake_id = v_stocktake and l.variance <> 0)));

  perform private.demo_act_as(private.demo_persona_user('owner'), 'عبدالله');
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

  -- M1 and M2: the second branch, the catalog, the stock and the first
  -- shifts, in the first days.
  perform private.demo_seed_first_days(v_shop);

  if p_scenario = 'busy' then
    -- The trial ends; the owner keeps repairs, accounting and the extra
    -- branch, pays monthly, and renews once.
    v_lines := (
      select jsonb_agg(jsonb_build_object('key', a.key, 'quantity', 1, 'unit_price', a.price_monthly) order by a.sort)
        from app.addons a
       where a.key in ('base', 'repairs', 'accounting', 'extra_branch')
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
    -- The last five days' shifts (M2).
    perform private.demo_seed_recent_days(v_shop, v_start, 5);
  end if;

  -- Today's shifts, still open (M2).
  perform private.demo_seed_today(v_shop, v_start);
  perform private.demo_act_as(private.demo_persona_user('owner'), 'عبدالله');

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
-- snapshot build or a test. Not granted to any API role. With p_at (the
-- snapshot's build), the seed runs as if at that hour of the day's date in
-- Riyadh, the demo shop's time zone, whatever the hour the build runs: the
-- clock is moved there, base_offset with it, so the demo opens on the same
-- afternoon of its day, today's sales behind it (D25). Without it, at the
-- real time (the tests).
create function private.demo_install(p_scenario text default 'standard', p_at time default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_shift interval;
begin
  if exists (select 1 from app.shops) then
    raise exception using errcode = '55000', message = 'demo_install needs an empty database';
  end if;
  update private.demo_state d
     set scenario = p_scenario, shop_id = null, seeded_at = null, booted_at = null, reset_at = null
   where d.id;
  update private.clock c set offset_by = interval '0', base_offset = interval '0', frozen_at = null where c.id;
  if p_at is not null then
    v_shift := ((private.clock_now() at time zone 'Asia/Riyadh')::date + p_at) at time zone 'Asia/Riyadh'
               - private.clock_now();
    update private.clock c set offset_by = v_shift, base_offset = v_shift where c.id;
  end if;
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
    -- Added back while the shop is in its trial, an add-on joins the shop's
    -- trial until it ends, as add_addon does (contracts 3.10), rather than
    -- starting a trial of its own.
    v_dates := private.demo_row_dates(
      v_state, v_now,
      case when v_state = 'trialing' and v_sub.status = 'trialing' and v_sub.trial_ends_at > v_now
           then v_sub.trial_ends_at else v_row.trial_ends_at end,
      v_sub.cycle = 'annual');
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
