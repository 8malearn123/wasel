-- M1's 13 queries (docs/contracts.md section 4, M1), and units and products
-- in search_global. Queries run as the caller (SECURITY INVOKER) under row
-- level security: a member reads their shop's rows, and the cost tables
-- answer only to cost.view, so every cost comes back null to everyone else
-- (invariant 12).
--
-- Lists are keyset-paged (contracts 1.2, private.read_page and paged). The
-- request's branch, when given, narrows units, movements, stocktakes and
-- receipts to it; stock in list_products is the branch's, else the shop's.

-- LIKE pattern for "contains", with the user's % and _ taken literally.
create function private.like_contains(p_q text) returns text
language sql immutable set search_path = ''
as $$ select '%' || replace(replace(replace(lower(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' $$;

-- A category and every category under it.
create function private.category_tree(p_category uuid) returns uuid[]
language sql stable set search_path = ''
as $$
  with recursive tree as (
    select c.id from app.categories c where c.id = p_category
    union
    select c.id from app.categories c join tree t on c.parent_id = t.id
  )
  select coalesce(array_agg(t.id), '{}') from tree t
$$;

-- What a customer pays for one at this price (1.7): the price when prices
-- include VAT, else the price with its VAT (none when the shop is not
-- registered), through private.price_lines like every amount.
create function private.shelf_price(p_shop uuid, p_price bigint, p_tax_category text) returns bigint
language sql stable set search_path = ''
as $$
  select (private.price_lines(
            jsonb_build_array(jsonb_build_object(
              'unit_price', p_price, 'qty', 1,
              'tax_category', case when s.vat_registered then p_tax_category else 'O' end)),
            jsonb_build_object('prices_include_vat', coalesce((
              select (x.config ->> 'prices_include_vat')::boolean
                from app.shop_settings x where x.shop_id = s.id and x.section = 'sales'), true)))
          -> 'totals' ->> 'amount_due')::bigint
    from app.shops s
   where s.id = p_shop
$$;

-- An optional array of enum values.
create function private.get_enums(p jsonb, p_key text, p_allowed text[], p_max int) returns text[]
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  out text[] := '{}';
  i int;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return null;
  end if;
  if jsonb_typeof(v) <> 'array' then
    perform private.invalid(p_key, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v) > p_max then
    perform private.invalid(p_key, 'max_items', to_jsonb(p_max));
  end if;
  for i in 0 .. jsonb_array_length(v) - 1 loop
    out := out || private.get_enum(jsonb_build_object('v', v -> i), 'v', true, p_allowed, p_key || '[' || i || '].');
  end loop;
  return out;
end
$$;

-- The shop's day boundaries for a date range (contracts 1.13: dates are the
-- shop's).
create function private.day_start(p_shop uuid, p_date date) returns timestamptz
language sql stable set search_path = ''
as $$ select p_date::timestamp at time zone s.timezone from app.shops s where s.id = p_shop $$;

-- ---------------------------------------------------------------------------
-- api.list_products · query
-- ---------------------------------------------------------------------------
create function api.list_products(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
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
                or lower(pr.name) like private.like_contains(v_q)
                or lower(coalesce(pr.brand, '')) like private.like_contains(v_q)
                or lower(coalesce(pr.model, '')) like private.like_contains(v_q)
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
-- api.get_product · query. Variants archived or not; stock in every branch
-- that has a row; the last 200 prices.
-- ---------------------------------------------------------------------------
create function api.get_product(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  pr app.products;
begin
  perform private.check_fields(p, array['product_id']);
  ctx := private.begin_query('get_product', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['catalog.view']);
  v_id := private.get_uuid(p, 'product_id', true);
  select * into pr from app.products x where x.id = v_id and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'product', 'id', v_id));
  end if;

  return private.ok(jsonb_build_object(
    'product', jsonb_build_object(
      'id', pr.id, 'kind', pr.kind, 'name', pr.name, 'brand', pr.brand, 'model', pr.model,
      'category_id', pr.category_id, 'tracking', pr.tracking, 'warranty_months', pr.warranty_months,
      'tac_codes', coalesce((select jsonb_agg(t.tac order by t.tac) from app.product_tac_codes t where t.product_id = pr.id),
                            '[]'::jsonb),
      'archived', pr.archived_at is not null, 'version', pr.version),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'product_id', v.product_id, 'label', private.variant_label(pr.name, v.storage, v.color, v.region),
               'color', v.color, 'storage', v.storage, 'region', v.region, 'sku', v.sku, 'barcode', v.barcode,
               'identity', v.identity, 'price', v.price, 'tax_category', v.tax_category,
               'reorder_point', v.reorder_point, 'avg_cost', c.avg_cost, 'archived', v.archived_at is not null,
               'version', v.version)
             order by private.variant_label(pr.name, v.storage, v.color, v.region) collate "und-x-icu", v.id)
        from app.variants v
        left join app.variant_costs c on c.variant_id = v.id
       where v.product_id = pr.id), '[]'::jsonb),
    'stock', coalesce((
      select jsonb_agg(jsonb_build_object(
               'variant_id', l.variant_id, 'branch_id', l.branch_id, 'on_hand', l.on_hand, 'reserved', l.reserved,
               'in_transit', l.in_transit, 'faulty', l.faulty)
             order by l.variant_id, b.ordinal)
        from app.stock_levels l
        join app.variants v on v.id = l.variant_id
        join app.branches b on b.id = l.branch_id
       where v.product_id = pr.id), '[]'::jsonb),
    'price_history', coalesce((
      select jsonb_agg(jsonb_build_object('variant_id', h.variant_id, 'price', h.price, 'at', h.at, 'by', h.by)
                       order by h.at desc, h.id)
        from (
          select ph.id, ph.variant_id, ph.price, ph.at, m.display_name as by
            from app.price_history ph
            join app.variants v on v.id = ph.variant_id
            left join app.memberships m on m.id = ph.member_id
           where v.product_id = pr.id
           order by ph.at desc, ph.id
           limit 200
        ) h), '[]'::jsonb)
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_units · query. Newest first. q: part of an IMEI or serial number.
-- ---------------------------------------------------------------------------
create function api.list_units(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_status text[];
  v_variant uuid;
  v_condition text;
  v_q text;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['status', 'variant_id', 'condition', 'q', 'page']);
  ctx := private.begin_query('list_units', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view']);
  v_status := private.get_enums(p, 'status', array[
    'in_stock', 'reserved', 'sold', 'in_repair', 'in_transfer', 'faulty', 'returned_to_supplier', 'written_off'], 8);
  v_variant := private.get_uuid(p, 'variant_id', false);
  v_condition := private.get_enum(p, 'condition', false, array['new', 'open_box', 'used', 'refurbished']);
  v_q := private.get_text(p, 'q', false, 64);
  if char_length(v_q) < 4 then
    perform private.invalid('q', 'min_length', to_jsonb(4));
  end if;
  v_page := private.read_page(p, array['ts', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.created_at, x.id))
                              order by x.created_at desc, x.id desc), '[]'::jsonb)
      from (
        select u.id, u.created_at,
               private.unit_json(u, v.price, case when u.condition = 'new' then c.avg_cost else uc.specific_cost end) as item
          from app.device_units u
          join app.variants v on v.id = u.variant_id
          left join app.variant_costs c on c.variant_id = u.variant_id
          left join app.unit_costs uc on uc.unit_id = u.id
         where u.shop_id = ctx.shop_id
           and (ctx.branch_id is null or u.branch_id = ctx.branch_id)
           and (v_status is null or u.status = any (v_status))
           and (v_variant is null or u.variant_id = v_variant)
           and (v_condition is null or u.condition = v_condition)
           and (v_q is null
                or u.imei1 like private.like_contains(v_q) or u.imei2 like private.like_contains(v_q)
                or lower(u.serial_no) like private.like_contains(v_q))
           and (v_after is null or (u.created_at, u.id) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::uuid))
         order by u.created_at desc, u.id desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_unit · query. By id or by either IMEI. The lifeline is the
-- device's events, oldest first; cost_delta is what receiving it cost
-- (null without cost.view). Sales, repairs and transfers add their links.
-- ---------------------------------------------------------------------------
create function api.get_unit(p jsonb) returns jsonb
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
               'cost_delta', case when e.type = 'received' then (
                 select c.acquisition_cost from app.unit_costs c where c.unit_id = e.unit_id) end,
               'details', e.details)
             order by e.seq)
        from app.unit_events e
        left join app.memberships m on m.id = e.member_id
       where e.unit_id = u.id), '[]'::jsonb),
    'warranty', jsonb_build_object('supplier_until', u.supplier_warranty_until, 'customer_until', null),
    'links', '{}'::jsonb
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.check_imei · query. Any text answers: valid is Luhn over 15 digits;
-- tac and suggestions only for a valid IMEI.
-- ---------------------------------------------------------------------------
create function api.check_imei(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_imei text;
  v_valid boolean;
  v_tac text;
begin
  perform private.check_fields(p, array['imei']);
  ctx := private.begin_query('check_imei', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view', 'trade_in.create']);
  v_imei := private.get_text(p, 'imei', true, 40);
  v_valid := private.imei_valid(v_imei);
  v_tac := case when v_valid then left(v_imei, 8) end;

  return private.ok(jsonb_build_object(
    'valid', v_valid,
    'tac', v_tac,
    'suggested_variants', coalesce((
      select jsonb_agg(jsonb_build_object('variant_id', x.id, 'label', x.label) order by x.label collate "und-x-icu", x.id)
        from (
          select v.id, private.variant_label(pr.name, v.storage, v.color, v.region) as label
            from app.product_tac_codes t
            join app.products pr on pr.id = t.product_id
            join app.variants v on v.product_id = pr.id
           where t.shop_id = ctx.shop_id and t.tac = v_tac and pr.archived_at is null and v.archived_at is null
           order by private.variant_label(pr.name, v.storage, v.color, v.region) collate "und-x-icu", v.id
           limit 10
        ) x), '[]'::jsonb),
    'existing_unit', (
      select jsonb_build_object('id', u.id, 'status', u.status, 'branch_id', u.branch_id)
        from app.unit_imeis r
        join app.device_units u on u.id = r.unit_id
       where r.shop_id = ctx.shop_id and r.imei = v_imei)
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_stock_levels · query. One row per variant and branch, zeros
-- included: the request's branch, or with all_branches every active branch
-- and any other that holds stock. Variants: the stocked ones, archived only
-- while they hold stock, or exactly variant_ids.
-- ---------------------------------------------------------------------------
create function api.get_stock_levels(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_all boolean;
  v_ids uuid[];
  v_low boolean;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['all_branches', 'variant_ids', 'low_stock_only', 'page']);
  ctx := private.begin_query('get_stock_levels', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view']);
  v_all := coalesce(private.get_bool(p, 'all_branches', false), false);
  v_ids := private.get_uuids(p, 'variant_ids', false, 500);
  v_low := coalesce(private.get_bool(p, 'low_stock_only', false), false);
  if not v_all and ctx.branch_id is null then
    perform private.invalid('branch_id', 'required');
  end if;
  v_page := private.read_page(p, array['text', 'uuid', 'int', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object(
             'item', jsonb_build_object(
               'variant_id', x.variant_id, 'branch_id', x.branch_id, 'label', x.label, 'on_hand', x.on_hand,
               'reserved', x.reserved, 'available', x.on_hand - x.reserved, 'in_transit', x.in_transit,
               'faulty', x.faulty, 'reorder_point', x.reorder_point),
             'key', jsonb_build_array(x.label, x.variant_id, x.ordinal, x.branch_id))
           order by x.label collate "und-x-icu", x.variant_id, x.ordinal, x.branch_id), '[]'::jsonb)
      from (
        select y.*
          from (
            select v.id as variant_id, private.variant_label(pr.name, v.storage, v.color, v.region) as label,
                   v.reorder_point, b.id as branch_id, b.ordinal,
                   coalesce(l.on_hand, 0) as on_hand, coalesce(l.reserved, 0) as reserved,
                   coalesce(l.in_transit, 0) as in_transit, coalesce(l.faulty, 0) as faulty,
                   v.archived_at is not null or pr.archived_at is not null as archived
              from app.variants v
              join app.products pr on pr.id = v.product_id and pr.tracking <> 'none'
              join app.branches b on b.shop_id = v.shop_id
              left join app.stock_levels l on l.variant_id = v.id and l.branch_id = b.id
             where v.shop_id = ctx.shop_id
               and case when v_all
                     then b.active or exists (select 1 from app.stock_levels l2
                                               where l2.branch_id = b.id and l2.on_hand + l2.in_transit + l2.faulty > 0)
                     else b.id = ctx.branch_id end
               and (v_ids is null or v.id = any (v_ids))
          ) y
         where (v_ids is not null or not y.archived or y.on_hand + y.in_transit + y.faulty > 0)
           and (not v_low or (y.reorder_point is not null and y.on_hand - y.reserved <= y.reorder_point))
           and (v_after is null
                or (y.label collate "und-x-icu", y.variant_id, y.ordinal, y.branch_id)
                   > ((v_after ->> 0) collate "und-x-icu", (v_after ->> 1)::uuid, (v_after ->> 2)::int,
                      (v_after ->> 3)::uuid))
         order by y.label collate "und-x-icu", y.variant_id, y.ordinal, y.branch_id
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_stock_movements · query. Newest first; from and to are the
-- shop's days.
-- ---------------------------------------------------------------------------
create function api.list_stock_movements(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_variant uuid;
  v_unit uuid;
  v_doc_type text;
  v_from date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['variant_id', 'unit_id', 'doc_type', 'from', 'to', 'page']);
  ctx := private.begin_query('list_stock_movements', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view']);
  v_variant := private.get_uuid(p, 'variant_id', false);
  v_unit := private.get_uuid(p, 'unit_id', false);
  v_doc_type := private.get_text(p, 'doc_type', false, 40);
  if v_doc_type !~ '^[a-z_]{1,40}$' then
    perform private.invalid('doc_type', 'format');
  end if;
  v_from := private.get_date(p, 'from', false);
  v_to := private.get_date(p, 'to', false);
  if v_to < v_from then
    perform private.invalid('to', 'min', to_jsonb(v_from));
  end if;
  v_start := private.day_start(ctx.shop_id, v_from);
  v_end := private.day_start(ctx.shop_id, v_to + 1);
  v_page := private.read_page(p, array['ts', 'int']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.at, x.seq))
                              order by x.at desc, x.seq desc), '[]'::jsonb)
      from (
        select m.at, m.seq, jsonb_build_object(
                 'id', m.id, 'at', m.at, 'branch_id', m.branch_id, 'variant_id', m.variant_id, 'unit_id', m.unit_id,
                 'qty', m.qty, 'bucket', m.bucket,
                 'document', jsonb_build_object('type', m.doc_type, 'id', m.doc_id,
                                                'no', private.document_no(m.doc_type, m.doc_id)),
                 'reason', m.reason, 'unit_cost', c.unit_cost, 'actor', mb.display_name) as item
          from app.stock_movements m
          left join app.stock_movement_costs c on c.movement_id = m.id
          left join app.memberships mb on mb.id = m.member_id
         where m.shop_id = ctx.shop_id
           and (ctx.branch_id is null or m.branch_id = ctx.branch_id)
           and (v_variant is null or m.variant_id = v_variant)
           and (v_unit is null or m.unit_id = v_unit)
           and (v_doc_type is null or m.doc_type = v_doc_type)
           and (v_start is null or m.at >= v_start)
           and (v_end is null or m.at < v_end)
           and (v_after is null or (m.at, m.seq) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::bigint))
         order by m.at desc, m.seq desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- What a stocktake shows the caller (3.8): a blind count hides what is
-- expected, and so the differences, from counters without stocktake.apply
-- until it is applied.
create function private.stocktake_revealed(s app.stocktakes) returns boolean
language sql stable set search_path = ''
as $$ select not s.blind or s.status = 'applied' or private.has_perm_in(s.shop_id, 'stocktake.apply') $$;

-- ---------------------------------------------------------------------------
-- api.list_stocktakes · query. Newest first. variances: lines with a
-- difference, once submitted and revealed.
-- ---------------------------------------------------------------------------
create function api.list_stocktakes(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_status text;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['status', 'page']);
  ctx := private.begin_query('list_stocktakes', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['stocktake.count']);
  v_status := private.get_enum(p, 'status', false, array['counting', 'submitted', 'applied', 'canceled']);
  v_page := private.read_page(p, array['ts', 'uuid']);
  v_limit := (v_page ->> 'limit')::int;
  v_after := v_page -> 'after';

  return private.ok(private.paged((
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.started_at, x.id))
                              order by x.started_at desc, x.id desc), '[]'::jsonb)
      from (
        select s.id, s.started_at, jsonb_build_object(
                 'id', s.id, 'stocktake_no', s.stocktake_no, 'status', s.status, 'scope', s.scope, 'blind', s.blind,
                 'branch_id', s.branch_id, 'started_at', s.started_at,
                 'variances', case when s.status in ('submitted', 'applied') and private.stocktake_revealed(s) then (
                   select count(*) from app.stocktake_lines l
                    where l.stocktake_id = s.id
                      and (l.variance <> 0 or cardinality(l.missing_unit_ids) + cardinality(l.found_unit_ids) > 0)) end
               ) as item
          from app.stocktakes s
         where s.shop_id = ctx.shop_id
           and (ctx.branch_id is null or s.branch_id = ctx.branch_id)
           and (v_status is null or s.status = v_status)
           and (v_after is null or (s.started_at, s.id) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::uuid))
         order by s.started_at desc, s.id desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_stocktake · query. While counting, counted is the count so far;
-- once submitted, the results. Hidden from blind counters (expected,
-- variance, missing devices, value): see private.stocktake_revealed.
-- value_delta: the line's difference at cost, null without cost.view.
-- ---------------------------------------------------------------------------
create function api.get_stocktake(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  s app.stocktakes;
  v_reveal boolean;
  v_cost boolean;
  v_done boolean;
  v_scans jsonb;
begin
  perform private.check_fields(p, array['stocktake_id']);
  ctx := private.begin_query('get_stocktake', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['stocktake.count']);
  v_id := private.get_uuid(p, 'stocktake_id', true);
  select * into s from app.stocktakes x where x.id = v_id and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'stocktake', 'id', v_id));
  end if;
  v_reveal := private.stocktake_revealed(s);
  v_cost := private.has_perm_in(ctx.shop_id, 'cost.view');
  v_done := s.status in ('submitted', 'applied');
  -- Per line: the devices scanned on hand or found, and the codes not expected.
  select coalesce(jsonb_object_agg(x.line_id, jsonb_build_object(
           'devices', x.devices, 'imeis', x.imeis, 'serials', x.serials)), '{}'::jsonb)
    into v_scans
    from (
      select y.line_id,
             count(distinct y.unit_id) filter (where y.state in ('expected', 'found')) as devices,
             coalesce(jsonb_agg(y.imei order by y.at, y.scan_id)
                        filter (where y.state <> 'expected' and y.imei is not null), '[]'::jsonb) as imeis,
             coalesce(jsonb_agg(y.serial_no order by y.at, y.scan_id)
                        filter (where y.state <> 'expected' and y.serial_no is not null), '[]'::jsonb) as serials
        from private.stocktake_scan_states(s.id) y
       where y.line_id is not null
       group by y.line_id
    ) x;

  return private.ok(jsonb_build_object(
    'stocktake', jsonb_build_object(
      'id', s.id, 'stocktake_no', s.stocktake_no, 'status', s.status, 'scope', s.scope, 'blind', s.blind,
      'note', s.note, 'branch_id', s.branch_id, 'started_by', s.started_by,
      'started_by_name', (select m.display_name from app.memberships m where m.id = s.started_by),
      'started_at', s.started_at, 'submitted_at', s.submitted_at, 'applied_at', s.applied_at,
      'canceled_at', s.canceled_at, 'cancel_reason', s.cancel_reason,
      'adjustment', (select jsonb_build_object('id', a.id, 'no', a.adjustment_no)
                       from app.stock_adjustments a where a.stocktake_id = s.id),
      -- Scans no line explains: codes no device has, devices of other variants.
      'unexpected', coalesce((
        select jsonb_agg(jsonb_build_object('imei', x.imei, 'serial_no', x.serial_no, 'unit_id', x.unit_id)
                         order by x.at, x.scan_id)
          from private.stocktake_scan_states(s.id) x
         where x.line_id is null), '[]'::jsonb)),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'variant_id', l.variant_id,
               'label', private.variant_label(pr.name, v.storage, v.color, v.region), 'tracking', pr.tracking,
               'expected', case when v_reveal then coalesce(l.expected, l.snapshot_expected) end,
               'counted', case when v_done then l.counted
                               when pr.tracking = 'serialized' then nullif((v_scans -> l.id::text ->> 'devices')::int, 0)
                               else cnt.qty end,
               'variance', case when v_reveal then l.variance end,
               'missing_unit_ids', case when v_reveal then to_jsonb(l.missing_unit_ids) else '[]'::jsonb end,
               'found_unit_ids', to_jsonb(l.found_unit_ids),
               'unexpected_imeis', coalesce(v_scans -> l.id::text -> 'imeis', '[]'::jsonb),
               'unexpected_serials', coalesce(v_scans -> l.id::text -> 'serials', '[]'::jsonb),
               'value_delta', case when v_reveal and v_done and v_cost then
                 case when pr.tracking = 'quantity' then l.variance::bigint * c.avg_cost
                      else coalesce((select sum(case when d.id = any (l.found_unit_ids) then 1 else -1 end
                                                * case when d.condition = 'new' then c.avg_cost else uc.specific_cost end)
                                       from app.device_units d
                                       left join app.unit_costs uc on uc.unit_id = d.id
                                      where d.id = any (l.missing_unit_ids || l.found_unit_ids)), 0) end end)
             order by private.variant_label(pr.name, v.storage, v.color, v.region) collate "und-x-icu", l.variant_id)
        from app.stocktake_lines l
        join app.variants v on v.id = l.variant_id
        join app.products pr on pr.id = v.product_id
        left join app.variant_costs c on c.variant_id = l.variant_id
        cross join lateral (
          select sum(k.qty)::int as qty from app.stocktake_counts k where k.line_id = l.id
        ) cnt
       where l.stocktake_id = s.id), '[]'::jsonb)
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_goods_receipts · query. Newest first. total_cost: what the
-- receipt's stock cost, null without cost.view.
-- ---------------------------------------------------------------------------
create function api.list_goods_receipts(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_supplier uuid;
  v_po uuid;
  v_from date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
  v_page jsonb;
  v_limit int;
  v_after jsonb;
begin
  perform private.check_fields(p, array['supplier_id', 'purchase_order_id', 'from', 'to', 'page']);
  ctx := private.begin_query('list_goods_receipts', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view']);
  v_supplier := private.get_uuid(p, 'supplier_id', false);
  v_po := private.get_uuid(p, 'purchase_order_id', false);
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
    select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'key', jsonb_build_array(x.at, x.id))
                              order by x.at desc, x.id desc), '[]'::jsonb)
      from (
        select r.id, r.at, jsonb_build_object(
                 'id', r.id, 'receipt_no', r.receipt_no, 'kind', r.kind, 'at', r.at, 'branch_id', r.branch_id,
                 'supplier_id', r.supplier_id, 'supplier_ref', r.supplier_ref,
                 'lines', (select count(*) from app.goods_receipt_lines l where l.receipt_id = r.id),
                 'total_cost', (select sum(m.qty::bigint * c.unit_cost)
                                  from app.stock_movements m
                                  join app.stock_movement_costs c on c.movement_id = m.id
                                 where m.doc_id = r.id and m.bucket = 'on_hand')) as item
          from app.goods_receipts r
         where r.shop_id = ctx.shop_id
           and (ctx.branch_id is null or r.branch_id = ctx.branch_id)
           and (v_supplier is null or r.supplier_id = v_supplier)
           and (v_po is null or r.purchase_order_id = v_po)
           and (v_start is null or r.at >= v_start)
           and (v_end is null or r.at < v_end)
           and (v_after is null or (r.at, r.id) < ((v_after ->> 0)::timestamptz, (v_after ->> 1)::uuid))
         order by r.at desc, r.id desc
         limit v_limit + 1
      ) x
  ), v_limit));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_goods_receipt · query. A line's unit_cost: what one cost, null
-- without cost.view.
-- ---------------------------------------------------------------------------
create function api.get_goods_receipt(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  r app.goods_receipts;
begin
  perform private.check_fields(p, array['receipt_id']);
  ctx := private.begin_query('get_goods_receipt', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['inventory.view']);
  v_id := private.get_uuid(p, 'receipt_id', true);
  select * into r from app.goods_receipts x where x.id = v_id and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'goods_receipt', 'id', v_id));
  end if;

  return private.ok(jsonb_build_object(
    'receipt', jsonb_build_object(
      'id', r.id, 'receipt_no', r.receipt_no, 'kind', r.kind, 'at', r.at, 'branch_id', r.branch_id,
      'supplier_id', r.supplier_id, 'purchase_order_id', r.purchase_order_id, 'rma_return_id', r.rma_return_id,
      'supplier_ref', r.supplier_ref, 'note', r.note,
      'member', (select m.display_name from app.memberships m where m.id = r.member_id),
      'total_cost', (select sum(m.qty::bigint * c.unit_cost)
                       from app.stock_movements m
                       join app.stock_movement_costs c on c.movement_id = m.id
                      where m.doc_id = r.id and m.bucket = 'on_hand')),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'line_no', l.line_no, 'variant_id', l.variant_id,
               'label', private.variant_label(pr.name, v.storage, v.color, v.region), 'qty', l.qty,
               'unit_cost', (select max(c.unit_cost)
                               from app.stock_movements m
                               join app.stock_movement_costs c on c.movement_id = m.id
                              where m.doc_id = r.id and m.doc_line_id = l.id),
               'unit_ids', coalesce((select jsonb_agg(m.unit_id order by m.seq)
                                       from app.stock_movements m
                                      where m.doc_id = r.id and m.doc_line_id = l.id and m.unit_id is not null),
                                    '[]'::jsonb))
             order by l.line_no)
        from app.goods_receipt_lines l
        join app.variants v on v.id = l.variant_id
        join app.products pr on pr.id = v.product_id
       where l.receipt_id = r.id), '[]'::jsonb)
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_label_data · query. Data only; the app draws the labels. price is
-- what the customer pays (private.shelf_price); a device's own price when it
-- has one.
-- ---------------------------------------------------------------------------
create function api.get_label_data(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_items jsonb;
  v_el jsonb;
  v_path text;
  v_variant uuid;
  v_unit uuid;
  v_copies int;
  v_labels jsonb := '[]'::jsonb;
  v_label jsonb;
  i int;
begin
  perform private.check_fields(p, array['items']);
  ctx := private.begin_query('get_label_data', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['catalog.view']);
  v_items := p -> 'items';
  if v_items is null or jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    perform private.invalid('items', 'min_items', to_jsonb(1));
  end if;
  if jsonb_array_length(v_items) > 200 then
    perform private.invalid('items', 'max_items', to_jsonb(200));
  end if;
  for i in 0 .. jsonb_array_length(v_items) - 1 loop
    v_path := 'items[' || i || '].';
    v_el := private.require_object(v_items -> i, 'items[' || i || ']');
    perform private.check_fields(v_el, array['variant_id', 'unit_id', 'copies'], v_path);
    v_variant := private.get_uuid(v_el, 'variant_id', false, v_path);
    v_unit := private.get_uuid(v_el, 'unit_id', false, v_path);
    if v_variant is null and v_unit is null then
      perform private.invalid(v_path || 'variant_id', 'required');
    end if;
    if v_variant is not null and v_unit is not null then
      perform private.invalid(v_path || 'unit_id', 'not_allowed');
    end if;
    v_copies := coalesce(private.get_int(v_el, 'copies', false, 1, 100, v_path), 1);
    v_label := null;
    if v_unit is not null then
      select jsonb_build_object(
               'title', private.variant_label(pr.name, v.storage, v.color, v.region),
               'price', private.shelf_price(ctx.shop_id, coalesce(u.price, v.price), v.tax_category),
               'barcode', v.barcode, 'imei', u.imei1, 'serial_no', u.serial_no, 'sku', v.sku, 'copies', v_copies)
        into v_label
        from app.device_units u
        join app.variants v on v.id = u.variant_id
        join app.products pr on pr.id = v.product_id
       where u.id = v_unit and u.shop_id = ctx.shop_id;
      if v_label is null then
        perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', v_unit, 'field', v_path || 'unit_id'));
      end if;
    else
      select jsonb_build_object(
               'title', private.variant_label(pr.name, v.storage, v.color, v.region),
               'price', private.shelf_price(ctx.shop_id, v.price, v.tax_category),
               'barcode', v.barcode, 'imei', null, 'serial_no', null, 'sku', v.sku, 'copies', v_copies)
        into v_label
        from app.variants v
        join app.products pr on pr.id = v.product_id
       where v.id = v_variant and v.shop_id = ctx.shop_id;
      if v_label is null then
        perform private.raise('not_found', jsonb_build_object(
          'entity', 'variant', 'id', v_variant, 'field', v_path || 'variant_id'));
      end if;
    end if;
    v_labels := v_labels || jsonb_build_array(v_label);
  end loop;
  return private.ok(jsonb_build_object('labels', v_labels));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_categories · query. archived: the archived ones instead.
-- ---------------------------------------------------------------------------
create function api.list_categories(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_archived boolean;
begin
  perform private.check_fields(p, array['archived']);
  ctx := private.begin_query('list_categories', p);
  perform private.require_feature_ever('inventory');
  perform private.require_any_perm(array['catalog.view']);
  v_archived := coalesce(private.get_bool(p, 'archived', false), false);
  return private.ok(jsonb_build_object('categories', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'parent_id', c.parent_id)
                     order by c.name collate "und-x-icu", c.id)
      from app.categories c
     where c.shop_id = ctx.shop_id and (c.archived_at is not null) = v_archived), '[]'::jsonb)));
end
$$;

-- ---------------------------------------------------------------------------
-- api.search_global · query (M0's, with M1's types). Each type answers only
-- to its permission: unit to inventory.view (an IMEI or serial number, or
-- part of one), product to catalog.view (name, brand or model, or a SKU or
-- barcode exactly). Up to 10 of each.
-- ---------------------------------------------------------------------------
create or replace function api.search_global(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
  v_types text[];
  v_units jsonb := '[]'::jsonb;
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
                 'subtitle', concat_ws(' · ', coalesce(u.imei1, u.serial_no), u.status),
                 'branch_id', u.branch_id) as r,
               case when v_q in (u.imei1, u.imei2) or upper(v_q) = upper(u.serial_no) then 0 else 1 end as o1,
               u.created_at as o2, u.id as o3
          from app.device_units u
          join app.variants v on v.id = u.variant_id
          join app.products pr on pr.id = v.product_id
         where u.shop_id = ctx.shop_id
           and (u.imei1 like private.like_contains(v_q) or u.imei2 like private.like_contains(v_q)
                or lower(u.serial_no) like private.like_contains(v_q))
         order by o1, o2 desc, o3
         limit 10
      ) x;
  end if;

  if (v_types is null or 'product' = any (v_types)) and private.has_perm_in(ctx.shop_id, 'catalog.view') then
    select coalesce(jsonb_agg(x.r order by x.o1, x.o2 collate "und-x-icu", x.o3), '[]'::jsonb) into v_products
      from (
        select jsonb_build_object(
                 'type', 'product', 'id', pr.id, 'title', pr.name,
                 'subtitle', concat_ws(' · ', pr.brand, pr.model), 'branch_id', null) as r,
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

  return private.ok(jsonb_build_object('results', v_units || v_products));
end
$$;

grant execute on function
  api.list_products(jsonb),
  api.get_product(jsonb),
  api.list_units(jsonb),
  api.get_unit(jsonb),
  api.check_imei(jsonb),
  api.get_stock_levels(jsonb),
  api.list_stock_movements(jsonb),
  api.list_stocktakes(jsonb),
  api.get_stocktake(jsonb),
  api.list_goods_receipts(jsonb),
  api.get_goods_receipt(jsonb),
  api.get_label_data(jsonb),
  api.list_categories(jsonb)
to authenticated;

-- The helpers above that the queries call as `authenticated`.
grant execute on function
  private.like_contains(text),
  private.category_tree(uuid),
  private.shelf_price(uuid, bigint, text),
  private.get_enums(jsonb, text, text[], int),
  private.day_start(uuid, date),
  private.stocktake_revealed(app.stocktakes),
  private.stocktake_scan_states(uuid)
to authenticated;
