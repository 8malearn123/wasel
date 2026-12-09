-- M3's seven queries (docs/contracts.md section 4, M3), and what M3 brings
-- to the queries before it: the customer, the trade-ins and store credit at
-- the till, the notes in the ledger, the shift and «اليوم», customers in
-- api.search_global, a sold device's warranty and invoice in api.get_unit.
-- Queries run as the caller (SECURITY INVOKER) under row level security.
--
-- Searching by name folds Arabic on both sides (private.fold_ar): أ and ا,
-- ى and ي, ة and ه are one letter, harakat and tatweel do not count, and
-- Arabic-Indic digits are digits. A phone is searched by its digits after
-- +966 or 0 (private.phone_key). No index serves either: at a shop's scale
-- a scan is fast; phase 5 may want an expression index or pg_trgm.
--
-- Replaced here, each whole and otherwise as before: api.price_cart (as
-- 20261208110000_till.sql left it), api.get_pos_context,
-- api.list_parked_carts, api.get_shift,
-- api.list_shifts, api.list_sales_documents, api.get_document,
-- api.get_today, api.search_global (20261208090200_sales_queries.sql), and
-- api.search_sellables, api.list_products and api.get_unit (folded search,
-- the warranty; 20261207090300_inventory_queries.sql and the first).

-- A customer of the caller's shop, for the queries that take one: 'active',
-- 'anonymized', or null when there is none. Whoever lacks customers.view
-- learns no more than that (the till prices for a customer it was given).
create function private.customer_state(p_shop uuid, p_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case when c.anonymized_at is null then 'active' else 'anonymized' end
    from app.customers c
   where c.id = p_id and c.shop_id = p_shop and p_shop = any (private.my_shop_ids())
$$;

-- ---------------------------------------------------------------------------
-- api.price_cart · query, M3: as 20261208110000_till.sql's, the tenders
-- planned in `payment` (private.plan_payments), with the customer (the
-- shop's, not anonymized) and the trade-ins that pay part of the sale (the
-- customer's, assessed, in this branch), as complete_sale takes them.
-- trade_in_credit is what they are worth; trade_in_applied what they pay of
-- this cart, first and up to what is due; trade_in_surplus the rest, paid to
-- the seller as complete_sale's trade_in_surplus says; to_pay what is left
-- for the tenders, and what `payment` plans them against. Store credit is
-- the customer's (customer_required without one); complete_sale checks
-- their balance. Accepting the trade-ins may need an approval
-- (trade_in.accept, the caller's limit). Points arrive with loyalty (M10):
-- no customer has any.
-- ---------------------------------------------------------------------------
create or replace function api.price_cart(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_customer uuid;
  v_state text;
  v_coupon text;
  v_trade_ids uuid[];
  v_trade_total bigint := 0;
  v_due bigint;
  v_applied bigint;
  v_resolved jsonb;
  v_priced jsonb;
  v_payment jsonb;
  v_approvals jsonb;
  v_field text;
  v_id uuid;
  t record;
begin
  perform private.check_fields(p, array[
    'lines', 'customer_id', 'doc_discount', 'coupon_code', 'redeem_points', 'trade_in_ids', 'payments']);
  ctx := private.begin_query('price_cart', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['pos.sell']);
  v_branch := private.query_branch(ctx);
  v_customer := private.get_uuid(p, 'customer_id', false);
  if v_customer is not null then
    perform private.require_feature_ever('customers');
    v_state := private.customer_state(ctx.shop_id, v_customer);
    if v_state is null then
      perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_customer));
    end if;
    if v_state = 'anonymized' then
      perform private.raise('state_conflict', jsonb_build_object(
        'action', 'price_cart', 'entity', 'customer', 'state', 'anonymized'));
    end if;
  end if;
  v_coupon := private.get_text(p, 'coupon_code', false, 40);
  if private.get_int(p, 'redeem_points', false, 1, 100000000) is not null then
    if v_customer is null then
      perform private.raise('customer_required', jsonb_build_object('field', 'redeem_points'));
    end if;
    perform private.raise('points_insufficient', jsonb_build_object('balance', 0, 'field', 'redeem_points'));
  end if;
  v_trade_ids := coalesce(private.get_uuids(p, 'trade_in_ids', false, 10), '{}');
  if cardinality(v_trade_ids) > 0 then
    perform private.require_feature_ever('trade_in');
    if v_customer is null then
      perform private.raise('customer_required', jsonb_build_object('field', 'trade_in_ids'));
    end if;
    foreach v_id in array v_trade_ids loop
      select x.branch_id, x.status, x.seller_customer_id, x.offer into t
        from app.trade_ins x
       where x.id = v_id and x.shop_id = ctx.shop_id;
      if not found or t.branch_id <> v_branch then
        perform private.raise('not_found', jsonb_build_object('entity', 'trade_in', 'id', v_id, 'field', 'trade_in_ids'));
      end if;
      if t.status <> 'assessed' then
        perform private.raise('state_conflict', jsonb_build_object(
          'action', 'price_cart', 'entity', 'trade_in', 'state', t.status));
      end if;
      if t.seller_customer_id <> v_customer then
        perform private.invalid('trade_in_ids', 'mismatch');
      end if;
      v_trade_total := v_trade_total + t.offer;
    end loop;
  end if;

  v_resolved := private.cart_resolve(ctx.shop_id, v_branch, private.cart_parse(p -> 'lines'), false,
                                     (select s.vat_registered from app.shops s where s.id = ctx.shop_id));
  v_priced := private.cart_price(
    v_resolved -> 'lines', private.read_line_discount(p, 'doc_discount'),
    coalesce((private.shop_setting(ctx.shop_id, 'sales', 'prices_include_vat'))::boolean, true));
  v_due := (v_priced -> 'totals' ->> 'amount_due')::bigint;
  v_applied := least(v_trade_total, v_due);
  v_payment := private.plan_payments(v_due - v_applied, p -> 'payments');
  if v_customer is null then
    select 'payments[' || (e.ord - 1) || '].tender' into v_field
      from jsonb_array_elements(v_payment -> 'payments') with ordinality as e(x, ord)
     where e.x ->> 'tender' = 'store_credit'
     order by e.ord
     limit 1;
    if v_field is not null then
      perform private.raise('customer_required', jsonb_build_object('field', v_field));
    end if;
  end if;
  v_approvals := private.approvals_needed(
    ctx.shop_id, (v_priced ->> 'discount_bp')::int, (v_priced ->> 'overrides')::int);
  if v_trade_total > 0 then
    v_approvals := v_approvals || coalesce((
      select jsonb_agg(jsonb_build_object('perm', 'trade_in.accept', 'limit', rp.limit_value, 'requested', v_trade_total))
        from app.memberships m
        join app.role_permissions rp on rp.role_id = m.role_id and rp.perm_key = 'trade_in.accept'
       where m.shop_id = ctx.shop_id and m.user_id = private.uid() and m.active and not m.is_owner
         and (rp.mode = 'approval' or v_trade_total > coalesce(rp.limit_value, v_trade_total))), '[]'::jsonb);
  end if;

  return private.ok(jsonb_build_object(
    'lines', v_priced -> 'lines',
    'totals', v_priced -> 'totals',
    'promotions', '[]'::jsonb,
    'coupon', case when v_coupon is not null then
      jsonb_build_object('code', v_coupon, 'valid', false, 'reason', 'not_found', 'discount', 0) end,
    'points', null,
    'trade_in_credit', v_trade_total,
    'trade_in_applied', v_applied,
    'trade_in_surplus', v_trade_total - v_applied,
    'to_pay', v_due - v_applied,
    'line_errors', v_resolved -> 'errors',
    'approvals_needed', v_approvals,
    'payment', v_payment));
end
$$;

-- ---------------------------------------------------------------------------
-- api.search_sellables · query, with the text folded (private.fold_ar): a
-- scanned IMEI or serial number finds its device anywhere in the shop; a SKU
-- or barcode finds its variant exactly; text finds variants by name, brand,
-- model or label, and the used, refurbished and open-box devices of those
-- variants on sale here. Exact matches first.
-- ---------------------------------------------------------------------------
create or replace function api.search_sellables(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_q text;
  v_f text;
  v_like text;
  v_limit int;
begin
  perform private.check_fields(p, array['q', 'limit']);
  ctx := private.begin_query('search_sellables', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['pos.sell']);
  v_branch := private.query_branch(ctx);
  v_q := private.get_text(p, 'q', true, 200);
  v_limit := coalesce(private.get_int(p, 'limit', false, 1, 50), 20)::int;
  v_f := private.fold_ar(v_q);
  v_like := private.like_contains(v_f);

  return private.ok(jsonb_build_object('items', coalesce((
    select jsonb_agg(x.item order by x.rank, x.label collate "und-x-icu", x.id)
      from (
        select y.rank, y.label, y.id, y.item
          from (
            -- A device by its IMEI or serial number.
            select 0 as rank, lbl.t as label, u.id, jsonb_build_object(
                     'kind', 'unit', 'variant_id', v.id, 'unit_id', u.id,
                     'label', lbl.t || ' · ' || coalesce(u.imei1, u.serial_no),
                     'price', private.shelf_price(ctx.shop_id, coalesce(u.price, v.price), v.tax_category),
                     'available_here', case when u.status = 'in_stock' and u.branch_id = v_branch then 1 else 0 end,
                     'condition', u.condition, 'grade', u.grade) as item
              from app.device_units u
              join app.variants v on v.id = u.variant_id
              join app.products pr on pr.id = v.product_id
              cross join lateral (select private.variant_label(pr.name, v.storage, v.color, v.region) as t) lbl
             where u.shop_id = ctx.shop_id
               and (u.imei1 = v_f or u.imei2 = v_f or lower(u.serial_no) = v_f)
            union all
            -- A variant by its SKU or barcode, or by text.
            select case when upper(v.sku) in (upper(v_q), upper(v_f)) or upper(v.barcode) in (upper(v_q), upper(v_f))
                        then 1 else 2 end,
                   lbl.t, v.id, jsonb_build_object(
                     'kind', 'variant', 'variant_id', v.id, 'unit_id', null, 'label', lbl.t,
                     'price', private.shelf_price(ctx.shop_id, v.price, v.tax_category),
                     'available_here', case pr.tracking
                       when 'serialized' then (
                         select count(*) from app.device_units u
                          where u.variant_id = v.id and u.branch_id = v_branch and u.status = 'in_stock'
                            and u.condition = 'new')
                       when 'quantity' then coalesce((
                         select l.on_hand - l.reserved from app.stock_levels l
                          where l.variant_id = v.id and l.branch_id = v_branch), 0)
                     end,
                     'condition', case when pr.tracking = 'serialized' then 'new' end, 'grade', null)
              from app.variants v
              join app.products pr on pr.id = v.product_id
              cross join lateral (select private.variant_label(pr.name, v.storage, v.color, v.region) as t) lbl
             where v.shop_id = ctx.shop_id and v.archived_at is null and pr.archived_at is null
               and (upper(v.sku) in (upper(v_q), upper(v_f)) or upper(v.barcode) in (upper(v_q), upper(v_f))
                    or private.fold_ar(lbl.t) like v_like or private.fold_ar(coalesce(pr.brand, '')) like v_like
                    or private.fold_ar(coalesce(pr.model, '')) like v_like)
            union all
            -- The devices with their own price and grade, of the variants the
            -- text finds, on sale here.
            select 3, lbl.t, u.id, jsonb_build_object(
                     'kind', 'unit', 'variant_id', v.id, 'unit_id', u.id,
                     'label', lbl.t || ' · ' || coalesce(u.imei1, u.serial_no),
                     'price', private.shelf_price(ctx.shop_id, coalesce(u.price, v.price), v.tax_category),
                     'available_here', 1, 'condition', u.condition, 'grade', u.grade)
              from app.device_units u
              join app.variants v on v.id = u.variant_id
              join app.products pr on pr.id = v.product_id
              cross join lateral (select private.variant_label(pr.name, v.storage, v.color, v.region) as t) lbl
             where u.shop_id = ctx.shop_id and u.branch_id = v_branch and u.status = 'in_stock' and u.condition <> 'new'
               and v.archived_at is null and pr.archived_at is null
               and (private.fold_ar(lbl.t) like v_like or private.fold_ar(coalesce(pr.brand, '')) like v_like
                    or private.fold_ar(coalesce(pr.model, '')) like v_like)
               and v_f is distinct from u.imei1 and v_f is distinct from u.imei2
               and v_f is distinct from lower(u.serial_no)
          ) y
         order by y.rank, y.label collate "und-x-icu", y.id
         limit v_limit
      ) x), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_products · query, with the text folded (private.fold_ar).
-- ---------------------------------------------------------------------------
create or replace function api.list_products(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
  v_like text;
  v_kind text;
  v_category uuid;
  v_brand text;
  v_archived boolean;
  v_tree uuid[];
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['q', 'kind', 'category_id', 'brand', 'archived', 'page']);
  ctx := private.begin_query('list_products', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['catalog.view']);
  v_q := private.get_text(p, 'q', false, 120);
  v_like := private.like_contains(private.fold_ar(v_q));
  v_kind := private.get_enum(p, 'kind', false, array['device', 'accessory', 'part', 'service']);
  v_category := private.get_uuid(p, 'category_id', false);
  v_brand := private.get_text(p, 'brand', false);
  v_archived := coalesce(private.get_bool(p, 'archived', false), false);
  v_page := private.read_page(p, array['text', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';
  if v_category is not null then
    v_tree := private.category_tree(v_category);
  end if;

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.name, x.id))
                              order by x.name collate "und-x-icu", x.id), '[]'::jsonb)
      from (
        select pr.id, pr.name, jsonb_build_object(
                 'id', pr.id, 'kind', pr.kind, 'name', pr.name, 'brand', pr.brand, 'model', pr.model,
                 'category_id', pr.category_id, 'tracking', pr.tracking, 'archived', pr.archived_at is not null,
                 'variants', coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'id', v.id, 'label', private.variant_label(pr.name, v.storage, v.color, v.region),
                            'sku', v.sku, 'barcode', v.barcode, 'price', v.price,
                            'on_hand', st.on_hand, 'available', st.on_hand - st.reserved,
                            'avg_cost', c.avg_cost, 'archived', v.archived_at is not null)
                          order by private.variant_label(pr.name, v.storage, v.color, v.region) collate "und-x-icu", v.id)
                     from app.variants v
                     left join app.variant_costs c on c.variant_id = v.id
                     cross join lateral (
                       select coalesce(sum(l.on_hand), 0)::int as on_hand, coalesce(sum(l.reserved), 0)::int as reserved
                         from app.stock_levels l
                        where l.variant_id = v.id and (ctx.branch_id is null or l.branch_id = ctx.branch_id)
                     ) st
                    where v.product_id = pr.id and (v_archived or v.archived_at is null)), '[]'::jsonb)) as item
          from app.products pr
         where pr.shop_id = ctx.shop_id
           and (pr.archived_at is not null) = v_archived
           and (v_kind is null or pr.kind = v_kind)
           and (v_brand is null or lower(pr.brand) = lower(v_brand))
           and (v_tree is null or pr.category_id = any (v_tree))
           and (v_q is null
                or private.fold_ar(pr.name) like v_like
                or private.fold_ar(coalesce(pr.brand, '')) like v_like
                or private.fold_ar(coalesce(pr.model, '')) like v_like
                or exists (select 1 from app.variants v
                            where v.product_id = pr.id and (upper(v.sku) = upper(v_q) or upper(v.barcode) = upper(v_q))))
           and (v_after is null
                or (pr.name collate "und-x-icu", pr.id) > ((v_after ->> 0) collate "und-x-icu", (v_after ->> 1)::uuid))
         order by pr.name collate "und-x-icu", pr.id
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_pos_context · query, M3: store credit is a tender while the shop
-- has customers. A trade-in is not one the screen sends: the cart names its
-- trade-ins (trade_in_ids), and the sale writes what they paid.
-- ---------------------------------------------------------------------------
create or replace function api.get_pos_context(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_register uuid;
  v_shift jsonb;
  v_profile jsonb;
begin
  perform private.check_fields(p, array['register_id']);
  ctx := private.begin_query('get_pos_context', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['pos.sell']);
  v_branch := private.query_branch(ctx);
  v_register := private.get_uuid(p, 'register_id', false);
  if v_register is not null then
    if not exists (select 1 from app.registers r where r.id = v_register and r.shop_id = ctx.shop_id and r.branch_id = v_branch) then
      perform private.raise('not_found', jsonb_build_object('entity', 'register', 'id', v_register));
    end if;
    select jsonb_build_object(
             'id', s.id, 'shift_no', s.shift_no, 'status', s.status, 'opened_at', s.opened_at,
             'opened_by', (select m.display_name from app.memberships m where m.id = s.opened_by))
      into v_shift
      from app.shifts s
     where s.register_id = v_register and s.status <> 'closed';
  end if;
  v_profile := private.shop_profile(ctx.shop_id);

  return private.ok(jsonb_build_object(
    'registers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'name', r.name,
               'open_shift_id', (select s.id from app.shifts s where s.register_id = r.id and s.status <> 'closed'))
             order by r.name collate "und-x-icu", r.id)
        from app.registers r
       where r.shop_id = ctx.shop_id and r.branch_id = v_branch and r.active), '[]'::jsonb),
    'open_shift', v_shift,
    'tenders', jsonb_build_array('cash', 'card', 'bank_transfer')
               || case when private.entitled(ctx.shop_id, 'customers') then jsonb_build_array('store_credit')
                       else '[]'::jsonb end,
    'my_limits', private.pos_limits(ctx.shop_id),
    'vat_registered', (v_profile ->> 'vat_registered')::boolean,
    'prices_include_vat', coalesce((private.shop_setting(ctx.shop_id, 'sales', 'prices_include_vat'))::boolean, true),
    'receipt', jsonb_build_object(
      'paper', private.shop_setting(ctx.shop_id, 'receipt', 'paper'),
      'language', private.shop_setting(ctx.shop_id, 'receipt', 'language'),
      'footer', private.shop_setting(ctx.shop_id, 'receipt', 'footer'),
      'show_logo', private.shop_setting(ctx.shop_id, 'receipt', 'show_logo'),
      'shop', jsonb_build_object(
        'trade_name', v_profile -> 'trade_name', 'legal_name', v_profile -> 'legal_name',
        'vat_number', v_profile -> 'vat_number', 'cr_number', v_profile -> 'cr_number',
        'phone', v_profile -> 'phone', 'address', v_profile -> 'address', 'logo_url', v_profile -> 'logo_url'),
      'branch', (select jsonb_build_object('id', b.id, 'name', b.name, 'code', b.code, 'address', b.address)
                   from app.branches b where b.id = v_branch))));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_parked_carts · query, M3: each cart's customer, its id to put it
-- back in the till and its name for customers.view (null otherwise, and
-- once anonymized, which also unlinks it); and its invoice discount, as it
-- was parked (null for none).
-- ---------------------------------------------------------------------------
create or replace function api.list_parked_carts(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  perform private.check_fields(p, array[]::text[]);
  ctx := private.begin_query('list_parked_carts', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['pos.sell']);

  return private.ok(jsonb_build_object('carts', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'label', c.label, 'note', c.note, 'customer_id', c.customer_id,
             'customer_name', (select cu.name from app.customers cu where cu.id = c.customer_id),
             'lines', jsonb_array_length(c.lines), 'items', c.lines, 'doc_discount', c.doc_discount,
             'parked_at', c.parked_at,
             'by', (select m.display_name from app.memberships m where m.id = c.member_id), 'branch_id', c.branch_id)
           order by c.parked_at desc, c.id desc)
      from app.parked_carts c
     where c.shop_id = ctx.shop_id and (ctx.branch_id is null or c.branch_id = ctx.branch_id)), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_shift · query, M3: the shift's documents are those whose money
-- went through its drawer (tax_documents.shift_id): its sales' invoices,
-- and the notes it refunded or took payment for. Otherwise as in M2: blind
-- until the close for whoever lacks shift.review (3.4).
-- ---------------------------------------------------------------------------
create or replace function api.get_shift(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_review boolean;
  v_blind boolean;
  s app.shifts;
begin
  perform private.check_fields(p, array['shift_id']);
  ctx := private.begin_query('get_shift', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['shift.open', 'shift.review']);
  v_id := private.get_uuid(p, 'shift_id', true);
  select * into s from app.shifts x where x.id = v_id and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'shift', 'id', v_id));
  end if;
  v_review := private.has_perm_in(ctx.shop_id, 'shift.review');
  if not v_review and s.opened_by <> ctx.member_id then
    perform private.raise('permission_denied', jsonb_build_object('perm', 'shift.review'));
  end if;
  v_blind := not v_review and s.status <> 'closed';

  return private.ok(jsonb_build_object(
    'shift', jsonb_build_object(
      'id', s.id, 'shift_no', s.shift_no, 'status', s.status, 'register_id', s.register_id,
      'register_name', (select r.name from app.registers r where r.id = s.register_id), 'branch_id', s.branch_id,
      'opened_at', s.opened_at, 'opened_by', (select m.display_name from app.memberships m where m.id = s.opened_by),
      'opening_counted', s.opening_counted, 'expected_opening', s.expected_opening, 'recount_no', s.recount_no,
      'closed_at', s.closed_at, 'closed_by', (select m.display_name from app.memberships m where m.id = s.closed_by),
      'float_kept', s.float_kept, 'bank_deposit', s.bank_deposit, 'variance', s.variance),
    'totals_by_tender', (
      select coalesce(jsonb_agg(case when v_blind
                                     then jsonb_build_object('tender', t ->> 'tender', 'in', null, 'out', null, 'expected', null)
                                     else t end order by o.n), '[]'::jsonb)
        from jsonb_array_elements(private.shift_totals(s.id)) with ordinality as o(t, n)),
    'movements', coalesce((
      select jsonb_agg(jsonb_build_object(
               'type', m.type, 'direction', m.direction, 'amount', case when v_blind then null else m.amount end,
               'reason', m.reason, 'at', m.at,
               'at_close', m.at_close, 'by', (select x.display_name from app.memberships x where x.id = m.member_id))
             order by m.seq)
        from app.cash_movements m
       where m.shift_id = s.id), '[]'::jsonb),
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'count_no', c.count_no, 'counted', c.counted,
               'variance', case when v_blind then null else c.variance end,
               'within_tolerance', c.within_tolerance,
               'at', c.at, 'by', (select x.display_name from app.memberships x where x.id = c.member_id))
             order by c.count_no)
        from app.shift_counts c
       where c.shift_id = s.id), '[]'::jsonb),
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('type_code', x.type_code, 'count', x.n,
                                          'amount', case when v_blind then null else x.amount end)
                       order by x.type_code)
        from (select d.type_code, count(*) as n, sum(d.amount_due) as amount
                from app.tax_documents d
               where d.shift_id = s.id
               group by d.type_code) x), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_shifts · query, M3: sales are the invoices the shift issued
-- (tax_documents.shift_id), so an invoice reissued later counts once, in
-- the shift that sold it.
-- ---------------------------------------------------------------------------
create or replace function api.list_shifts(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_register uuid;
  v_status text;
  v_start timestamptz;
  v_end timestamptz;
  v_from date;
  v_to date;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['register_id', 'status', 'from', 'to', 'page']);
  ctx := private.begin_query('list_shifts', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['shift.review', 'reports.view']);
  v_register := private.get_uuid(p, 'register_id', false);
  v_status := private.get_enum(p, 'status', false, array['open', 'counted', 'recount_requested', 'closed']);
  v_from := private.get_date(p, 'from', false);
  v_to := private.get_date(p, 'to', false);
  if v_to < v_from then
    perform private.invalid('to', 'min', to_jsonb(v_from));
  end if;
  v_start := private.day_start(ctx.shop_id, v_from);
  v_end := private.day_start(ctx.shop_id, v_to + 1);
  v_page := private.read_page(p, array['ts', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.opened_at, x.id))
                              order by x.opened_at desc, x.id desc), '[]'::jsonb)
      from (
        select s.id, s.opened_at, jsonb_build_object(
                 'id', s.id, 'shift_no', s.shift_no, 'register_id', s.register_id,
                 'register_name', (select r.name from app.registers r where r.id = s.register_id),
                 'branch_id', s.branch_id, 'status', s.status, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
                 'opened_by', (select m.display_name from app.memberships m where m.id = s.opened_by),
                 'sales', coalesce((select sum(d.amount_due) from app.tax_documents d
                                     where d.shift_id = s.id and d.type_code = 388), 0),
                 'variance', case when s.status = 'closed' then s.variance
                                  when s.status = 'open' then null
                                  else (select c.variance from app.shift_counts c
                                         where c.shift_id = s.id order by c.count_no desc limit 1) end) as item
          from app.shifts s
         where s.shop_id = ctx.shop_id
           and (ctx.branch_id is null or s.branch_id = ctx.branch_id)
           and (v_register is null or s.register_id = v_register)
           and (v_status is null or s.status = v_status)
           and (v_start is null or s.opened_at >= v_start)
           and (v_end is null or s.opened_at < v_end)
           and (v_after is null or (s.opened_at, s.id) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::uuid))
         order by s.opened_at desc, s.id desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_sales_documents · query, M3: the notes join the ledger, issued
-- by the branch that took them (D32); a note's channel is its invoice's
-- sale's. Who sees a document without sales.view_all goes by its own shift
-- (private.document_visible): a note refunded or paid through no drawer is
-- in the full ledger only. customer_name for customers.view; null once
-- anonymized.
-- ---------------------------------------------------------------------------
create or replace function api.list_sales_documents(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_all boolean;
  v_types int[];
  v_channels text[];
  v_shift uuid;
  v_q text;
  v_from date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
  v_id uuid;
  i int;
begin
  perform private.check_fields(p, array['type_codes', 'channels', 'customer_id', 'shift_id', 'from', 'to', 'q', 'page']);
  ctx := private.begin_query('list_sales_documents', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['sales.view_all', 'pos.sell']);
  v_all := private.has_perm_in(ctx.shop_id, 'sales.view_all');
  if coalesce(jsonb_typeof(p -> 'type_codes'), 'null') <> 'null' then
    if jsonb_typeof(p -> 'type_codes') <> 'array' or jsonb_array_length(p -> 'type_codes') > 4 then
      perform private.invalid('type_codes', 'type', to_jsonb('array'::text));
    end if;
    v_types := '{}';
    for i in 0 .. jsonb_array_length(p -> 'type_codes') - 1 loop
      if (p -> 'type_codes' ->> i) is null or (p -> 'type_codes' ->> i) not in ('388', '381', '383', '386')
         or jsonb_typeof(p -> 'type_codes' -> i) <> 'number' then
        perform private.invalid('type_codes[' || i || ']', 'one_of', '[388, 381, 383, 386]'::jsonb);
      end if;
      v_types := v_types || (p -> 'type_codes' ->> i)::int;
    end loop;
  end if;
  v_channels := private.get_enums(p, 'channels', array['pos', 'online', 'repair'], 3);
  v_id := private.get_uuid(p, 'customer_id', false);
  if v_id is not null then
    perform private.require_feature_ever('customers');
    if private.customer_state(ctx.shop_id, v_id) is null then
      perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_id));
    end if;
  end if;
  v_shift := private.get_uuid(p, 'shift_id', false);
  v_q := private.fold_ar(private.get_text(p, 'q', false, 40));
  v_from := private.get_date(p, 'from', false);
  v_to := private.get_date(p, 'to', false);
  if v_to < v_from then
    perform private.invalid('to', 'min', to_jsonb(v_from));
  end if;
  v_start := private.day_start(ctx.shop_id, v_from);
  v_end := private.day_start(ctx.shop_id, v_to + 1);
  v_page := private.read_page(p, array['ts', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.issued_at, x.id))
                              order by x.issued_at desc, x.id desc), '[]'::jsonb)
      from (
        select d.id, d.issued_at,
               private.document_summary(d) || jsonb_build_object(
                 'channel', ch.channel, 'customer_id', d.customer_id,
                 'customer_name', (select cu.name from app.customers cu where cu.id = d.customer_id),
                 'branch_id', d.branch_id) as item
          from app.tax_documents d
          cross join lateral (select private.document_channel(d.sale_id, d.invoice_id) as channel) ch
         where d.shop_id = ctx.shop_id
           and (ctx.branch_id is null or d.branch_id = ctx.branch_id)
           and private.document_visible(v_all, d.shift_id)
           and (v_types is null or d.type_code = any (v_types))
           and (v_channels is null or ch.channel = any (v_channels))
           and (v_id is null or d.customer_id = v_id)
           and (v_shift is null or d.shift_id = v_shift)
           and (v_q is null or lower(d.document_no) like private.like_contains(v_q))
           and (v_start is null or d.issued_at >= v_start)
           and (v_end is null or d.issued_at < v_end)
           and (v_after is null or (d.issued_at, d.id) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::uuid))
         order by d.issued_at desc, d.id desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_document · query, M3: a note's invoice, an invoice's notes, the
-- invoice a reissued one replaces and its replacement (references, in any
-- branch, private.document_links); what credit notes took of an invoice
-- (credited); where each returned line went (disposition); the customer.
-- The internal transfers of a reissue are not shown (contracts M3). Who
-- sees it goes by the document's own shift, as list_sales_documents.
-- ---------------------------------------------------------------------------
create or replace function api.get_document(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_no text;
  v_links jsonb;
  d app.tax_documents;
begin
  perform private.check_fields(p, array['document_id', 'document_no']);
  ctx := private.begin_query('get_document', p);
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['sales.view_all', 'pos.sell']);
  v_id := private.get_uuid(p, 'document_id', false);
  v_no := private.get_text(p, 'document_no', false, 40);
  if v_id is null and v_no is null then
    perform private.invalid('document_id', 'required');
  end if;
  select * into d from app.tax_documents x
   where x.shop_id = ctx.shop_id
     and (v_id is null or x.id = v_id)
     and (v_no is null or upper(x.document_no) = upper(v_no));
  if not found or not private.document_visible(private.has_perm_in(ctx.shop_id, 'sales.view_all'), d.shift_id) then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', coalesce(v_id::text, v_no)));
  end if;
  v_links := private.document_links(d.id);

  return private.ok(jsonb_build_object(
    'document', private.document_summary(d),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'line_no', l.line_no, 'variant_id', l.variant_id, 'unit_id', l.unit_id, 'description', l.description,
               'qty', l.qty, 'unit_price', l.unit_price, 'gross', l.gross, 'line_discount', l.line_discount,
               'doc_discount', l.doc_discount, 'discount', l.discount, 'amount', l.amount, 'net', l.net, 'vat', l.vat,
               'total', l.total, 'vat_rate_bp', l.vat_rate_bp, 'tax_category', l.tax_category,
               'discount_reason', l.discount_reason, 'promotion_ids', '[]'::jsonb, 'warnings', '[]'::jsonb,
               'cost_at_sale', c.cost, 'original_line_id', l.original_line_id, 'disposition', l.disposition)
             order by l.line_no)
        from app.tax_document_lines l
        left join app.line_costs c on c.line_id = l.id
       where l.document_id = d.id), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'tender', x.tender, 'direction', x.direction, 'amount', x.amount, 'reference', x.reference,
               'card_network', x.card_network, 'tendered', x.tendered, 'change', x.change_given)
             order by x.seq)
        from app.payments x
       where x.document_id = d.id and x.tender <> 'document_transfer'), '[]'::jsonb),
    'seller', d.seller_snapshot,
    'buyer', d.buyer_snapshot,
    'references', coalesce(v_links -> 'references', '[]'::jsonb),
    'credited', coalesce((v_links ->> 'credited')::bigint, 0),
    'zatca', (
      select jsonb_build_object(
               'status', coalesce((array_agg(z.status order by z.attempt desc))[1], 'not_applicable'),
               'qr_tlv', (array_agg(z.qr_tlv order by z.attempt desc))[1],
               'attempts', count(z.id))
        from app.zatca_documents z
       where z.document_id = d.id),
    'reason', d.reason_text,
    'customer', case when d.customer_id is not null then jsonb_build_object(
      'id', d.customer_id, 'name', (select cu.name from app.customers cu where cu.id = d.customer_id)) end,
    'sale', (
      select jsonb_build_object(
               'id', sa.id, 'channel', sa.channel, 'register_name', r.name,
               'shift_no', (select sh.shift_no from app.shifts sh where sh.id = sa.shift_id),
               'cashier', (select m.display_name from app.memberships m where m.id = sa.member_id))
        from app.sales sa
        left join app.registers r on r.id = sa.register_id
       where sa.id = d.sale_id)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_today · query («اليوم», 1.14), M3: the day's profit is its sales'
-- and debit notes' net less its credit notes' (a reissue's aside, as
-- daily_stats counts them), less what the goods sold cost, plus what the
-- goods returned cost (line_costs). Otherwise as in M2.
-- ---------------------------------------------------------------------------
create or replace function api.get_today(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
  v_pos boolean;
  v_sales boolean;
  v_stats record;
begin
  perform private.check_fields(p, array['all_branches']);
  ctx := private.begin_query('get_today', p);
  v_branch := case when coalesce(private.get_bool(p, 'all_branches', false), false) then null else ctx.branch_id end;
  v_today := (select (private.clock_now() at time zone s.timezone)::date from app.shops s where s.id = ctx.shop_id);
  v_start := private.day_start(ctx.shop_id, v_today);
  v_end := private.day_start(ctx.shop_id, v_today + 1);
  v_pos := private.ever_entitled(ctx.shop_id, 'pos');
  v_sales := v_pos and (private.has_perm_in(ctx.shop_id, 'sales.view_all') or private.has_perm_in(ctx.shop_id, 'reports.view'));
  select coalesce(sum(x.sales_count), 0) as n, coalesce(sum(x.sales_amount), 0) as amount,
         coalesce(sum(x.net_total), 0) as net, coalesce(sum(x.vat_total), 0) as vat,
         coalesce(sum(x.returns_count), 0) as returns_n, coalesce(sum(x.returns_amount), 0) as returns_amount
    into v_stats
    from app.daily_stats x
   where x.shop_id = ctx.shop_id and x.day = v_today and (v_branch is null or x.branch_id = v_branch);

  return private.ok(jsonb_build_object(
    'date', v_today,
    'sales', case when v_sales then jsonb_build_object(
      'count', v_stats.n, 'amount', v_stats.amount, 'net', v_stats.net, 'vat', v_stats.vat,
      'avg_ticket', case when v_stats.n > 0 then private.round_half_up(v_stats.amount, v_stats.n) else 0 end) end,
    'by_tender', case when v_sales then coalesce((
      select jsonb_agg(jsonb_build_object('tender', t.key, 'amount', t.amount)
                       order by coalesce(array_position(array['cash', 'card', 'bank_transfer'], t.key), 9), t.key)
        from (select e.key, sum(e.value::bigint) as amount
                from app.daily_stats x
                cross join lateral jsonb_each_text(x.by_tender) e
               where x.shop_id = ctx.shop_id and x.day = v_today and (v_branch is null or x.branch_id = v_branch)
               group by e.key) t), '[]'::jsonb) end,
    'returns', case when v_sales then jsonb_build_object('count', v_stats.returns_n, 'amount', v_stats.returns_amount) end,
    'profit', case when v_sales and private.has_perm_in(ctx.shop_id, 'cost.view') then v_stats.net
      - coalesce((
          select sum(d.net_total)
            from app.tax_documents d
           where d.shop_id = ctx.shop_id and d.type_code = 381
             and d.reason_code is distinct from 'buyer_details_correction'
             and d.issued_at >= v_start and d.issued_at < v_end
             and (v_branch is null or d.branch_id = v_branch)), 0)
      - coalesce((
          select sum(case when d.type_code = 381 then -c.cost else c.cost end)
            from app.tax_documents d
            join app.tax_document_lines l on l.document_id = d.id
            join app.line_costs c on c.line_id = l.id
           where d.shop_id = ctx.shop_id
             and ((d.type_code = 388 and d.replaces_document_id is null)
                  or (d.type_code = 381 and d.reason_code is distinct from 'buyer_details_correction'))
             and d.issued_at >= v_start and d.issued_at < v_end
             and (v_branch is null or d.branch_id = v_branch)), 0) end,
    'open_shifts', case when v_pos then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id, 'shift_no', s.shift_no, 'status', s.status, 'branch_id', s.branch_id,
               'register', (select r.name from app.registers r where r.id = s.register_id),
               'opened_by', (select m.display_name from app.memberships m where m.id = s.opened_by),
               'opened_at', s.opened_at)
             order by s.opened_at, s.id)
        from app.shifts s
       where s.shop_id = ctx.shop_id and s.status <> 'closed' and (v_branch is null or s.branch_id = v_branch)), '[]'::jsonb)
      else '[]'::jsonb end,
    'low_stock', case when private.has_perm_in(ctx.shop_id, 'inventory.view') then (
      select count(*)
        from app.variants v
        join app.products pr on pr.id = v.product_id and pr.tracking <> 'none' and pr.archived_at is null
        join app.branches b on b.shop_id = v.shop_id and b.active and (v_branch is null or b.id = v_branch)
        left join app.stock_levels l on l.variant_id = v.id and l.branch_id = b.id
       where v.shop_id = ctx.shop_id and v.archived_at is null and v.reorder_point is not null
         and b.id = any ((select private.my_branch_ids())::uuid[])
         and coalesce(l.on_hand - l.reserved, 0) <= v.reorder_point) end,
    'pending_approvals', case when v_pos and private.has_perm_in(ctx.shop_id, 'shift.review') then (
      select count(*)
        from app.shifts s
       where s.shop_id = ctx.shop_id and s.status = 'counted' and private.shift_needs_review(s.id)
         and (v_branch is null or s.branch_id = v_branch)) end,
    'repairs', null,
    'orders', null,
    'einvoicing', case when (select s.vat_registered from app.shops s where s.id = ctx.shop_id)
                        and (private.has_perm_in(ctx.shop_id, 'shop.settings') or private.has_perm_in(ctx.shop_id, 'reports.vat'))
      then (
        select jsonb_build_object(
                 'unreported_over_12h', count(*) filter (
                   where z.status in ('queued', 'signed') and d.issued_at < private.clock_now() - interval '12 hours'),
                 'rejected', count(*) filter (where z.status = 'rejected'))
          from app.tax_documents d
          cross join lateral (
            select x.status from app.zatca_documents x where x.document_id = d.id order by x.attempt desc limit 1
          ) z
         where d.shop_id = ctx.shop_id and (v_branch is null or d.branch_id = v_branch)) end));
end
$$;

-- ---------------------------------------------------------------------------
-- api.search_global · query (M0's, with M1's and M2's types, and now M3's
-- customers). Each result: { type, id, title, subtitle, status, branch_id }.
-- A customer answers to customers.view in a shop with customers: by name,
-- folded (private.fold_ar), or by phone, three digits at least after +966
-- or 0 however typed (private.phone_key); subtitle is the phone as people
-- write it (05XXXXXXXX), and there is no status or branch (the shop's). An
-- anonymized customer is no one and is not found. Names of products are
-- folded too, and so is the text for devices and documents (Arabic-Indic
-- digits). A document is seen as in list_sales_documents (its own shift).
-- ---------------------------------------------------------------------------
create or replace function api.search_global(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
  v_f text;
  v_like text;
  v_key text;
  v_types text[];
  v_all boolean;
  v_units jsonb := '[]'::jsonb;
  v_documents jsonb := '[]'::jsonb;
  v_customers jsonb := '[]'::jsonb;
  v_products jsonb := '[]'::jsonb;
begin
  perform private.check_fields(p, array['q', 'types']);
  ctx := private.begin_query('search_global', p);
  v_q := private.get_text(p, 'q', true, 200);
  if char_length(v_q) < 2 then
    perform private.invalid('q', 'min_length', to_jsonb(2));
  end if;
  v_types := private.get_enums(p, 'types', array['unit', 'document', 'customer', 'product', 'repair', 'order'], 6);
  v_f := private.fold_ar(v_q);
  v_like := private.like_contains(v_f);
  -- A phone however typed: +966 55 123 4567, 0551234567, ٠٥٥١٢٣٤٥٦٧.
  v_key := case when v_f ~ '^[+0-9 ()-]+$' and char_length(private.phone_key(v_f)) >= 3 then private.phone_key(v_f) end;

  if (v_types is null or 'unit' = any (v_types)) and char_length(v_f) >= 4
     and private.has_perm_in(ctx.shop_id, 'inventory.view') then
    select coalesce(jsonb_agg(x.r order by x.o1, x.o2 desc, x.o3), '[]'::jsonb) into v_units
      from (
        select jsonb_build_object(
                 'type', 'unit', 'id', u.id,
                 'title', private.variant_label(pr.name, v.storage, v.color, v.region),
                 'subtitle', concat_ws(' · ', coalesce(u.imei1, u.serial_no), b.name),
                 'status', u.status,
                 'branch_id', u.branch_id) as r,
               case when v_f in (u.imei1, u.imei2) or v_f = lower(u.serial_no) then 0 else 1 end as o1,
               u.created_at as o2, u.id as o3
          from app.device_units u
          join app.variants v on v.id = u.variant_id
          join app.products pr on pr.id = v.product_id
          left join app.branches b on b.id = u.branch_id
         where u.shop_id = ctx.shop_id
           and (u.imei1 like v_like or u.imei2 like v_like or lower(u.serial_no) like v_like)
         order by o1, o2 desc, o3
         limit 10
      ) x;
  end if;

  if (v_types is null or 'document' = any (v_types)) and char_length(v_f) >= 3
     and private.ever_entitled(ctx.shop_id, 'pos')
     and (private.has_perm_in(ctx.shop_id, 'sales.view_all') or private.has_perm_in(ctx.shop_id, 'pos.sell')) then
    v_all := private.has_perm_in(ctx.shop_id, 'sales.view_all');
    select coalesce(jsonb_agg(x.r order by x.o1, x.o2 desc, x.o3), '[]'::jsonb) into v_documents
      from (
        select jsonb_build_object(
                 'type', 'document', 'id', d.id, 'title', d.document_no,
                 'subtitle', coalesce(b.name, ''),
                 'status', coalesce((select z.status from app.zatca_documents z
                                      where z.document_id = d.id
                                      order by z.attempt desc
                                      limit 1), 'not_applicable'),
                 'branch_id', d.branch_id) as r,
               case when lower(d.document_no) = v_f then 0 else 1 end as o1,
               d.issued_at as o2, d.id as o3
          from app.tax_documents d
          left join app.branches b on b.id = d.branch_id
         where d.shop_id = ctx.shop_id
           and lower(d.document_no) like v_like
           and private.document_visible(v_all, d.shift_id)
         order by o1, o2 desc, o3
         limit 10
      ) x;
  end if;

  if (v_types is null or 'customer' = any (v_types))
     and private.ever_entitled(ctx.shop_id, 'customers') and private.has_perm_in(ctx.shop_id, 'customers.view') then
    select coalesce(jsonb_agg(x.r order by x.o1, x.o2 collate "und-x-icu", x.o3), '[]'::jsonb) into v_customers
      from (
        select jsonb_build_object(
                 'type', 'customer', 'id', c.id, 'title', c.name,
                 'subtitle', '0' || substr(c.phone, 5), 'status', null, 'branch_id', null) as r,
               case when private.fold_ar(c.name) = v_f or private.phone_key(c.phone) = v_key then 0 else 1 end as o1,
               c.name as o2, c.id as o3
          from app.customers c
         where c.shop_id = ctx.shop_id and c.anonymized_at is null
           and (private.fold_ar(c.name) like v_like
                or (v_key is not null and private.phone_key(c.phone) like '%' || v_key || '%'))
         order by o1, c.name collate "und-x-icu", c.id
         limit 10
      ) x;
  end if;

  if (v_types is null or 'product' = any (v_types)) and private.has_perm_in(ctx.shop_id, 'catalog.view') then
    select coalesce(jsonb_agg(x.r order by x.o1, x.o2 collate "und-x-icu", x.o3), '[]'::jsonb) into v_products
      from (
        select jsonb_build_object(
                 'type', 'product', 'id', pr.id, 'title', pr.name,
                 'subtitle', concat_ws(' · ', pr.brand, pr.model), 'status', null, 'branch_id', null) as r,
               case when exists (select 1 from app.variants v
                                  where v.product_id = pr.id
                                    and (upper(v.sku) = upper(v_q) or upper(v.barcode) = upper(v_q))) then 0 else 1 end as o1,
               pr.name as o2, pr.id as o3
          from app.products pr
         where pr.shop_id = ctx.shop_id and pr.archived_at is null
           and (private.fold_ar(pr.name) like v_like
                or private.fold_ar(coalesce(pr.brand, '')) like v_like
                or private.fold_ar(coalesce(pr.model, '')) like v_like
                or exists (select 1 from app.variants v
                            where v.product_id = pr.id
                              and (upper(v.sku) = upper(v_q) or upper(v.barcode) = upper(v_q))))
         order by o1, pr.name collate "und-x-icu", pr.id
         limit 10
      ) x;
  end if;

  return private.ok(jsonb_build_object('results', v_units || v_documents || v_customers || v_products));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_unit · query, M3: a sold device's warranty (the shop's, to the
-- customer) and its invoice (links.sale_document_id: the one it was sold
-- on, or its replacement once reissued), shop-wide as warranties are (D32).
-- The lifeline's cost_delta is what receiving the device cost, what the
-- shop paid a customer for it, or what its refurbishment's parts added
-- (private.event_cost: null without cost.view). Otherwise as in M1.
-- ---------------------------------------------------------------------------
create or replace function api.get_unit(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_imei text;
  u app.device_units;
  v app.variants;
  v_name text;
  v_cost bigint;
  w record;
begin
  perform private.check_fields(p, array['unit_id', 'imei']);
  ctx := private.begin_query('get_unit', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view']);
  v_id := private.get_uuid(p, 'unit_id', false);
  v_imei := private.get_text(p, 'imei', false, 40);
  if v_id is null and v_imei is null then
    perform private.invalid('unit_id', 'required');
  end if;
  if v_id is not null and v_imei is not null then
    perform private.invalid('imei', 'not_allowed');
  end if;
  if v_imei is not null then
    if not private.imei_valid(v_imei) then
      perform private.raise('imei_invalid', jsonb_build_object('field', 'imei'));
    end if;
    select r.unit_id into v_id from app.unit_imeis r where r.shop_id = ctx.shop_id and r.imei = v_imei;
    if v_id is null then
      perform private.raise('imei_not_found', jsonb_build_object('imei', v_imei));
    end if;
  end if;
  select * into u from app.device_units d where d.id = v_id and d.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', v_id));
  end if;
  select * into v from app.variants x where x.id = u.variant_id;
  select x.name into v_name from app.products x where x.id = v.product_id;
  v_cost := case when u.condition = 'new'
    then (select c.avg_cost from app.variant_costs c where c.variant_id = u.variant_id)
    else (select c.specific_cost from app.unit_costs c where c.unit_id = u.id) end;
  select x.document_id, x.customer_until into w
    from app.warranties x
   where x.unit_id = u.id and x.voided_at is null;

  return private.ok(jsonb_build_object(
    'unit', private.unit_json(u, v.price, v_cost) || jsonb_build_object(
      'label', private.variant_label(v_name, v.storage, v.color, v.region), 'product_id', v.product_id,
      'battery_health_pct', u.battery_health_pct, 'acquisition', u.acquisition, 'supplier_id', u.supplier_id,
      'notes', u.notes, 'created_at', u.created_at, 'version', u.version),
    'lifeline', coalesce((
      select jsonb_agg(jsonb_build_object(
               'at', e.at, 'type', e.type, 'from_status', e.from_status, 'to_status', e.to_status,
               'branch_id', e.branch_id,
               'document', case when e.doc_id is not null then jsonb_build_object(
                 'type', e.doc_type, 'id', e.doc_id, 'no', private.document_no(e.doc_type, e.doc_id)) end,
               'actor', m.display_name,
               'cost_delta', private.event_cost(ctx.shop_id, e.type, e.doc_id, e.unit_id),
               'details', e.details)
             order by e.seq)
        from app.unit_events e
        left join app.memberships m on m.id = e.member_id
       where e.unit_id = u.id), '[]'::jsonb),
    'warranty', jsonb_build_object('supplier_until', u.supplier_warranty_until, 'customer_until', w.customer_until),
    'links', case when w.document_id is not null then jsonb_build_object('sale_document_id', w.document_id)
                  else '{}'::jsonb end
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_customers · query. The shop's customers (2.3), by name; one
-- anonymized is no one and is not listed. q: part of the name, folded, or
-- of the phone however typed (three digits at least). Tiers and points
-- arrive with loyalty (M10): a tier finds no one, and points are null.
-- ---------------------------------------------------------------------------
create function api.list_customers(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
  v_like text;
  v_key text;
  v_tier text;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['q', 'tier', 'page']);
  ctx := private.begin_query('list_customers', p);
  perform private.require_feature_ever('customers');
  perform private.require_any_perm(array['customers.view']);
  v_q := private.fold_ar(private.get_text(p, 'q', false, 120));
  v_like := private.like_contains(v_q);
  v_key := case when v_q ~ '^[+0-9 ()-]+$' and char_length(private.phone_key(v_q)) >= 3 then private.phone_key(v_q) end;
  v_tier := private.get_text(p, 'tier', false, 40);
  v_page := private.read_page(p, array['text', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.name, x.id))
                              order by x.name collate "und-x-icu", x.id), '[]'::jsonb)
      from (
        select c.id, c.name, jsonb_build_object(
                 'id', c.id, 'name', c.name, 'phone', c.phone, 'tier', null, 'points', null,
                 'store_credit', coalesce((select sum(l.delta) from app.store_credit_ledger l where l.customer_id = c.id), 0),
                 'last_visit_at', c.last_visit_at) as item
          from app.customers c
         where c.shop_id = ctx.shop_id and c.anonymized_at is null
           and v_tier is null
           and (v_q is null or private.fold_ar(c.name) like v_like
                or (v_key is not null and private.phone_key(c.phone) like '%' || v_key || '%'))
           and (v_after is null
                or (c.name collate "und-x-icu", c.id) > ((v_after ->> 0) collate "und-x-icu", (v_after ->> 1)::uuid))
         order by c.name collate "und-x-icu", c.id
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_customer · query. The customer's file: the documents the caller
-- sees in the ledger (list_sales_documents' rule), newest first, fifty; the
-- devices they hold under the shop's warranty, in any branch (D32); the
-- trade-ins they sold in the caller's branches; their store credit and its
-- ledger (the last fifty); the consents in force per channel and purpose.
-- Repairs arrive with M4, loyalty with M10. An anonymized customer keeps
-- their documents and no personal data.
-- ---------------------------------------------------------------------------
create function api.get_customer(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_all boolean;
  v_docs boolean;
  c app.customers;
begin
  perform private.check_fields(p, array['customer_id']);
  ctx := private.begin_query('get_customer', p);
  perform private.require_feature_ever('customers');
  perform private.require_any_perm(array['customers.view']);
  v_id := private.get_uuid(p, 'customer_id', true);
  select * into c from app.customers x where x.id = v_id and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_id));
  end if;
  v_all := private.ever_entitled(ctx.shop_id, 'pos') and private.has_perm_in(ctx.shop_id, 'sales.view_all');
  v_docs := v_all or (private.ever_entitled(ctx.shop_id, 'pos') and private.has_perm_in(ctx.shop_id, 'pos.sell'));

  return private.ok(jsonb_build_object(
    'customer', jsonb_build_object(
      'id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'address', c.address, 'notes', c.notes,
      'tier', null, 'points', null, 'last_visit_at', c.last_visit_at, 'anonymized_at', c.anonymized_at,
      'created_at', c.created_at, 'version', c.version),
    'documents', coalesce((
      select jsonb_agg(x.item order by x.issued_at desc, x.id desc)
        from (select d.id, d.issued_at, private.document_summary(d) || jsonb_build_object('branch_id', d.branch_id) as item
                from app.tax_documents d
               where v_docs and d.shop_id = ctx.shop_id and d.customer_id = c.id
                 and private.document_visible(v_all, d.shift_id)
               order by d.issued_at desc, d.id desc
               limit 50) x), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'unit_id', w.unit_id, 'imei1', u.imei1, 'serial_no', u.serial_no,
               'label', private.variant_label(pr.name, v.storage, v.color, v.region),
               'sold_at', w.delivered_at, 'warranty_until', w.customer_until, 'supplier_until', w.supplier_until,
               'document_id', w.document_id, 'document_no', w.document_no)
             order by w.delivered_at desc, w.unit_id)
        from app.warranties w
        join app.device_units u on u.id = w.unit_id
        join app.variants v on v.id = u.variant_id
        join app.products pr on pr.id = v.product_id
       where w.customer_id = c.id and w.voided_at is null), '[]'::jsonb),
    'repairs', '[]'::jsonb,
    'trade_ins', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'trade_in_no', t.trade_in_no, 'status', t.status,
               'device_label', coalesce(private.variant_label(pr.name, v.storage, v.color, v.region),
                                        t.device_description, t.imei1, t.serial_no),
               'offer', t.offer, 'agreed_price', t.agreed_price, 'purchase_no', t.purchase_no,
               'branch_id', t.branch_id, 'created_at', t.created_at)
             order by t.created_at desc, t.id desc)
        from app.trade_ins t
        left join app.variants v on v.id = t.variant_id
        left join app.products pr on pr.id = v.product_id
       where t.seller_customer_id = c.id), '[]'::jsonb),
    'store_credit', jsonb_build_object(
      'balance', coalesce((select sum(l.delta) from app.store_credit_ledger l where l.customer_id = c.id), 0),
      'ledger', coalesce((
        select jsonb_agg(x.item order by x.seq desc)
          from (select l.seq, jsonb_build_object(
                         'delta', l.delta, 'reason', l.reason, 'at', l.at, 'branch_id', l.branch_id,
                         'document_no', (select d.document_no from app.payments py
                                           join app.tax_documents d on d.id = py.document_id
                                          where py.id = l.payment_id),
                         'trade_in_no', (select coalesce(t.purchase_no, t.trade_in_no) from app.trade_ins t
                                          where t.id = l.trade_in_id)) as item
                  from app.store_credit_ledger l
                 where l.customer_id = c.id
                 order by l.seq desc
                 limit 50) x), '[]'::jsonb)),
    'loyalty', null,
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object(
               'channel', k.channel, 'purpose', k.purpose, 'granted', k.granted, 'at', k.at, 'evidence', k.evidence)
             order by k.channel, k.purpose)
        from (select distinct on (x.channel, x.purpose) x.channel, x.purpose, x.granted, x.at, x.evidence
                from app.customer_consents x
               where x.customer_id = c.id
               order by x.channel, x.purpose, x.seq desc) k), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.check_warranty · query. A device's warranties by either IMEI, or an
-- invoice's (followed to its replacement once reissued), in any branch
-- (D32), newest first. active: not voided, and the shop's warranty runs to
-- today or later in the shop's calendar (1.8). supplier_until is the
-- supplier's, for the shop to claim.
-- ---------------------------------------------------------------------------
create function api.check_warranty(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_imei text;
  v_doc uuid;
  v_unit uuid;
  v_today date;
begin
  perform private.check_fields(p, array['imei', 'document_id']);
  ctx := private.begin_query('check_warranty', p);
  perform private.require_feature_ever('customers');
  perform private.require_any_perm(array['customers.view', 'repairs.intake']);
  v_imei := private.fold_ar(private.get_text(p, 'imei', false, 40));
  v_doc := private.get_uuid(p, 'document_id', false);
  if v_imei is null and v_doc is null then
    perform private.invalid('imei', 'required');
  end if;
  if v_imei is not null and v_doc is not null then
    perform private.invalid('document_id', 'not_allowed');
  end if;
  if v_imei is not null then
    if not private.imei_valid(v_imei) then
      perform private.raise('imei_invalid', jsonb_build_object('field', 'imei'));
    end if;
    select r.unit_id into v_unit from app.unit_imeis r where r.shop_id = ctx.shop_id and r.imei = v_imei;
    if v_unit is null then
      perform private.raise('imei_not_found', jsonb_build_object('imei', v_imei));
    end if;
  end if;
  v_today := (select (private.clock_now() at time zone s.timezone)::date from app.shops s where s.id = ctx.shop_id);

  return private.ok(jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'unit_id', w.unit_id, 'imei1', u.imei1,
             'label', private.variant_label(pr.name, v.storage, v.color, v.region),
             'document_id', w.document_id, 'document_no', w.document_no, 'delivered_at', w.delivered_at,
             'customer_until', w.customer_until, 'supplier_until', w.supplier_until,
             'active', w.voided_at is null and coalesce(w.customer_until >= v_today, false),
             'void_reason', w.void_reason)
           order by w.delivered_at desc, w.id)
      from app.warranties w
      join app.device_units u on u.id = w.unit_id
      join app.variants v on v.id = u.variant_id
      join app.products pr on pr.id = v.product_id
     where w.shop_id = ctx.shop_id
       and w.void_reason is distinct from 'reissue'
       and (case when v_unit is not null then w.unit_id = v_unit
                 else w.document_id = v_doc or exists (
                   select 1 from app.warranties o
                    where o.document_id = v_doc and o.void_reason = 'reissue'
                      and o.unit_id = w.unit_id and o.delivered_at = w.delivered_at) end)), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_returnable_lines · query. An invoice of the shop, whichever
-- branch issued it (D32): private.returnable_lines.
-- ---------------------------------------------------------------------------
create function api.get_returnable_lines(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  perform private.check_fields(p, array['document_id']);
  ctx := private.begin_query('get_returnable_lines', p);
  perform private.require_feature_ever('returns');
  perform private.require_any_perm(array['returns.create']);
  return private.ok(private.returnable_lines(ctx.shop_id, private.get_uuid(p, 'document_id', true)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_trade_ins · query. The request's branch's, else the caller's
-- branches', newest first; from and to on the day it started (the shop's
-- calendar). The seller's name for customers.view.
-- ---------------------------------------------------------------------------
create function api.list_trade_ins(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_status text;
  v_from date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['status', 'from', 'to', 'page']);
  ctx := private.begin_query('list_trade_ins', p);
  perform private.require_feature_ever('trade_in');
  perform private.require_any_perm(array['trade_in.create']);
  v_status := private.get_enum(p, 'status', false, array['draft', 'assessed', 'completed', 'canceled']);
  v_from := private.get_date(p, 'from', false);
  v_to := private.get_date(p, 'to', false);
  if v_to < v_from then
    perform private.invalid('to', 'min', to_jsonb(v_from));
  end if;
  v_start := private.day_start(ctx.shop_id, v_from);
  v_end := private.day_start(ctx.shop_id, v_to + 1);
  v_page := private.read_page(p, array['ts', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.created_at, x.id))
                              order by x.created_at desc, x.id desc), '[]'::jsonb)
      from (
        select t.id, t.created_at, jsonb_build_object(
                 'id', t.id, 'trade_in_no', t.trade_in_no, 'status', t.status,
                 'device_label', coalesce(private.variant_label(pr.name, v.storage, v.color, v.region),
                                          t.device_description, t.imei1, t.serial_no),
                 'imei1', t.imei1, 'offer', t.offer, 'agreed_price', t.agreed_price, 'purchase_no', t.purchase_no,
                 'seller_name', (select cu.name from app.customers cu where cu.id = t.seller_customer_id),
                 'branch_id', t.branch_id, 'created_at', t.created_at) as item
          from app.trade_ins t
          left join app.variants v on v.id = t.variant_id
          left join app.products pr on pr.id = v.product_id
         where t.shop_id = ctx.shop_id
           and (ctx.branch_id is null or t.branch_id = ctx.branch_id)
           and (v_status is null or t.status = v_status)
           and (v_start is null or t.created_at >= v_start)
           and (v_end is null or t.created_at < v_end)
           and (v_after is null or (t.created_at, t.id) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::uuid))
         order by t.created_at desc, t.id desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_trade_in · query. In the caller's branches. The seller's ID number
-- whole for trade_in.accept, else its last four characters
-- (private.trade_in_seller, invariant 15); their name for customers.view.
-- photos: the device's photos and evidence; the seller's signature apart.
-- ---------------------------------------------------------------------------
create function api.get_trade_in(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_trade jsonb;
  v_seller uuid;
  v_checks jsonb;
  v_unit uuid;
begin
  perform private.check_fields(p, array['trade_in_id']);
  ctx := private.begin_query('get_trade_in', p);
  perform private.require_feature_ever('trade_in');
  perform private.require_any_perm(array['trade_in.create']);
  v_id := private.get_uuid(p, 'trade_in_id', true);
  select jsonb_build_object(
           'id', t.id, 'trade_in_no', t.trade_in_no, 'status', t.status, 'branch_id', t.branch_id,
           'imei1', t.imei1, 'imei2', t.imei2, 'serial_no', t.serial_no, 'device_description', t.device_description,
           'device_label', coalesce(private.variant_label(pr.name, v.storage, v.color, v.region),
                                    t.device_description, t.imei1, t.serial_no),
           'variant_id', t.variant_id, 'existing_unit_id', t.existing_unit_id, 'grade', t.grade,
           'battery_health_pct', t.battery_health_pct, 'accessories', t.accessories,
           'needs_refurbishment', t.needs_refurbishment, 'declarations', t.declarations,
           'matrix_price', t.matrix_price, 'offer', t.offer, 'agreed_price', t.agreed_price,
           'payout_method', t.payout_method, 'payout_reference', t.payout_reference, 'purchase_no', t.purchase_no,
           'sale_id', t.sale_id, 'shift_id', t.shift_id, 'cancel_reason', t.cancel_reason, 'version', t.version,
           'created_at', t.created_at, 'created_by', (select m.display_name from app.memberships m where m.id = t.created_by),
           'assessed_at', t.assessed_at, 'assessed_by', (select m.display_name from app.memberships m where m.id = t.assessed_by),
           'completed_at', t.completed_at,
           'completed_by', (select m.display_name from app.memberships m where m.id = t.completed_by),
           'canceled_at', t.canceled_at, 'canceled_by', (select m.display_name from app.memberships m where m.id = t.canceled_by)),
         t.seller_customer_id, t.checks, t.unit_id
    into v_trade, v_seller, v_checks, v_unit
    from app.trade_ins t
    left join app.variants v on v.id = t.variant_id
    left join app.products pr on pr.id = v.product_id
   where t.id = v_id and t.shop_id = ctx.shop_id;
  if v_trade is null then
    perform private.raise('not_found', jsonb_build_object('entity', 'trade_in', 'id', v_id));
  end if;

  return private.ok(jsonb_build_object(
    'trade_in', v_trade,
    'seller', jsonb_build_object(
      'customer_id', v_seller, 'name', (select cu.name from app.customers cu where cu.id = v_seller))
      || coalesce(private.trade_in_seller(v_id), '{}'::jsonb),
    'checks', v_checks,
    'photos', coalesce((
      select jsonb_agg(a.id order by a.created_at, a.id)
        from app.attachments a
       where a.shop_id = ctx.shop_id and a.entity_type = 'trade_in' and a.entity_id = v_id
         and a.kind in ('photo', 'evidence')), '[]'::jsonb),
    'signature_id', (
      select a.id from app.attachments a
       where a.shop_id = ctx.shop_id and a.entity_type = 'trade_in' and a.entity_id = v_id and a.kind = 'signature'
       order by a.created_at desc, a.id desc
       limit 1),
    'unit_id', v_unit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_trade_in_quote · query. The table's price for a serialized
-- variant of the shop and a grade, less its deductions
-- (private.trade_in_quote): matrix_price and suggested are null when the
-- table has no price for them.
-- ---------------------------------------------------------------------------
create function api.get_trade_in_quote(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_variant uuid;
  v_grade text;
  v_battery int;
  v_missing jsonb;
  v_n int := 0;
  i int;
begin
  perform private.check_fields(p, array['variant_id', 'grade', 'battery_health_pct', 'missing_accessories']);
  ctx := private.begin_query('get_trade_in_quote', p);
  perform private.require_feature_ever('trade_in');
  perform private.require_any_perm(array['trade_in.create']);
  v_variant := private.get_uuid(p, 'variant_id', true);
  v_grade := private.get_text(p, 'grade', true, 20);
  v_battery := private.get_int(p, 'battery_health_pct', false, 0, 100);
  v_missing := p -> 'missing_accessories';
  if coalesce(jsonb_typeof(v_missing), 'null') <> 'null' then
    if jsonb_typeof(v_missing) <> 'array' then
      perform private.invalid('missing_accessories', 'type', to_jsonb('array'::text));
    end if;
    if jsonb_array_length(v_missing) > 20 then
      perform private.invalid('missing_accessories', 'max_items', to_jsonb(20));
    end if;
    for i in 0 .. jsonb_array_length(v_missing) - 1 loop
      if jsonb_typeof(v_missing -> i) <> 'string' or char_length(btrim(v_missing ->> i)) not between 1 and 60 then
        perform private.invalid('missing_accessories[' || i || ']', 'type', to_jsonb('string'::text));
      end if;
    end loop;
    v_n := (select count(distinct lower(btrim(e))) from jsonb_array_elements_text(v_missing) e);
  end if;
  if not exists (
    select 1 from app.variants v join app.products pr on pr.id = v.product_id
     where v.id = v_variant and v.shop_id = ctx.shop_id and pr.tracking = 'serialized') then
    perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_variant));
  end if;

  return private.ok(private.trade_in_quote(v_variant, v_grade, v_battery, v_n));
end
$$;

grant execute on function
  api.list_customers(jsonb),
  api.get_customer(jsonb),
  api.check_warranty(jsonb),
  api.get_returnable_lines(jsonb),
  api.list_trade_ins(jsonb),
  api.get_trade_in(jsonb),
  api.get_trade_in_quote(jsonb)
to authenticated;

grant execute on function
  private.customer_state(uuid, uuid)
to authenticated;
