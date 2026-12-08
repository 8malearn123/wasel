-- What the till's screens need from the database beyond M2's first nine
-- queries (docs/contracts.md section 4, M2):
--
-- - api.price_cart takes the tenders as the cashier enters them and answers
--   what each pays, what remains and the change. The screen never adds or
--   subtracts money (contracts 1.7): it shows these, and sends complete_sale
--   the amounts they name.
-- - api.list_sellables: everything the branch sells, in one answer, for the
--   screen to search as the cashier types, with no round trip per key (the
--   plan's limit: under 100ms on 2,000 items). A scanned IMEI still goes to
--   api.search_sellables, which finds a device anywhere in the shop.
-- - api.list_approvers: who may approve a request here and now (contracts
--   1.6), for the screen to offer when an action needs a manager's PIN.
-- - private.read_tender: which tenders a sale takes, in one place, for
--   price_cart and complete_sale alike.

-- ---------------------------------------------------------------------------
-- The tender a payment names (1.12), when a sale takes it now: the one place
-- that says which do, for complete_sale (private.read_payment) and
-- price_cart (private.plan_payments) alike. Store credit and trade-ins need
-- a customer (M3); the online tenders are the store's (M9), and tabby and
-- tamara phase 6's. A new tender is let in here; what else it carries (the
-- cash handed over, a card's network) is for the function that reads it.
-- p_path is the payment's, with its dot: 'payments[0].'.
-- ---------------------------------------------------------------------------
create function private.read_tender(p jsonb, p_path text) returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_tender text;
begin
  v_tender := private.get_enum(p, 'tender', true, array[
    'cash', 'card', 'bank_transfer', 'store_credit', 'trade_in', 'online_card', 'cod', 'tabby', 'tamara'], p_path);
  if v_tender in ('online_card', 'cod', 'tabby', 'tamara') then
    perform private.raise('tender_not_allowed', jsonb_build_object('tender', v_tender, 'field', p_path || 'tender'));
  end if;
  if v_tender in ('store_credit', 'trade_in') then
    perform private.raise('customer_required', jsonb_build_object('field', p_path || 'tender'));
  end if;
  return v_tender;
end
$$;

-- ---------------------------------------------------------------------------
-- private.read_payment, again: as in 20261208090100_sales_commands.sql, with
-- its tender read by private.read_tender.
-- ---------------------------------------------------------------------------
create or replace function private.read_payment(p jsonb, p_path text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_path text := p_path || '.';
  v_tender text;
  v_amount bigint;
  v_tendered bigint;
  v_reference text;
  v_network text;
begin
  perform private.require_object(p, p_path);
  perform private.check_fields(p, array['tender', 'amount', 'tendered', 'reference', 'card_network', 'trade_in_id'], v_path);
  v_tender := private.read_tender(p, v_path);
  v_amount := private.get_int(p, 'amount', true, 1, 1000000000, v_path);
  v_tendered := private.get_int(p, 'tendered', false, 1, 1000000000, v_path);
  if v_tendered is not null and v_tender <> 'cash' then
    perform private.invalid(v_path || 'tendered', 'unexpected');
  end if;
  if v_tendered is not null and v_tendered < v_amount then
    perform private.invalid(v_path || 'tendered', 'min', to_jsonb(v_amount));
  end if;
  if v_tender = 'cash' then
    v_tendered := coalesce(v_tendered, v_amount);
  end if;
  v_reference := private.get_text(p, 'reference', false, 120, v_path);
  if v_tender = 'bank_transfer' and v_reference is null then
    perform private.invalid(v_path || 'reference', 'required');
  end if;
  v_network := private.get_enum(p, 'card_network', false, array['mada', 'visa', 'mastercard', 'amex', 'other'], v_path);
  if v_tender = 'card' and v_network is null then
    perform private.invalid(v_path || 'card_network', 'required');
  end if;
  if v_tender <> 'card' and v_network is not null then
    perform private.invalid(v_path || 'card_network', 'unexpected');
  end if;
  if coalesce(jsonb_typeof(p -> 'trade_in_id'), 'null') <> 'null' then
    perform private.invalid(v_path || 'trade_in_id', 'unexpected');
  end if;
  return jsonb_build_object(
    'tender', v_tender, 'amount', v_amount, 'tendered', v_tendered, 'change', v_tendered - v_amount,
    'reference', v_reference, 'card_network', v_network);
end
$$;

-- ---------------------------------------------------------------------------
-- The tenders against the amount due, in their order: [{ tender, amount?,
-- tendered? }] (ten at most), each tender read as complete_sale reads it
-- (private.read_tender). A tender without its amount takes what is left at
-- its turn, cash up to what was handed over (tendered); the change is what
-- cash handed over above its amount. Returns { payments: [{ tender, due,
-- amount, tendered, change }], paid, remaining, over, change }: due is what
-- was left when its turn came, remaining what is still to pay, over what
-- the amounts given pay above the amount due.
-- ---------------------------------------------------------------------------
create function private.plan_payments(p_due bigint, p_payments jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_path text;
  v_entry jsonb;
  v_tender text;
  v_amount bigint;
  v_tendered bigint;
  v_rest bigint := p_due;
  v_paid bigint := 0;
  v_change bigint := 0;
  v_out jsonb := '[]'::jsonb;
  i int;
begin
  if p_payments is not null and jsonb_typeof(p_payments) <> 'null' then
    if jsonb_typeof(p_payments) <> 'array' then
      perform private.invalid('payments', 'type', to_jsonb('array'::text));
    end if;
    if jsonb_array_length(p_payments) > 10 then
      perform private.invalid('payments', 'max_items', to_jsonb(10));
    end if;
    for i in 0 .. jsonb_array_length(p_payments) - 1 loop
      v_path := 'payments[' || i || '].';
      v_entry := private.require_object(p_payments -> i, 'payments[' || i || ']');
      perform private.check_fields(v_entry, array['tender', 'amount', 'tendered'], v_path);
      v_tender := private.read_tender(v_entry, v_path);
      v_amount := private.get_int(v_entry, 'amount', false, 1, 1000000000, v_path);
      v_tendered := private.get_int(v_entry, 'tendered', false, 1, 1000000000, v_path);
      if v_tendered is not null and v_tender <> 'cash' then
        perform private.invalid(v_path || 'tendered', 'unexpected');
      end if;
      if v_amount is null then
        v_amount := greatest(least(v_rest, coalesce(v_tendered, v_rest)), 0);
      end if;
      if v_tendered is not null and v_tendered < v_amount then
        perform private.invalid(v_path || 'tendered', 'min', to_jsonb(v_amount));
      end if;
      if v_tender = 'cash' then
        v_tendered := coalesce(v_tendered, v_amount);
        v_change := v_change + (v_tendered - v_amount);
      end if;
      -- `due`: what was left to pay when its turn came, for the screen's quick amounts (D30).
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'tender', v_tender, 'due', greatest(v_rest, 0), 'amount', v_amount, 'tendered', v_tendered,
        'change', case when v_tender = 'cash' then v_tendered - v_amount end));
      v_rest := v_rest - v_amount;
      v_paid := v_paid + v_amount;
    end loop;
  end if;
  return jsonb_build_object(
    'payments', v_out, 'paid', v_paid,
    'remaining', greatest(p_due - v_paid, 0), 'over', greatest(v_paid - p_due, 0), 'change', v_change);
end
$$;

-- ---------------------------------------------------------------------------
-- api.price_cart · query, again: as in 20261208090200_sales_queries.sql,
-- and with the tenders (private.plan_payments) in `payment`.
-- ---------------------------------------------------------------------------
create or replace function api.price_cart(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_id uuid;
  v_coupon text;
  v_resolved jsonb;
  v_priced jsonb;
begin
  perform private.check_fields(p, array['lines', 'customer_id', 'doc_discount', 'coupon_code', 'redeem_points', 'trade_in_ids', 'payments']);
  ctx := private.begin_query('price_cart', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['pos.sell']);
  v_branch := private.query_branch(ctx);
  v_id := private.get_uuid(p, 'customer_id', false);
  if v_id is not null then
    perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_id));
  end if;
  v_coupon := private.get_text(p, 'coupon_code', false, 40);
  if private.get_int(p, 'redeem_points', false, 1, 100000000) is not null then
    perform private.raise('customer_required', jsonb_build_object('field', 'redeem_points'));
  end if;
  if cardinality(coalesce(private.get_uuids(p, 'trade_in_ids', false, 10), '{}')) > 0 then
    perform private.raise('customer_required', jsonb_build_object('field', 'trade_in_ids'));
  end if;

  v_resolved := private.cart_resolve(ctx.shop_id, v_branch, private.cart_parse(p -> 'lines'), false,
                                     (select s.vat_registered from app.shops s where s.id = ctx.shop_id));
  v_priced := private.cart_price(
    v_resolved -> 'lines', private.read_line_discount(p, 'doc_discount'),
    coalesce((private.shop_setting(ctx.shop_id, 'sales', 'prices_include_vat'))::boolean, true));

  return private.ok(jsonb_build_object(
    'lines', v_priced -> 'lines',
    'totals', v_priced -> 'totals',
    'promotions', '[]'::jsonb,
    'coupon', case when v_coupon is not null then
      jsonb_build_object('code', v_coupon, 'valid', false, 'reason', 'not_found', 'discount', 0) end,
    'points', null,
    'trade_in_credit', 0,
    'line_errors', v_resolved -> 'errors',
    'approvals_needed', private.approvals_needed(
      ctx.shop_id, (v_priced ->> 'discount_bp')::int, (v_priced ->> 'overrides')::int),
    'payment', private.plan_payments((v_priced -> 'totals' ->> 'amount_due')::bigint, p -> 'payments')));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_sellables · query. Everything the request's branch sells: every
-- variant of the shop that is not archived (a new device by its model, a
-- quantity item, a service), with what is available here, and each used,
-- refurbished or open-box device in stock here at its own price and grade.
-- price is what the customer pays for one, as search_sellables and
-- price_cart say it: with prices including VAT (the default) that is the
-- price itself, else the price with its VAT (private.shelf_price).
-- ---------------------------------------------------------------------------
create function api.list_sellables(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_incl boolean;
begin
  perform private.check_fields(p, array[]::text[]);
  ctx := private.begin_query('list_sellables', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['pos.sell']);
  v_branch := private.query_branch(ctx);
  v_incl := coalesce((private.shop_setting(ctx.shop_id, 'sales', 'prices_include_vat'))::boolean, true);

  return private.ok(jsonb_build_object('items', coalesce((
    select jsonb_agg(x.item order by x.label collate "und-x-icu", x.kind desc, x.id)
      from (
        -- The variants, with what is available of each here.
        select 'variant' as kind, lbl.t as label, v.id, jsonb_build_object(
                 'kind', 'variant', 'variant_id', v.id, 'unit_id', null, 'product_kind', pr.kind,
                 'tracking', pr.tracking, 'label', lbl.t, 'brand', pr.brand, 'model', pr.model,
                 'sku', v.sku, 'barcode', v.barcode,
                 'price', case when v_incl then v.price else private.shelf_price(ctx.shop_id, v.price, v.tax_category) end,
                 'available_here', case pr.tracking
                   when 'serialized' then coalesce(nu.n, 0)
                   when 'quantity' then coalesce(lv.available, 0)
                 end,
                 'condition', case when pr.tracking = 'serialized' then 'new' end, 'grade', null,
                 'imei1', null, 'imei2', null, 'serial_no', null) as item
          from app.variants v
          join app.products pr on pr.id = v.product_id
          cross join lateral (select private.variant_label(pr.name, v.storage, v.color, v.region) as t) lbl
          left join (
            select l.variant_id, l.on_hand - l.reserved as available
              from app.stock_levels l
             where l.shop_id = ctx.shop_id and l.branch_id = v_branch
          ) lv on lv.variant_id = v.id
          left join (
            select u.variant_id, count(*) as n
              from app.device_units u
             where u.shop_id = ctx.shop_id and u.branch_id = v_branch and u.status = 'in_stock' and u.condition = 'new'
             group by u.variant_id
          ) nu on nu.variant_id = v.id
         where v.shop_id = ctx.shop_id and v.archived_at is null and pr.archived_at is null
        union all
        -- The devices sold by themselves: not new, in stock here.
        select 'unit', lbl.t, u.id, jsonb_build_object(
                 'kind', 'unit', 'variant_id', v.id, 'unit_id', u.id, 'product_kind', pr.kind,
                 'tracking', pr.tracking, 'label', lbl.t, 'brand', pr.brand, 'model', pr.model,
                 'sku', v.sku, 'barcode', null,
                 'price', case when v_incl then coalesce(u.price, v.price)
                               else private.shelf_price(ctx.shop_id, coalesce(u.price, v.price), v.tax_category) end,
                 'available_here', 1, 'condition', u.condition, 'grade', u.grade,
                 'imei1', u.imei1, 'imei2', u.imei2, 'serial_no', u.serial_no)
          from app.device_units u
          join app.variants v on v.id = u.variant_id
          join app.products pr on pr.id = v.product_id
          cross join lateral (select private.variant_label(pr.name, v.storage, v.color, v.region) as t) lbl
         where u.shop_id = ctx.shop_id and u.branch_id = v_branch and u.status = 'in_stock' and u.condition <> 'new'
           and v.archived_at is null and pr.archived_at is null
      ) x), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_approvers · query. The members who may approve a request here
-- and now (contracts 1.6, private.verify_approval): active, not the caller,
-- working in the request's branch, holding every permission asked for as
-- 'allow' with a limit not below what is asked (the owner always), and
-- with a PIN. needs: [{ perm, requested? }], requested in the permission's
-- unit, given for a permission with a limit and only then. A PIN locked
-- after five wrong tries says until when.
-- ---------------------------------------------------------------------------
create function api.list_approvers(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_needs jsonb;
  v_need jsonb;
  v_path text;
  v_perm app.permissions;
  v_key text;
  v_requested bigint;
  v_keys text[] := '{}';
  v_amounts bigint[] := '{}';
  i int;
begin
  perform private.check_fields(p, array['needs']);
  ctx := private.begin_query('list_approvers', p);
  v_needs := p -> 'needs';
  if v_needs is null or jsonb_typeof(v_needs) = 'null' then
    perform private.invalid('needs', 'required');
  end if;
  if jsonb_typeof(v_needs) <> 'array' then
    perform private.invalid('needs', 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v_needs) = 0 then
    perform private.invalid('needs', 'required');
  end if;
  if jsonb_array_length(v_needs) > 5 then
    perform private.invalid('needs', 'max_items', to_jsonb(5));
  end if;
  for i in 0 .. jsonb_array_length(v_needs) - 1 loop
    v_path := 'needs[' || i || '].';
    v_need := private.require_object(v_needs -> i, 'needs[' || i || ']');
    perform private.check_fields(v_need, array['perm', 'requested'], v_path);
    v_key := private.get_text(v_need, 'perm', true, 60, v_path);
    select * into v_perm from app.permissions x where x.key = v_key;
    if not found or not v_perm.approvable then
      perform private.invalid(v_path || 'perm', 'not_supported');
    end if;
    v_requested := private.get_int(v_need, 'requested', false, 0, null, v_path);
    if v_perm.limit_unit is not null and v_requested is null then
      perform private.invalid(v_path || 'requested', 'required');
    end if;
    if v_perm.limit_unit is null and v_requested is not null then
      perform private.invalid(v_path || 'requested', 'unexpected');
    end if;
    v_keys := v_keys || v_key;
    v_amounts := v_amounts || v_requested;
  end loop;

  return private.ok(jsonb_build_object('approvers', coalesce((
    select jsonb_agg(jsonb_build_object(
             'member_id', m.id, 'name', m.display_name, 'role_key', r.key, 'role_name', r.name,
             'is_owner', m.is_owner,
             'locked_until', case when m.pin_locked_until > private.clock_now() then m.pin_locked_until end)
           order by m.is_owner, m.display_name collate "und-x-icu", m.id)
      from app.memberships m
      join app.roles r on r.id = m.role_id
     where m.shop_id = ctx.shop_id and m.active and m.has_pin and m.id <> ctx.member_id
       and (ctx.branch_id is null or m.all_branches or exists (
         select 1 from app.membership_branches mb where mb.membership_id = m.id and mb.branch_id = ctx.branch_id))
       and (m.is_owner or not exists (
         select 1
           from unnest(v_keys, v_amounts) as n(perm, requested)
          where not exists (
            select 1 from app.role_permissions rp
             where rp.role_id = m.role_id and rp.perm_key = n.perm and rp.mode = 'allow'
               and (rp.limit_value is null or n.requested <= rp.limit_value))))), '[]'::jsonb)));
end
$$;

grant execute on function
  api.list_sellables(jsonb),
  api.list_approvers(jsonb)
to authenticated;

grant execute on function
  private.read_tender(jsonb, text),
  private.plan_payments(bigint, jsonb)
to authenticated;
