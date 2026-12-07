-- M2's nine queries (docs/contracts.md section 4, M2), and documents in
-- api.search_global. Queries run as the caller (SECURITY INVOKER) under row
-- level security: a member reads the sales, shifts and cash of their own
-- branches (2.3, D32), and line costs only with cost.view (invariant 12).
--
-- The till's queries (price_cart, search_sellables, get_pos_context) work
-- in the request's branch, which they need.

-- The request's branch, which the till's queries need.
create function private.query_branch(ctx private.command_ctx) returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  if ctx.branch_id is null then
    perform private.invalid('branch_id', 'required');
  end if;
  return ctx.branch_id;
end
$$;

-- A member with pos.sell and without sales.view_all sees the documents of
-- shifts not yet closed: their shift's, whoever rang them up (contracts M2,
-- list_sales_documents). A sale away from the till has no shift and is in
-- the full ledger only; an in-store one always has its drawer's (invariant 6).
create function private.document_visible(p_all boolean, p_sale uuid) returns boolean
language sql stable set search_path = ''
as $$
  select p_all or exists (
    select 1 from app.sales s
      join app.shifts sh on sh.id = s.shift_id
     where s.id = p_sale and sh.status <> 'closed')
$$;

-- ---------------------------------------------------------------------------
-- api.price_cart · query. Prices the cart exactly as complete_sale will
-- (private.cart_resolve and private.cart_price): what is not available
-- comes back in line_errors instead of failing, and approvals_needed lists
-- what the caller's grant does not cover.
-- ---------------------------------------------------------------------------
create function api.price_cart(p jsonb) returns jsonb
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
  perform private.check_fields(p, array['lines', 'customer_id', 'doc_discount', 'coupon_code', 'redeem_points', 'trade_in_ids']);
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
      ctx.shop_id, (v_priced ->> 'discount_bp')::int, (v_priced ->> 'overrides')::int)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.search_sellables · query. A scanned IMEI or serial number finds its
-- device anywhere in the shop (available_here 0 when it cannot be sold
-- here); a SKU or barcode finds its variant exactly; text finds variants by
-- name, brand, model or label, and the used, refurbished and open-box
-- devices of those variants on sale here. Exact matches first. price is
-- what the customer pays for one (private.shelf_price).
-- ---------------------------------------------------------------------------
create function api.search_sellables(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_q text;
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
  v_like := private.like_contains(v_q);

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
               and (u.imei1 = v_q or u.imei2 = v_q or upper(u.serial_no) = upper(v_q))
            union all
            -- A variant by its SKU or barcode, or by text.
            select case when upper(v.sku) = upper(v_q) or upper(v.barcode) = upper(v_q) then 1 else 2 end,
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
               and (upper(v.sku) = upper(v_q) or upper(v.barcode) = upper(v_q)
                    or lower(lbl.t) like v_like or lower(coalesce(pr.brand, '')) like v_like
                    or lower(coalesce(pr.model, '')) like v_like)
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
               and (lower(lbl.t) like v_like or lower(coalesce(pr.brand, '')) like v_like
                    or lower(coalesce(pr.model, '')) like v_like)
               and v_q is distinct from u.imei1 and v_q is distinct from u.imei2
               and upper(v_q) is distinct from upper(u.serial_no)
          ) y
         order by y.rank, y.label collate "und-x-icu", y.id
         limit v_limit
      ) x), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_pos_context · query. What the till needs when it opens: the
-- branch's active drawers, the shift of the chosen drawer (not closed: a
-- counted one blocks selling until it is closed), the tenders, the caller's
-- limits, and what the receipt prints (the settings, the shop, the branch).
-- ---------------------------------------------------------------------------
create function api.get_pos_context(p jsonb) returns jsonb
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
    'tenders', jsonb_build_array('cash', 'card', 'bank_transfer'),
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
-- api.list_parked_carts · query. The request's branch's carts, else those of
-- the caller's branches; each with its lines, to put back in the till.
-- ---------------------------------------------------------------------------
create function api.list_parked_carts(p jsonb) returns jsonb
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
             'id', c.id, 'label', c.label, 'note', c.note, 'customer_name', null,
             'lines', jsonb_array_length(c.lines), 'items', c.lines, 'parked_at', c.parked_at,
             'by', (select m.display_name from app.memberships m where m.id = c.member_id), 'branch_id', c.branch_id)
           order by c.parked_at desc, c.id desc)
      from app.parked_carts c
     where c.shop_id = ctx.shop_id and (ctx.branch_id is null or c.branch_id = ctx.branch_id)), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_shift · query. The X report of a shift not closed, the Z report of
-- a closed one, from the same totals. Blind (3.4): until the close, whoever
-- lacks shift.review sees no amount the drawer should hold, nor what came
-- in and went out of it, nor the amounts of the cash movements or the
-- totals of the shift's documents (from which it would follow), nor a
-- count's variance; the movements themselves, the documents' number and
-- whether each count was within tolerance stay. Every count stays in the
-- history. A cashier reads their own shifts; shift.review reads every shift
-- of their branches.
-- ---------------------------------------------------------------------------
create function api.get_shift(p jsonb) returns jsonb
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
                from app.sales sa
                join app.tax_documents d on d.sale_id = sa.id
               where sa.shift_id = s.id
               group by d.type_code) x), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_shifts · query. Newest first. sales: the invoices of the shift's
-- sales; variance: the closed shift's, or the last count's, null before it.
-- ---------------------------------------------------------------------------
create function api.list_shifts(p jsonb) returns jsonb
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
                 'sales', coalesce((select sum(d.amount_due) from app.sales sa
                                      join app.tax_documents d on d.sale_id = sa.id and d.type_code = 388
                                     where sa.shift_id = s.id), 0),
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
-- api.list_sales_documents · query. The one sales ledger (invariant 9),
-- newest first. Customers arrive with M3: no document has one yet.
-- ---------------------------------------------------------------------------
create function api.list_sales_documents(p jsonb) returns jsonb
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
    perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_id));
  end if;
  v_shift := private.get_uuid(p, 'shift_id', false);
  v_q := private.get_text(p, 'q', false, 40);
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
                 'channel', sa.channel, 'customer_name', null, 'branch_id', d.branch_id) as item
          from app.tax_documents d
          left join app.sales sa on sa.id = d.sale_id
         where d.shop_id = ctx.shop_id
           and (ctx.branch_id is null or d.branch_id = ctx.branch_id)
           and private.document_visible(v_all, d.sale_id)
           and (v_types is null or d.type_code = any (v_types))
           and (v_channels is null or sa.channel = any (v_channels))
           and (v_shift is null or sa.shift_id = v_shift)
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
-- api.get_document · query. The whole document, to show and to print (80mm
-- or A4, get_pos_context's receipt settings): its lines with the cost they
-- were sold at (null without cost.view), the payments with the cash handed
-- over and the change, the seller and buyer as issued, ZATCA's state and
-- QR, and the sale's drawer and cashier.
-- ---------------------------------------------------------------------------
create function api.get_document(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_no text;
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
  if not found or not private.document_visible(private.has_perm_in(ctx.shop_id, 'sales.view_all'), d.sale_id) then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', coalesce(v_id::text, v_no)));
  end if;

  return private.ok(jsonb_build_object(
    'document', private.document_summary(d),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'line_no', l.line_no, 'variant_id', l.variant_id, 'unit_id', l.unit_id, 'description', l.description,
               'qty', l.qty, 'unit_price', l.unit_price, 'gross', l.gross, 'line_discount', l.line_discount,
               'doc_discount', l.doc_discount, 'discount', l.discount, 'amount', l.amount, 'net', l.net, 'vat', l.vat,
               'total', l.total, 'vat_rate_bp', l.vat_rate_bp, 'tax_category', l.tax_category,
               'discount_reason', l.discount_reason, 'promotion_ids', '[]'::jsonb, 'warnings', '[]'::jsonb,
               'cost_at_sale', c.cost, 'original_line_id', l.original_line_id, 'disposition', null)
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
       where x.document_id = d.id), '[]'::jsonb),
    'seller', d.seller_snapshot,
    'buyer', d.buyer_snapshot,
    'references', '[]'::jsonb,
    'credited', 0,
    'zatca', (
      select jsonb_build_object(
               'status', coalesce((array_agg(z.status order by z.attempt desc))[1], 'not_applicable'),
               'qr_tlv', (array_agg(z.qr_tlv order by z.attempt desc))[1],
               'attempts', count(z.id))
        from app.zatca_documents z
       where z.document_id = d.id),
    'reason', d.reason_text,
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
-- api.get_today · query («اليوم», 1.14). The request's branch, or with
-- all_branches (or no branch) the caller's branches. Each section answers
-- to its permission: sales, tenders and returns to sales.view_all or
-- reports.view; profit to cost.view as well (line_costs); open shifts to
-- the till's roles; low stock to inventory.view; shifts awaiting review
-- (counted, and private.shift_needs_review) to shift.review; e-invoicing to
-- shop.settings or reports.vat in a
-- VAT-registered shop. Repairs (M4) and orders (M9) are null until then.
-- ---------------------------------------------------------------------------
create function api.get_today(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_today date;
  v_pos boolean;
  v_sales boolean;
  v_stats record;
begin
  perform private.check_fields(p, array['all_branches']);
  ctx := private.begin_query('get_today', p);
  v_branch := case when coalesce(private.get_bool(p, 'all_branches', false), false) then null else ctx.branch_id end;
  v_today := (select (private.clock_now() at time zone s.timezone)::date from app.shops s where s.id = ctx.shop_id);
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
    'profit', case when v_sales and private.has_perm_in(ctx.shop_id, 'cost.view') then v_stats.net - coalesce((
      select sum(c.cost)
        from app.tax_documents d
        join app.tax_document_lines l on l.document_id = d.id
        join app.line_costs c on c.line_id = l.id
       where d.shop_id = ctx.shop_id and d.type_code = 388
         and d.issued_at >= private.day_start(ctx.shop_id, v_today)
         and d.issued_at < private.day_start(ctx.shop_id, v_today + 1)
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
-- api.search_global · query (M0's, with M1's types and now M2's). A
-- document answers to sales.view_all, or to pos.sell for the documents of
-- shifts not closed (as list_sales_documents): part of its number, three
-- characters at least, in the caller's branches.
--
-- Each result: { type, id, title, subtitle, status, branch_id }. subtitle is
-- for people and never one of the database's codes; status is the code, for
-- the app to name, null where the type has none. A device: its IMEI (or
-- serial number) and its branch's name, and its status (3.9). A document:
-- its branch's name, and its zatca_status as DocumentSummary has it (3.1:
-- the last attempt's, 'not_applicable' in a shop not registered for VAT). A
-- product: its brand and model, and no status.
-- ---------------------------------------------------------------------------
create or replace function api.search_global(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
  v_types text[];
  v_all boolean;
  v_units jsonb := '[]'::jsonb;
  v_documents jsonb := '[]'::jsonb;
  v_products jsonb := '[]'::jsonb;
begin
  perform private.check_fields(p, array['q', 'types']);
  ctx := private.begin_query('search_global', p);
  v_q := private.get_text(p, 'q', true, 200);
  if char_length(v_q) < 2 then
    perform private.invalid('q', 'min_length', to_jsonb(2));
  end if;
  v_types := private.get_enums(p, 'types', array['unit', 'document', 'customer', 'product', 'repair', 'order'], 6);

  if (v_types is null or 'unit' = any (v_types)) and char_length(v_q) >= 4
     and private.has_perm_in(ctx.shop_id, 'inventory.view') then
    select coalesce(jsonb_agg(x.r order by x.o1, x.o2 desc, x.o3), '[]'::jsonb) into v_units
      from (
        select jsonb_build_object(
                 'type', 'unit', 'id', u.id,
                 'title', private.variant_label(pr.name, v.storage, v.color, v.region),
                 'subtitle', concat_ws(' · ', coalesce(u.imei1, u.serial_no), b.name),
                 'status', u.status,
                 'branch_id', u.branch_id) as r,
               case when v_q in (u.imei1, u.imei2) or upper(v_q) = upper(u.serial_no) then 0 else 1 end as o1,
               u.created_at as o2, u.id as o3
          from app.device_units u
          join app.variants v on v.id = u.variant_id
          join app.products pr on pr.id = v.product_id
          left join app.branches b on b.id = u.branch_id
         where u.shop_id = ctx.shop_id
           and (u.imei1 like private.like_contains(v_q) or u.imei2 like private.like_contains(v_q)
                or lower(u.serial_no) like private.like_contains(v_q))
         order by o1, o2 desc, o3
         limit 10
      ) x;
  end if;

  if (v_types is null or 'document' = any (v_types)) and char_length(v_q) >= 3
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
               case when upper(d.document_no) = upper(v_q) then 0 else 1 end as o1,
               d.issued_at as o2, d.id as o3
          from app.tax_documents d
          left join app.branches b on b.id = d.branch_id
         where d.shop_id = ctx.shop_id
           and lower(d.document_no) like private.like_contains(v_q)
           and private.document_visible(v_all, d.sale_id)
         order by o1, o2 desc, o3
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
           and (lower(pr.name) like private.like_contains(v_q)
                or lower(coalesce(pr.brand, '')) like private.like_contains(v_q)
                or lower(coalesce(pr.model, '')) like private.like_contains(v_q)
                or exists (select 1 from app.variants v
                            where v.product_id = pr.id
                              and (upper(v.sku) = upper(v_q) or upper(v.barcode) = upper(v_q))))
         order by o1, pr.name collate "und-x-icu", pr.id
         limit 10
      ) x;
  end if;

  return private.ok(jsonb_build_object('results', v_units || v_documents || v_products));
end
$$;

grant execute on function
  api.price_cart(jsonb),
  api.search_sellables(jsonb),
  api.get_pos_context(jsonb),
  api.list_parked_carts(jsonb),
  api.get_shift(jsonb),
  api.list_shifts(jsonb),
  api.list_sales_documents(jsonb),
  api.get_document(jsonb),
  api.get_today(jsonb)
to authenticated;

grant execute on function
  private.query_branch(private.command_ctx),
  private.document_visible(boolean, uuid)
to authenticated;
