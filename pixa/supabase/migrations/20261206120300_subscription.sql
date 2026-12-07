-- The plan, add-ons, billing events, platform invoices and message credits,
-- and the entitlement rules (docs/contracts.md 1.9, 2.2, 3.10, M8).
--
-- Entitlement is computed from the clock, never by scheduled jobs: the same
-- rows mean the same thing on PGlite and on the server.

create table app.shop_subscription (
  shop_id uuid primary key references app.shops (id),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled')),
  cycle text not null default 'monthly' check (cycle in ('monthly', 'annual')),
  quantity int not null default 1 check (quantity = 1),
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  trial_used boolean not null default false,
  unit_price bigint check (unit_price >= 0),
  price_locked_until timestamptz,
  -- A saved card: the provider's reference and the last 4 digits, nothing else.
  card_brand text check (char_length(card_brand) <= 40),
  card_last4 text check (card_last4 ~ '^[0-9]{4}$'),
  card_token_ref text check (char_length(card_token_ref) <= 200),
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now()
);

create table app.shop_addons (
  shop_id uuid not null references app.shops (id),
  addon_key text not null references app.addons (key) check (addon_key <> 'base'),
  status text not null check (status in ('trialing', 'active', 'past_due', 'canceled')),
  quantity int not null default 1 check (quantity >= 0),
  pending_quantity int check (pending_quantity >= 0),
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  trial_used boolean not null default false,
  unit_price bigint check (unit_price >= 0),
  price_locked_until timestamptz,
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  primary key (shop_id, addon_key)
);

-- Every event from the payment provider, as received. A repeated
-- (provider, event_id) is answered with duplicate: true and changes nothing.
create table app.billing_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('moyasar', 'demo')),
  event_id text not null check (char_length(event_id) between 1 and 200),
  type text not null check (type in ('payment_succeeded', 'payment_failed', 'refunded', 'card_saved')),
  shop_id uuid not null references app.shops (id),
  invoice_id uuid,
  amount bigint,
  occurred_at timestamptz not null,
  payload jsonb not null,
  applied boolean not null,
  received_at timestamptz not null default private.clock_now(),
  unique (provider, event_id)
);
create index billing_events_shop on app.billing_events (shop_id, received_at desc);

-- PIXA's own tax invoices to the shop. Numbered from one platform series
-- when paid; then only refunded may change.
create table app.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  purpose text not null check (purpose in ('subscription', 'addon', 'pay_past_due', 'message_credits')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  cycle text check (cycle in ('monthly', 'annual')),
  period_from timestamptz,
  period_to timestamptz,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  net bigint not null check (net >= 0),
  vat bigint not null check (vat >= 0),
  total bigint not null check (total >= 0),
  credits int not null default 0 check (credits >= 0),
  series_no bigint unique,
  invoice_no text unique,
  issued_at timestamptz,
  issued_hash bytea,
  seller jsonb,
  buyer jsonb,
  qr_tlv text,
  failed_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  check ((invoice_no is null) = (series_no is null)),
  check ((invoice_no is null) = (issued_at is null)),
  check ((invoice_no is null) = (issued_hash is null)),
  check ((status in ('paid', 'refunded')) = (invoice_no is not null)),
  check (period_to is null or period_from < period_to)
);
create index subscription_invoices_shop on app.subscription_invoices (shop_id, created_at desc);

-- Ledger of message credits. The balance is the sum, never below zero
-- (contracts 1.9).
create table app.message_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('trial_grant', 'purchase', 'send', 'refund', 'adjustment')),
  invoice_id uuid,
  ref_type text,
  ref_id uuid,
  created_at timestamptz not null default private.clock_now(),
  foreign key (invoice_id, shop_id) references app.subscription_invoices (id, shop_id)
);
create index message_credit_ledger_shop on app.message_credit_ledger (shop_id);

-- PIXA's own gapless series (subscription invoices).
create table private.platform_series (
  code text primary key,
  prefix text not null,
  next_no bigint not null default 1 check (next_no >= 1)
);
alter table private.platform_series enable row level security;
insert into private.platform_series (code, prefix) values ('subscription_invoice', 'PIXA');

select private.make_append_only('app.billing_events');
select private.make_append_only('app.message_credit_ledger');

-- ---------------------------------------------------------------------------
-- Issued platform invoices do not change (invariant 4): while pending or
-- failed they may become paid or failed; once paid, only refunded.
-- ---------------------------------------------------------------------------
-- Timestamps in UTC text, so a hash does not depend on the session time zone.
create function private.ts_utc(p timestamptz) returns text
language sql stable set search_path = ''
as $$ select to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') $$;

create function private.subscription_invoice_content(i app.subscription_invoices) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'shop_id', i.shop_id, 'purpose', i.purpose, 'cycle', i.cycle,
    'period_from', private.ts_utc(i.period_from), 'period_to', private.ts_utc(i.period_to),
    'lines', i.lines, 'net', i.net, 'vat', i.vat, 'total', i.total, 'credits', i.credits,
    'series_no', i.series_no, 'invoice_no', i.invoice_no, 'issued_at', private.ts_utc(i.issued_at),
    'seller', i.seller, 'buyer', i.buyer
  )
$$;

create function private.subscription_invoice_hash(i app.subscription_invoices) returns bytea
language sql stable set search_path = ''
as $$
  select sha256(convert_to(private.subscription_invoice_content(i)::text, 'UTF8'))
$$;

create function private.guard_subscription_invoice() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status in ('pending', 'failed') and new.status in ('pending', 'paid', 'failed') then
      return new;
    end if;
    if old.status = 'paid' and new.status = 'refunded'
       and (to_jsonb(new) - array['status', 'refunded_at']) = (to_jsonb(old) - array['status', 'refunded_at']) then
      return new;
    end if;
  end if;
  raise exception using
    errcode = 'P0001',
    message = 'document_immutable',
    detail = jsonb_build_object('table', 'app.subscription_invoices', 'op', lower(tg_op))::text;
end
$$;

create trigger guard_update_delete before update or delete on app.subscription_invoices
  for each row execute function private.guard_subscription_invoice();
create trigger guard_truncate before truncate on app.subscription_invoices
  for each statement execute function private.guard_subscription_invoice();

-- ---------------------------------------------------------------------------
-- Entitlement (contracts 1.9)
-- ---------------------------------------------------------------------------

-- entitled_until(row) = greatest(trial_ends_at, grace_ends_at). grace_ends_at
-- is current_period_end + 7 days, or current_period_end when the row is
-- canceled at period end (set by billing_apply and the billing commands).
create function private.row_entitled(
  p_status text, p_trial_ends_at timestamptz, p_grace_ends_at timestamptz, p_now timestamptz
) returns boolean
language sql immutable set search_path = ''
as $$
  select p_status <> 'canceled'
     and p_now < coalesce(greatest(p_trial_ends_at, p_grace_ends_at), '-infinity'::timestamptz)
$$;

-- The state shown to people (contracts 1.9 and 3.10).
create function private.effective_status(
  p_status text, p_trial_ends_at timestamptz, p_current_period_end timestamptz,
  p_grace_ends_at timestamptz, p_cancel_at_period_end boolean, p_now timestamptz
) returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_status = 'canceled' then 'canceled'
    when p_trial_ends_at is not null and p_now < p_trial_ends_at then 'trialing'
    when p_cancel_at_period_end and p_current_period_end is not null and p_now >= p_current_period_end then 'canceled'
    when p_status = 'past_due' and p_grace_ends_at is not null and p_now < p_grace_ends_at then 'past_due'
    when p_current_period_end is not null and p_now < p_current_period_end then 'active'
    when p_grace_ends_at is not null and p_now < p_grace_ends_at then 'past_due'
    else 'lapsed'
  end
$$;

-- base_ok: the plan is entitled now.
create function private.base_ok(p_shop uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select private.row_entitled(s.status, s.trial_ends_at, s.grace_ends_at, private.clock_now())
      from app.shop_subscription s
     where s.shop_id = p_shop
  ), false)
$$;

-- private.entitled(shop, feature): the plan is entitled and the feature is in
-- the plan, or comes from a consumption add-on (its limit is the balance), or
-- from an add-on row entitled now (a quantity add-on needs quantity > 0).
create function private.entitled(p_shop uuid, p_feature text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.base_ok(p_shop) and (
    exists (
      select 1
        from app.addon_features f
        join app.addons a on a.key = f.addon_key
       where f.feature_key = p_feature and a.type in ('base', 'consumption')
    )
    or exists (
      select 1
        from app.addon_features f
        join app.shop_addons sa on sa.addon_key = f.addon_key and sa.shop_id = p_shop
        join app.addons a on a.key = sa.addon_key
       where f.feature_key = p_feature
         and private.row_entitled(sa.status, sa.trial_ends_at, sa.grace_ends_at, private.clock_now())
         and (a.type <> 'quantity' or sa.quantity > 0)
    )
  )
$$;

-- Queries of an add-on keep working once the shop has had it (contracts 1.9:
-- data does not disappear when the add-on ends).
create function private.ever_entitled(p_shop uuid, p_feature text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
      select 1
        from app.addon_features f
        join app.addons a on a.key = f.addon_key
       where f.feature_key = p_feature and a.type in ('base', 'consumption')
    )
    or exists (
      select 1
        from app.addon_features f
        join app.shop_addons sa on sa.addon_key = f.addon_key and sa.shop_id = p_shop
       where f.feature_key = p_feature
         and (sa.trial_ends_at is not null or sa.current_period_end is not null)
    )
$$;

create function private.shop_mode(p_shop uuid) returns text
language sql stable set search_path = ''
as $$
  select case when private.base_ok(p_shop) then 'full' else 'read_only' end
$$;

-- quota('branches') = 1 + sum(quantity) of entitled extra_branch rows.
create function private.quota(p_shop uuid, p_quota text) returns int
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_quota <> 'branches' then
    raise exception using errcode = '22023', message = 'unknown quota ' || p_quota;
  end if;
  return 1 + coalesce((
    select sum(sa.quantity)::int
      from app.shop_addons sa
     where sa.shop_id = p_shop
       and sa.addon_key = 'extra_branch'
       and private.row_entitled(sa.status, sa.trial_ends_at, sa.grace_ends_at, private.clock_now())
  ), 0);
end
$$;

-- Commands allowed while the shop is read-only (contracts 1.9, D17). The
-- contract index marks them «قراءة»; a test compares the two lists.
create function private.read_only_allowed() returns text[]
language sql immutable set search_path = ''
as $$
  select array[
    -- paying
    'start_checkout', 'cancel_subscription', 'resume_subscription', 'cancel_addon',
    -- exporting, and data-subject requests
    'export_dataset', 'export_customer_data', 'export_accounting', 'anonymize_customer',
    -- closing the shift
    'submit_shift_count', 'request_shift_recount', 'close_shift',
    -- the shop's obligations to its customers (D17)
    'deliver_repair', 'close_repair_unrepaired', 'cancel_order', 'create_return', 'receive_transfer',
    -- only for what those need: the customer's signature at a repair's
    -- handover (api.create_attachment checks the purpose)
    'create_attachment'
  ]
$$;

-- Wind-down commands (contracts 1.9): they keep a promise made to a customer,
-- so they still run after the add-on they need has ended, if the shop ever
-- had it (private.require_feature_ever). The contract index marks them
-- «تصفية»; a test compares the two lists. The app gets both lists from here
-- (src/backend/api.generated.ts), never a copy.
create function private.wind_down_commands() returns text[]
language sql immutable set search_path = ''
as $$
  select array[
    'deliver_repair', 'close_repair_unrepaired', 'receive_transfer', 'resolve_transfer_discrepancy', 'cancel_order'
  ]
$$;

-- ---------------------------------------------------------------------------
-- Row level security. Subscription state is visible to members (the session
-- needs it); invoices and payment events only to billing.manage (the owner).
-- ---------------------------------------------------------------------------
alter table app.shop_subscription enable row level security;
alter table app.shop_addons enable row level security;
alter table app.billing_events enable row level security;
alter table app.subscription_invoices enable row level security;
alter table app.message_credit_ledger enable row level security;

create policy member_read on app.shop_subscription for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.shop_addons for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.message_credit_ledger for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy billing_read on app.billing_events for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('billing.manage'))::uuid[]));
create policy billing_read on app.subscription_invoices for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('billing.manage'))::uuid[]));

grant select on app.shop_addons, app.billing_events, app.subscription_invoices, app.message_credit_ledger
to authenticated;
-- No card reference for the API roles.
grant select (
  shop_id, status, cycle, quantity, trial_ends_at, current_period_start, current_period_end,
  grace_ends_at, cancel_at_period_end, trial_used, unit_price, price_locked_until,
  card_brand, card_last4, version, created_at, updated_at
) on app.shop_subscription to authenticated;

grant execute on function
  private.row_entitled(text, timestamptz, timestamptz, timestamptz),
  private.effective_status(text, timestamptz, timestamptz, timestamptz, boolean, timestamptz),
  private.base_ok(uuid),
  private.entitled(uuid, text),
  private.ever_entitled(uuid, text),
  private.shop_mode(uuid),
  private.quota(uuid, text),
  private.read_only_allowed()
to authenticated;
