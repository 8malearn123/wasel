-- M1's 16 commands (docs/contracts.md section 4, M1): the catalog, receiving,
-- devices, adjustments, stocktakes and imports.
--
-- Commands: SECURITY DEFINER, volatile, through begin_command and
-- finish_command, in the check order of 1.4. Locks follow 1.11: the approver,
-- the shop's IMEI lock, the devices by id, stock_levels by (variant_id,
-- branch_id), variant_costs by variant_id, and the document's number last.

-- ---------------------------------------------------------------------------
-- Readers and checks the commands share.
-- ---------------------------------------------------------------------------

-- A variant's fields (create_product, save_variant, import_batch), checked.
-- p_base: the variant as it is (an update) or null (a new one); a field
-- absent from p keeps its base value, and null clears it. Returns { color,
-- storage, region, sku, barcode, identity, price, tax_category,
-- reorder_point }.
create function private.read_variant(p jsonb, p_tracking text, p_base jsonb, p_path text default '') returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v jsonb := coalesce(p_base, jsonb_build_object(
    'identity', case when p_tracking = 'serialized' then null else 'none' end, 'tax_category', 'S'));
  k text;
  t text;
  n bigint;
begin
  foreach k in array array['color', 'storage', 'region'] loop
    if p ? k then
      v := v || jsonb_build_object(k, private.get_text(p, k, false, 60, p_path));
    end if;
  end loop;
  if p ? 'sku' then
    t := private.get_text(p, 'sku', false, 64, p_path);
    if t !~ '^\S{1,64}$' then
      perform private.invalid(p_path || 'sku', 'format');
    end if;
    v := v || jsonb_build_object('sku', t);
  end if;
  if p ? 'barcode' then
    t := private.get_text(p, 'barcode', false, 64, p_path);
    if t !~ '^[!-~]{1,64}$' then
      perform private.invalid(p_path || 'barcode', 'format');
    end if;
    v := v || jsonb_build_object('barcode', t);
  end if;
  if p ? 'identity' then
    v := v || jsonb_build_object('identity',
      private.get_enum(p, 'identity', true, array['imei', 'imei_dual', 'serial', 'none'], p_path));
  end if;
  if v ->> 'identity' is null then
    perform private.invalid(p_path || 'identity', 'required');
  end if;
  -- Serialized products identify each device; the others none (1.11).
  if (p_tracking = 'serialized') <> (v ->> 'identity' in ('imei', 'imei_dual', 'serial')) then
    perform private.invalid(p_path || 'identity', 'tracking', case when p_tracking = 'serialized'
      then to_jsonb(array['imei', 'imei_dual', 'serial']) else to_jsonb(array['none']) end);
  end if;
  if p ? 'price' or p_base is null then
    n := private.get_int(p, 'price', true, 0, null, p_path);
    if n > 10000000 then
      perform private.raise('amount_out_of_range', jsonb_build_object('field', p_path || 'price', 'max', 10000000));
    end if;
    v := v || jsonb_build_object('price', n);
  end if;
  if p ? 'tax_category' then
    v := v || jsonb_build_object('tax_category',
      coalesce(private.get_enum(p, 'tax_category', false, array['S', 'Z', 'E', 'O'], p_path), 'S'));
  end if;
  if p ? 'reorder_point' then
    v := v || jsonb_build_object('reorder_point', private.get_int(p, 'reorder_point', false, 0, 1000000, p_path));
  end if;
  return v;
end
$$;

-- TAC codes: 8 digits each, at most 50, none repeated.
create function private.read_tac_codes(p jsonb, p_key text) returns text[]
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  out text[] := '{}';
  i int;
  t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return out;
  end if;
  if jsonb_typeof(v) <> 'array' then
    perform private.invalid(p_key, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v) > 50 then
    perform private.invalid(p_key, 'max_items', to_jsonb(50));
  end if;
  for i in 0 .. jsonb_array_length(v) - 1 loop
    t := v ->> i;
    if jsonb_typeof(v -> i) <> 'string' or t !~ '^[0-9]{8}$' then
      perform private.invalid(p_key || '[' || i || ']', 'format', to_jsonb('^[0-9]{8}$'::text));
    end if;
    if t = any (out) then
      perform private.invalid(p_key || '[' || i || ']', 'duplicate');
    end if;
    out := out || t;
  end loop;
  return out;
end
$$;

-- SKUs and barcodes are one namespace per shop, case-insensitive: sku_taken.
-- p_codes: [{ code, field, owner }]. owner tells one variant from another, so
-- a variant's SKU may be its own barcode; existing variants are their id.
create function private.check_variant_codes(p_shop uuid, p_codes jsonb) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_field text;
begin
  select c.value ->> 'field' into v_field
    from jsonb_array_elements(p_codes) with ordinality as c(value, ord)
   where c.value ->> 'code' is not null
     and (exists (select 1 from jsonb_array_elements(p_codes) with ordinality as d(value, ord)
                   where d.ord < c.ord and upper(d.value ->> 'code') = upper(c.value ->> 'code')
                     and d.value ->> 'owner' <> c.value ->> 'owner')
          or exists (select 1 from app.variants v
                      where v.shop_id = p_shop and v.id::text <> c.value ->> 'owner'
                        and (upper(v.sku) = upper(c.value ->> 'code') or upper(v.barcode) = upper(c.value ->> 'code'))))
   order by c.ord
   limit 1;
  if v_field is not null then
    perform private.raise('sku_taken', jsonb_build_object('field', v_field));
  end if;
end
$$;

-- Another variant of the product with the same storage, color and region.
create function private.variant_attributes_taken(p_product uuid, p_v jsonb, p_except uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from app.variants v
     where v.product_id = p_product and v.id is distinct from p_except
       and lower(coalesce(v.storage, '')) = lower(coalesce(p_v ->> 'storage', ''))
       and lower(coalesce(v.color, '')) = lower(coalesce(p_v ->> 'color', ''))
       and lower(coalesce(v.region, '')) = lower(coalesce(p_v ->> 'region', '')))
$$;

-- Product kind and tracking (1.11): a device is serialized, a service is not
-- stocked, accessories and parts are serialized or counted.
create function private.check_tracking(p_kind text, p_tracking text) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if p_kind = 'device' and p_tracking <> 'serialized' then
    perform private.invalid('tracking', 'kind', to_jsonb(array['serialized']));
  end if;
  if p_kind = 'service' and p_tracking <> 'none' then
    perform private.invalid('tracking', 'kind', to_jsonb(array['none']));
  end if;
  if p_kind in ('accessory', 'part') and p_tracking = 'none' then
    perform private.invalid('tracking', 'kind', to_jsonb(array['serialized', 'quantity']));
  end if;
end
$$;

-- A stocked variant of the shop: not_found, or not stocked (a service). With
-- p_action, it may not be archived (state_conflict).
create function private.stock_variant(p_shop uuid, p_variant uuid, p_field text, p_action text) returns app.variants
language plpgsql stable security definer set search_path = ''
as $$
declare
  v app.variants;
  x app.products;
begin
  select * into v from app.variants w where w.id = p_variant and w.shop_id = p_shop;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', p_variant, 'field', p_field));
  end if;
  select * into x from app.products y where y.id = v.product_id;
  if x.tracking = 'none' then
    perform private.invalid(p_field, 'not_stocked');
  end if;
  if p_action is not null and (v.archived_at is not null or x.archived_at is not null) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', p_action, 'entity', 'variant', 'state', 'archived', 'field', p_field));
  end if;
  return v;
end
$$;

-- A device received (receive_goods, import_batch), checked against its
-- variant's identity, with a new id.
create function private.read_receipt_unit(u jsonb, p_identity text, p_path text) returns jsonb
language plpgsql volatile set search_path = ''
as $$
declare
  v_imei1 text;
  v_imei2 text;
  v_serial text;
  v_condition text;
  v_price bigint;
begin
  perform private.check_fields(u, array[
    'imei1', 'imei2', 'serial_no', 'condition', 'grade', 'price', 'supplier_warranty_until'], p_path);
  v_imei1 := private.get_text(u, 'imei1', false, 40, p_path);
  v_imei2 := private.get_text(u, 'imei2', false, 40, p_path);
  if v_imei1 is not null then
    perform private.validate_imei(v_imei1, p_path || 'imei1');
  end if;
  if v_imei2 is not null then
    perform private.validate_imei(v_imei2, p_path || 'imei2');
  end if;
  if p_identity in ('imei', 'imei_dual') and v_imei1 is null then
    perform private.raise('imei_required', jsonb_build_object('field', p_path || 'imei1'));
  end if;
  if p_identity = 'imei_dual' and v_imei2 is null then
    perform private.raise('imei_required', jsonb_build_object('field', p_path || 'imei2'));
  end if;
  if v_imei2 is not null and v_imei1 is null then
    perform private.invalid(p_path || 'imei1', 'required');
  end if;
  if v_imei1 = v_imei2 then
    perform private.invalid(p_path || 'imei2', 'same_as_imei1');
  end if;
  v_serial := private.get_text(u, 'serial_no', false, 64, p_path);
  if v_serial !~ '^\S{1,64}$' then
    perform private.invalid(p_path || 'serial_no', 'format');
  end if;
  if p_identity = 'serial' and v_serial is null then
    perform private.invalid(p_path || 'serial_no', 'required');
  end if;
  v_condition := private.get_enum(u, 'condition', true, array['new', 'open_box', 'used', 'refurbished'], p_path);
  v_price := private.get_int(u, 'price', false, 0, null, p_path);
  if v_price > 10000000 then
    perform private.raise('amount_out_of_range', jsonb_build_object('field', p_path || 'price', 'max', 10000000));
  end if;
  -- A new device sells at its variant's price.
  if v_price is not null and v_condition = 'new' then
    perform private.invalid(p_path || 'price', 'condition', to_jsonb(array['open_box', 'used', 'refurbished']));
  end if;
  return jsonb_build_object(
    'id', gen_random_uuid(), 'imei1', v_imei1, 'imei2', v_imei2, 'serial_no', v_serial, 'condition', v_condition,
    'grade', private.get_text(u, 'grade', false, 20, p_path), 'price', v_price,
    'supplier_warranty_until', private.get_date(u, 'supplier_warranty_until', false, p_path));
end
$$;

-- The same IMEI or serial number twice in one request.
create function private.check_codes_unique(p_units jsonb) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  v_dup text;
begin
  select x.code into v_dup
    from jsonb_array_elements(p_units) u
    cross join lateral (values (u.value ->> 'imei1'), (u.value ->> 'imei2')) as x(code)
   where x.code is not null
   group by x.code
  having count(*) > 1
   limit 1;
  if v_dup is not null then
    perform private.raise('imei_duplicate', jsonb_build_object('imei', v_dup));
  end if;
  select min(u.value ->> 'serial_no') into v_dup
    from jsonb_array_elements(p_units) u
   where u.value ->> 'serial_no' is not null
   group by upper(u.value ->> 'serial_no')
  having count(*) > 1
   limit 1;
  if v_dup is not null then
    perform private.raise('serial_duplicate', jsonb_build_object('serial_no', v_dup));
  end if;
end
$$;

-- What a device cost: its variant's average when new, its own otherwise.
create function private.unit_cost_of(u app.device_units) returns bigint
language sql stable security definer set search_path = ''
as $$
  select case when u.condition = 'new'
    then (select c.avg_cost from app.variant_costs c where c.variant_id = u.variant_id)
    else (select c.specific_cost from app.unit_costs c where c.unit_id = u.id) end
$$;

-- UnitSummary[] of these devices, in this order; costs only with cost.view.
create function private.units_json(p_shop uuid, p_ids uuid[], p_cost boolean) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
           private.unit_json(u, v.price, case when p_cost then private.unit_cost_of(u) end) order by x.ord), '[]'::jsonb)
    from unnest(p_ids) with ordinality as x(id, ord)
    join app.device_units u on u.id = x.id and u.shop_id = p_shop
    join app.variants v on v.id = u.variant_id
$$;

-- The branch's code, for errors that name it (unit_wrong_branch).
create function private.branch_code(p_branch uuid) returns text
language sql stable security definer set search_path = ''
as $$ select b.code from app.branches b where b.id = p_branch $$;

-- The command's branch, required for branch-scoped commands (contracts 1.2).
create function private.require_branch(p_branch uuid) returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  if p_branch is null then
    perform private.invalid('branch_id', 'required');
  end if;
  return p_branch;
end
$$;

-- The caller may work in this branch, as begin_command checks for the
-- request's (commands on a document of another branch).
create function private.require_branch_access(p_shop uuid, p_branch uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_member app.memberships;
begin
  select * into v_member from app.memberships m where m.id = private.ctx_member() and m.shop_id = p_shop;
  perform private.check_branch(p_shop, p_branch, v_member, true);
end
$$;

-- Attachments for an adjustment: the caller's own uploads, filed under
-- stock_adjustment and not yet used by another one (not_found). The command
-- files them with the adjustment's branch (2.3).
create function private.read_adjustment_attachments(p_shop uuid, p jsonb, p_key text, p_path text default '')
returns uuid[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(private.get_uuids(p, p_key, false, 20, p_path), '{}');
  v_bad uuid;
begin
  select x.id into v_bad
    from unnest(v_ids) as x(id)
   where not exists (
     select 1 from app.attachments a
      where a.id = x.id and a.shop_id = p_shop and a.entity_type = 'stock_adjustment' and a.entity_id is null
        and a.kind in ('evidence', 'photo', 'document') and a.created_by = private.ctx_member())
   limit 1;
  if v_bad is not null then
    perform private.raise('not_found', jsonb_build_object('entity', 'attachment', 'id', v_bad, 'field', p_path || p_key));
  end if;
  return v_ids;
end
$$;

-- Moves devices (3.9): their movements, the device rows, their events, and
-- the pool of new devices. The caller has locked the devices, the levels and
-- the averages (1.11). p_units: [{ unit_id, to_status, to_branch, type,
-- reason, doc_line_id? }].
create function private.move_units(p_shop uuid, p_doc_type text, p_doc_id uuid, p_units jsonb) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  u app.device_units;
  v_moves jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
  v_pool jsonb := '{}'::jsonb;
  v_delta int;
begin
  for r in
    select x.unit_id, x.to_status, x.to_branch, x.type, x.reason, x.doc_line_id
      from jsonb_array_elements(coalesce(p_units, '[]'::jsonb)) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as x(
             unit_id uuid, to_status text, to_branch uuid, type text, reason text, doc_line_id uuid)
     order by e.ord
  loop
    select * into u from app.device_units d where d.id = r.unit_id and d.shop_id = p_shop;
    v_moves := v_moves || private.unit_moves(u, r.to_status, r.to_branch, r.reason, private.unit_cost_of(u), r.doc_line_id);
    v_events := v_events || jsonb_build_array(jsonb_build_object(
      'unit_id', u.id, 'type', r.type, 'from_status', u.status, 'to_status', r.to_status, 'branch_id', r.to_branch,
      'details', case when r.reason is not null then jsonb_build_object('reason', r.reason) end));
    if u.condition = 'new' then
      v_delta := (case when private.unit_owned(r.to_status) then 1 else 0 end)
               - (case when private.unit_owned(u.status) then 1 else 0 end);
      if v_delta <> 0 then
        v_pool := v_pool || jsonb_build_object(u.variant_id::text, coalesce((v_pool ->> u.variant_id::text)::int, 0) + v_delta);
      end if;
    end if;
  end loop;
  perform private.post_moves(p_shop, p_doc_type, p_doc_id, v_moves);
  update app.device_units d
     set status = x.to_status, branch_id = x.to_branch, version = d.version + 1, updated_at = private.clock_now()
    from jsonb_to_recordset(p_units) as x(unit_id uuid, to_status text, to_branch uuid)
   where d.id = x.unit_id and d.shop_id = p_shop;
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, details, member_id)
  select p_shop, x.unit_id, x.type, x.from_status, x.to_status, x.branch_id, p_doc_type, p_doc_id, x.details,
         private.ctx_member()
    from jsonb_array_elements(v_events) with ordinality as e(value, ord)
    cross join lateral jsonb_to_record(e.value) as x(
           unit_id uuid, type text, from_status text, to_status text, branch_id uuid, details jsonb)
   order by e.ord;
  for r in select k.key as variant_id, k.value::int as delta from jsonb_each_text(v_pool) as k order by k.key loop
    perform private.pool_adjust(r.variant_id::uuid, r.delta);
  end loop;
  return jsonb_array_length(v_moves);
end
$$;

-- ---------------------------------------------------------------------------
-- api.save_category · command · idempotent
-- ---------------------------------------------------------------------------
create function api.save_category(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_name text;
  v_parent uuid;
  v_old app.categories;
begin
  ctx := private.begin_command('save_category', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('catalog.manage');

  perform private.check_fields(p, array['category_id', 'name', 'parent_id']);
  v_id := private.get_uuid(p, 'category_id', false);
  v_name := private.get_text(p, 'name', true);
  v_parent := private.get_uuid(p, 'parent_id', false);

  -- The tree is checked and changed under the shop's catalog lock.
  perform private.lock_catalog(ctx.shop_id);
  if v_id is not null then
    select * into v_old from app.categories c where c.id = v_id and c.shop_id = ctx.shop_id for no key update;
    if not found then
      perform private.raise('not_found', jsonb_build_object('entity', 'category', 'id', v_id));
    end if;
    if not (p ? 'parent_id') then
      v_parent := v_old.parent_id;
    end if;
  end if;
  if v_parent is not null and v_parent is distinct from v_old.parent_id then
    if not exists (select 1 from app.categories c where c.id = v_parent and c.shop_id = ctx.shop_id and c.archived_at is null) then
      perform private.raise('not_found', jsonb_build_object('entity', 'category', 'id', v_parent, 'field', 'parent_id'));
    end if;
    -- Not under itself.
    if v_id is not null and exists (
      with recursive up as (
        select c.id, c.parent_id from app.categories c where c.id = v_parent
        union
        select c.id, c.parent_id from app.categories c join up on c.id = up.parent_id
      )
      select 1 from up where up.id = v_id
    ) then
      perform private.invalid('parent_id', 'cycle');
    end if;
  end if;

  if v_id is null then
    insert into app.categories (shop_id, name, parent_id) values (ctx.shop_id, v_name, v_parent) returning id into v_id;
  else
    update app.categories c
       set name = v_name, parent_id = v_parent, updated_at = private.clock_now()
     where c.id = v_id;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('category_id', v_id),
    jsonb_build_object(
      'entity_type', 'category', 'entity_id', v_id, 'summary', 'save_category',
      'before', case when v_old.id is not null then jsonb_build_object('name', v_old.name, 'parent_id', v_old.parent_id) end,
      'after', jsonb_build_object('name', v_name, 'parent_id', v_parent))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.create_product · command · idempotent
-- ---------------------------------------------------------------------------
create function api.create_product(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_kind text;
  v_name text;
  v_brand text;
  v_model text;
  v_category uuid;
  v_tracking text;
  v_warranty int;
  v_tacs text[];
  v_in jsonb;
  v_variants jsonb := '[]'::jsonb;
  v_codes jsonb := '[]'::jsonb;
  v_v jsonb;
  v_path text;
  v_product uuid;
  i int;
  j int;
begin
  ctx := private.begin_command('create_product', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('catalog.manage');

  perform private.check_fields(p, array[
    'kind', 'name', 'brand', 'model', 'category_id', 'tracking', 'warranty_months', 'tac_codes', 'variants']);
  v_kind := private.get_enum(p, 'kind', true, array['device', 'accessory', 'part', 'service']);
  v_name := private.get_text(p, 'name', true);
  v_brand := private.get_text(p, 'brand', false);
  v_model := private.get_text(p, 'model', false);
  v_category := private.get_uuid(p, 'category_id', false);
  v_tracking := private.get_enum(p, 'tracking', true, array['serialized', 'quantity', 'none']);
  perform private.check_tracking(v_kind, v_tracking);
  v_warranty := private.get_int(p, 'warranty_months', false, 0, 120);
  v_tacs := private.read_tac_codes(p, 'tac_codes');
  v_in := p -> 'variants';
  if v_in is null or jsonb_typeof(v_in) <> 'array' or jsonb_array_length(v_in) = 0 then
    perform private.invalid('variants', 'min_items', to_jsonb(1));
  end if;
  if jsonb_array_length(v_in) > 100 then
    perform private.invalid('variants', 'max_items', to_jsonb(100));
  end if;
  for i in 0 .. jsonb_array_length(v_in) - 1 loop
    v_path := 'variants[' || i || '].';
    perform private.require_object(v_in -> i, 'variants[' || i || ']');
    perform private.check_fields(v_in -> i, array[
      'color', 'storage', 'region', 'sku', 'barcode', 'identity', 'price', 'tax_category', 'reorder_point'], v_path);
    v_v := private.read_variant(v_in -> i, v_tracking, null, v_path) || jsonb_build_object('id', gen_random_uuid());
    for j in 0 .. jsonb_array_length(v_variants) - 1 loop
      if lower(coalesce(v_variants -> j ->> 'storage', '')) = lower(coalesce(v_v ->> 'storage', ''))
         and lower(coalesce(v_variants -> j ->> 'color', '')) = lower(coalesce(v_v ->> 'color', ''))
         and lower(coalesce(v_variants -> j ->> 'region', '')) = lower(coalesce(v_v ->> 'region', '')) then
        perform private.invalid('variants[' || i || ']', 'duplicate');
      end if;
    end loop;
    v_variants := v_variants || jsonb_build_array(v_v);
    v_codes := v_codes || jsonb_build_array(
      jsonb_build_object('code', v_v ->> 'sku', 'field', v_path || 'sku', 'owner', 'new:' || i),
      jsonb_build_object('code', v_v ->> 'barcode', 'field', v_path || 'barcode', 'owner', 'new:' || i));
  end loop;

  perform private.lock_catalog(ctx.shop_id);
  if v_category is not null and not exists (
    select 1 from app.categories c where c.id = v_category and c.shop_id = ctx.shop_id and c.archived_at is null
  ) then
    perform private.raise('not_found', jsonb_build_object('entity', 'category', 'id', v_category, 'field', 'category_id'));
  end if;
  perform private.check_variant_codes(ctx.shop_id, v_codes);

  insert into app.products (shop_id, kind, name, brand, model, category_id, tracking, warranty_months)
  values (ctx.shop_id, v_kind, v_name, v_brand, v_model, v_category, v_tracking, v_warranty)
  returning id into v_product;
  insert into app.product_tac_codes (product_id, shop_id, tac)
  select v_product, ctx.shop_id, t from unnest(v_tacs) as t;
  insert into app.variants (
    id, shop_id, product_id, color, storage, region, sku, barcode, identity, price, tax_category, reorder_point)
  select x.id, ctx.shop_id, v_product, x.color, x.storage, x.region, x.sku, x.barcode, x.identity, x.price,
         x.tax_category, x.reorder_point
    from jsonb_to_recordset(v_variants) as x(
           id uuid, color text, storage text, region text, sku text, barcode text, identity text, price bigint,
           tax_category text, reorder_point int);
  insert into app.variant_costs (variant_id, shop_id)
  select (x.value ->> 'id')::uuid, ctx.shop_id from jsonb_array_elements(v_variants) x;
  insert into app.price_history (shop_id, variant_id, price, member_id)
  select ctx.shop_id, (x.value ->> 'id')::uuid, (x.value ->> 'price')::bigint, ctx.member_id
    from jsonb_array_elements(v_variants) x;

  return private.finish_command(
    ctx,
    jsonb_build_object(
      'product_id', v_product,
      'variant_ids', (select jsonb_agg(x.value -> 'id' order by x.ord)
                        from jsonb_array_elements(v_variants) with ordinality as x(value, ord))),
    jsonb_build_object(
      'entity_type', 'product', 'entity_id', v_product, 'summary', 'create_product',
      'after', jsonb_build_object('kind', v_kind, 'name', v_name, 'tracking', v_tracking,
                                  'variants', jsonb_array_length(v_variants)))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.update_product · command · idempotent. Changing the tracking resets
-- the variants' identity to fit it ('serial' or 'none'), and is refused once
-- the product has any movement (tracking_locked).
-- ---------------------------------------------------------------------------
create function api.update_product(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_version int;
  v_old app.products;
  v_new app.products;
  v_tacs text[];
  v_old_tacs text[];
begin
  ctx := private.begin_command('update_product', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('catalog.manage');

  perform private.check_fields(p, array[
    'product_id', 'version', 'name', 'brand', 'model', 'category_id', 'warranty_months', 'tac_codes', 'tracking']);
  v_id := private.get_uuid(p, 'product_id', true);
  v_version := private.get_int(p, 'version', true, 1, 2147483647);

  perform private.lock_catalog(ctx.shop_id);
  select * into v_old from app.products x where x.id = v_id and x.shop_id = ctx.shop_id for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'product', 'id', v_id));
  end if;
  v_new := v_old;
  if p ? 'name' then v_new.name := private.get_text(p, 'name', true); end if;
  if p ? 'brand' then v_new.brand := private.get_text(p, 'brand', false); end if;
  if p ? 'model' then v_new.model := private.get_text(p, 'model', false); end if;
  if p ? 'warranty_months' then v_new.warranty_months := private.get_int(p, 'warranty_months', false, 0, 120); end if;
  if p ? 'category_id' then
    v_new.category_id := private.get_uuid(p, 'category_id', false);
    if v_new.category_id is not null and v_new.category_id is distinct from v_old.category_id and not exists (
      select 1 from app.categories c where c.id = v_new.category_id and c.shop_id = ctx.shop_id and c.archived_at is null
    ) then
      perform private.raise('not_found', jsonb_build_object('entity', 'category', 'id', v_new.category_id, 'field', 'category_id'));
    end if;
  end if;
  if p ? 'tracking' then
    v_new.tracking := private.get_enum(p, 'tracking', true, array['serialized', 'quantity', 'none']);
    perform private.check_tracking(v_old.kind, v_new.tracking);
    if v_new.tracking <> v_old.tracking and (
      exists (select 1 from app.stock_movements m join app.variants v on v.id = m.variant_id where v.product_id = v_id)
      or exists (select 1 from app.device_units u join app.variants v on v.id = u.variant_id where v.product_id = v_id)
    ) then
      perform private.raise('tracking_locked', jsonb_build_object('product_id', v_id));
    end if;
  end if;
  select coalesce(array_agg(t.tac order by t.tac), '{}') into v_old_tacs from app.product_tac_codes t where t.product_id = v_id;
  v_tacs := case when p ? 'tac_codes' then private.read_tac_codes(p, 'tac_codes') else v_old_tacs end;

  if v_old.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'product', 'version', v_old.version));
  end if;

  update app.products x
     set name = v_new.name, brand = v_new.brand, model = v_new.model, category_id = v_new.category_id,
         warranty_months = v_new.warranty_months, tracking = v_new.tracking,
         version = x.version + 1, updated_at = private.clock_now()
   where x.id = v_id;
  if v_new.tracking <> v_old.tracking then
    update app.variants v
       set identity = case when v_new.tracking = 'serialized' then 'serial' else 'none' end,
           version = v.version + 1, updated_at = private.clock_now()
     where v.product_id = v_id;
  end if;
  if p ? 'tac_codes' then
    delete from app.product_tac_codes t where t.product_id = v_id;
    insert into app.product_tac_codes (product_id, shop_id, tac) select v_id, ctx.shop_id, t from unnest(v_tacs) as t;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('product_id', v_id, 'version', v_old.version + 1),
    jsonb_build_object(
      'entity_type', 'product', 'entity_id', v_id, 'summary', 'update_product',
      'before', to_jsonb(v_old) - array['shop_id', 'created_at', 'updated_at'] || jsonb_build_object('tac_codes', v_old_tacs),
      'after', to_jsonb(v_new) - array['shop_id', 'created_at', 'updated_at', 'version']
               || jsonb_build_object('tac_codes', v_tacs))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.save_variant · command · idempotent. A new price applies to carts
-- priced after it, and goes to price_history.
-- ---------------------------------------------------------------------------
create function api.save_variant(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_product app.products;
  v_id uuid;
  v_version int;
  v_old app.variants;
  v_new jsonb;
  v_version_out int;
begin
  ctx := private.begin_command('save_variant', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('catalog.manage');

  perform private.check_fields(p, array[
    'product_id', 'variant_id', 'version', 'color', 'storage', 'region', 'sku', 'barcode', 'identity', 'price',
    'tax_category', 'reorder_point']);
  v_id := private.get_uuid(p, 'variant_id', false);
  v_version := private.get_int(p, 'version', v_id is not null, 1, 2147483647);

  perform private.lock_catalog(ctx.shop_id);
  select * into v_product from app.products x
   where x.id = private.get_uuid(p, 'product_id', true) and x.shop_id = ctx.shop_id
     for share;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'product', 'id', p ->> 'product_id'));
  end if;
  if v_id is null then
    if v_product.archived_at is not null then
      perform private.raise('state_conflict', jsonb_build_object('action', 'save_variant', 'entity', 'product', 'state', 'archived'));
    end if;
    v_new := private.read_variant(p - 'product_id' - 'variant_id' - 'version', v_product.tracking, null);
    v_id := gen_random_uuid();
  else
    select * into v_old from app.variants v
     where v.id = v_id and v.product_id = v_product.id and v.shop_id = ctx.shop_id
       for no key update;
    if not found then
      perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_id));
    end if;
    v_new := private.read_variant(p - 'product_id' - 'variant_id' - 'version', v_product.tracking, to_jsonb(v_old));
    if v_new ->> 'identity' <> v_old.identity
       and exists (select 1 from app.device_units u where u.variant_id = v_id) then
      perform private.raise('tracking_locked', jsonb_build_object('variant_id', v_id));
    end if;
  end if;
  if private.variant_attributes_taken(v_product.id, v_new, v_id) then
    perform private.invalid('variant', 'duplicate');
  end if;
  perform private.check_variant_codes(ctx.shop_id, jsonb_build_array(
    jsonb_build_object('code', v_new ->> 'sku', 'field', 'sku', 'owner', v_id::text),
    jsonb_build_object('code', v_new ->> 'barcode', 'field', 'barcode', 'owner', v_id::text)));

  if v_old.id is null then
    insert into app.variants (
      id, shop_id, product_id, color, storage, region, sku, barcode, identity, price, tax_category, reorder_point)
    values (v_id, ctx.shop_id, v_product.id, v_new ->> 'color', v_new ->> 'storage', v_new ->> 'region',
            v_new ->> 'sku', v_new ->> 'barcode', v_new ->> 'identity', (v_new ->> 'price')::bigint,
            v_new ->> 'tax_category', (v_new ->> 'reorder_point')::int);
    insert into app.variant_costs (variant_id, shop_id) values (v_id, ctx.shop_id);
    insert into app.price_history (shop_id, variant_id, price, member_id)
    values (ctx.shop_id, v_id, (v_new ->> 'price')::bigint, ctx.member_id);
    v_version_out := 1;
  else
    if v_old.version <> v_version then
      perform private.raise('version_conflict', jsonb_build_object('entity', 'variant', 'version', v_old.version));
    end if;
    update app.variants v
       set color = v_new ->> 'color', storage = v_new ->> 'storage', region = v_new ->> 'region',
           sku = v_new ->> 'sku', barcode = v_new ->> 'barcode', identity = v_new ->> 'identity',
           price = (v_new ->> 'price')::bigint, tax_category = v_new ->> 'tax_category',
           reorder_point = (v_new ->> 'reorder_point')::int,
           version = v.version + 1, updated_at = private.clock_now()
     where v.id = v_id;
    if (v_new ->> 'price')::bigint <> v_old.price then
      insert into app.price_history (shop_id, variant_id, price, member_id)
      values (ctx.shop_id, v_id, (v_new ->> 'price')::bigint, ctx.member_id);
    end if;
    v_version_out := v_old.version + 1;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('variant_id', v_id, 'version', v_version_out),
    jsonb_build_object(
      'entity_type', 'variant', 'entity_id', v_id, 'summary', 'save_variant',
      'before', case when v_old.id is not null then to_jsonb(v_old) - array['shop_id', 'created_at', 'updated_at'] end,
      'after', v_new - array['id', 'shop_id', 'product_id', 'created_at', 'updated_at', 'version', 'archived_at'])
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.archive_catalog_item · command · idempotent. Nothing in the catalog is
-- deleted. In use (catalog_item_in_use): stock in any bucket or branch, a
-- device the shop still owns, or an open stocktake; for a category, products
-- or categories under it that are not archived. Purchase orders arrive with
-- M5.
-- ---------------------------------------------------------------------------
create function api.archive_catalog_item(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_entity text;
  v_id uuid;
  v_archived boolean;
  v_was timestamptz;
  v_variants uuid[];
begin
  ctx := private.begin_command('archive_catalog_item', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('catalog.manage');

  perform private.check_fields(p, array['entity', 'id', 'archived']);
  v_entity := private.get_enum(p, 'entity', true, array['product', 'variant', 'category']);
  v_id := private.get_uuid(p, 'id', true);
  v_archived := private.get_bool(p, 'archived', true);

  perform private.lock_catalog(ctx.shop_id);
  case v_entity
    when 'product' then
      select x.archived_at into v_was from app.products x where x.id = v_id and x.shop_id = ctx.shop_id for no key update;
      if not found then
        perform private.raise('not_found', jsonb_build_object('entity', 'product', 'id', v_id));
      end if;
      select coalesce(array_agg(v.id), '{}') into v_variants from app.variants v where v.product_id = v_id;
    when 'variant' then
      select v.archived_at into v_was from app.variants v where v.id = v_id and v.shop_id = ctx.shop_id for no key update;
      if not found then
        perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_id));
      end if;
      v_variants := array[v_id];
      if not v_archived and exists (
        select 1 from app.variants v join app.products x on x.id = v.product_id
         where v.id = v_id and x.archived_at is not null
      ) then
        perform private.raise('state_conflict', jsonb_build_object(
          'action', 'archive_catalog_item', 'entity', 'product', 'state', 'archived'));
      end if;
    when 'category' then
      select c.archived_at into v_was from app.categories c where c.id = v_id and c.shop_id = ctx.shop_id for no key update;
      if not found then
        perform private.raise('not_found', jsonb_build_object('entity', 'category', 'id', v_id));
      end if;
      v_variants := '{}';
      if v_archived and (
        exists (select 1 from app.products x where x.category_id = v_id and x.archived_at is null)
        or exists (select 1 from app.categories c where c.parent_id = v_id and c.archived_at is null)
      ) then
        perform private.raise('catalog_item_in_use', jsonb_build_object('entity', 'category', 'id', v_id));
      end if;
      if not v_archived and exists (
        select 1 from app.categories c join app.categories parent on parent.id = c.parent_id
         where c.id = v_id and parent.archived_at is not null
      ) then
        perform private.raise('state_conflict', jsonb_build_object(
          'action', 'archive_catalog_item', 'entity', 'category', 'state', 'archived'));
      end if;
  end case;

  if v_archived and (
    exists (select 1 from app.stock_levels l
             where l.variant_id = any (v_variants)
               and (l.on_hand > 0 or l.reserved > 0 or l.in_transit > 0 or l.faulty > 0))
    or exists (select 1 from app.device_units u where u.variant_id = any (v_variants) and private.unit_owned(u.status))
    or exists (select 1 from app.stocktake_lines l join app.stocktakes s on s.id = l.stocktake_id
                where l.variant_id = any (v_variants) and s.status in ('counting', 'submitted'))
  ) then
    perform private.raise('catalog_item_in_use', jsonb_build_object('entity', v_entity, 'id', v_id));
  end if;

  if (v_was is not null) <> v_archived then
    case v_entity
      when 'product' then
        update app.products x
           set archived_at = case when v_archived then private.clock_now() end,
               version = x.version + 1, updated_at = private.clock_now()
         where x.id = v_id;
      when 'variant' then
        update app.variants v
           set archived_at = case when v_archived then private.clock_now() end,
               version = v.version + 1, updated_at = private.clock_now()
         where v.id = v_id;
      when 'category' then
        update app.categories c
           set archived_at = case when v_archived then private.clock_now() end, updated_at = private.clock_now()
         where c.id = v_id;
    end case;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('archived', v_archived),
    jsonb_build_object(
      'entity_type', v_entity, 'entity_id', v_id, 'summary', 'archive_catalog_item',
      'before', jsonb_build_object('archived', v_was is not null), 'after', jsonb_build_object('archived', v_archived))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.receive_goods · command · idempotent. Takes an approval: the cashier
-- holds inventory.receive in approval mode (2.3), so the command has the
-- approval frame (1.6, D26). Suppliers, purchase orders and supplier
-- returns arrive with M5: until then no such id is the shop's (not_found),
-- after the purchasing feature is checked.
-- ---------------------------------------------------------------------------
create function api.receive_goods(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_detail text;
  v_lines jsonb;
  v_line jsonb;
  v_units_in jsonb;
  v_units jsonb;
  v_all_units jsonb := '[]'::jsonb;
  v_norm jsonb := '[]'::jsonb;
  v_var app.variants;
  v_identity text;
  v_tracking text;
  v_path text;
  v_cost bigint;
  v_qty bigint;
  v_ref text;
  v_note text;
  v_out jsonb;
  v_m int;
  v_id uuid;
  i int;
  j int;
begin
  perform private.lock_approver(p);
  begin
    ctx := private.begin_command('receive_goods', p);
    if ctx.replay is not null then
      return ctx.replay;
    end if;
    perform private.require_writable();
    perform private.require_feature('inventory');
    if coalesce(jsonb_typeof(p -> 'supplier_id'), 'null') <> 'null'
       or coalesce(jsonb_typeof(p -> 'purchase_order_id'), 'null') <> 'null'
       or coalesce(jsonb_typeof(p -> 'rma_return_id'), 'null') <> 'null' then
      perform private.require_feature('purchasing');
    end if;
    perform private.require_perm('inventory.receive', null, p -> 'approval');

    perform private.check_fields(p, array[
      'supplier_id', 'purchase_order_id', 'rma_return_id', 'supplier_ref', 'lines', 'approval', 'note']);
    perform private.require_branch(ctx.branch_id);
    v_id := private.get_uuid(p, 'supplier_id', false);
    if v_id is not null then
      perform private.raise('not_found', jsonb_build_object('entity', 'supplier', 'id', v_id));
    end if;
    v_id := private.get_uuid(p, 'purchase_order_id', false);
    if v_id is not null then
      perform private.raise('not_found', jsonb_build_object('entity', 'purchase_order', 'id', v_id));
    end if;
    v_id := private.get_uuid(p, 'rma_return_id', false);
    if v_id is not null then
      perform private.raise('not_found', jsonb_build_object('entity', 'supplier_return', 'id', v_id));
    end if;
    v_ref := private.get_text(p, 'supplier_ref', false, 120);
    v_note := private.get_text(p, 'note', false, 500);

    v_lines := p -> 'lines';
    if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
      perform private.invalid('lines', 'min_items', to_jsonb(1));
    end if;
    if jsonb_array_length(v_lines) > 500 then
      perform private.invalid('lines', 'max_items', to_jsonb(500));
    end if;
    for i in 0 .. jsonb_array_length(v_lines) - 1 loop
      v_path := 'lines[' || i || '].';
      v_line := private.require_object(v_lines -> i, 'lines[' || i || ']');
      perform private.check_fields(v_line, array['po_line_id', 'variant_id', 'qty', 'unit_cost', 'units'], v_path);
      v_id := private.get_uuid(v_line, 'po_line_id', false, v_path);
      if v_id is not null then
        perform private.raise('not_found', jsonb_build_object('entity', 'purchase_order_line', 'id', v_id));
      end if;
      v_var := private.stock_variant(ctx.shop_id, private.get_uuid(v_line, 'variant_id', true, v_path),
                                     v_path || 'variant_id', 'receive_goods');
      select x.tracking into v_tracking from app.products x where x.id = v_var.product_id;
      v_identity := v_var.identity;
      v_cost := private.get_int(v_line, 'unit_cost', true, 0, null, v_path);
      if v_cost > 10000000 then
        perform private.raise('amount_out_of_range', jsonb_build_object('field', v_path || 'unit_cost', 'max', 10000000));
      end if;
      if v_tracking = 'serialized' then
        v_units_in := v_line -> 'units';
        if v_units_in is null or jsonb_typeof(v_units_in) = 'null'
           or (jsonb_typeof(v_units_in) = 'array' and jsonb_array_length(v_units_in) = 0) then
          if v_identity in ('imei', 'imei_dual') then
            perform private.raise('imei_required', jsonb_build_object('field', v_path || 'units'));
          end if;
          perform private.invalid(v_path || 'units', 'required');
        end if;
        if jsonb_typeof(v_units_in) <> 'array' then
          perform private.invalid(v_path || 'units', 'type', to_jsonb('array'::text));
        end if;
        v_m := jsonb_array_length(v_units_in);
        v_qty := private.get_int(v_line, 'qty', false, 1, 2000, v_path);
        if v_qty is not null and v_qty <> v_m then
          perform private.invalid(v_path || 'qty', 'units_count', to_jsonb(v_m));
        end if;
        v_units := '[]'::jsonb;
        for j in 0 .. v_m - 1 loop
          v_units := v_units || jsonb_build_array(private.read_receipt_unit(
            private.require_object(v_units_in -> j, v_path || 'units[' || j || ']'), v_identity,
            v_path || 'units[' || j || '].'));
        end loop;
        v_all_units := v_all_units || v_units;
        if jsonb_array_length(v_all_units) > 2000 then
          perform private.invalid('lines', 'max_units', to_jsonb(2000));
        end if;
        v_norm := v_norm || jsonb_build_array(jsonb_build_object(
          'line_id', gen_random_uuid(), 'line_no', i + 1, 'variant_id', v_var.id, 'qty', v_m, 'unit_cost', v_cost,
          'pooled', false, 'units', v_units));
      else
        if coalesce(jsonb_typeof(v_line -> 'units'), 'null') <> 'null' then
          perform private.invalid(v_path || 'units', 'not_allowed');
        end if;
        v_qty := private.get_int(v_line, 'qty', true, 1, 100000, v_path);
        v_norm := v_norm || jsonb_build_array(jsonb_build_object(
          'line_id', gen_random_uuid(), 'line_no', i + 1, 'variant_id', v_var.id, 'qty', v_qty, 'unit_cost', v_cost,
          'pooled', true, 'units', '[]'::jsonb));
      end if;
    end loop;
    perform private.check_codes_unique(v_all_units);

    v_out := private.post_receipt(ctx.shop_id, ctx.branch_id, 'purchase', v_norm, v_ref, v_note);

    return private.finish_command(
      ctx,
      jsonb_build_object(
        'receipt_id', v_out ->> 'receipt_id',
        'receipt_no', v_out ->> 'receipt_no',
        'units', private.units_json(ctx.shop_id,
                   array(select (x #>> '{}')::uuid from jsonb_array_elements(v_out -> 'unit_ids') x),
                   private.has_perm_in(ctx.shop_id, 'cost.view'))),
      jsonb_build_object(
        'entity_type', 'goods_receipt', 'entity_id', v_out ->> 'receipt_id', 'summary', 'receive_goods',
        'after', jsonb_build_object('receipt_no', v_out ->> 'receipt_no', 'lines', jsonb_array_length(v_norm),
                                    'units', jsonb_array_length(v_all_units), 'supplier_ref', v_ref))
    );
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- api.update_unit · command · idempotent
-- ---------------------------------------------------------------------------
create function api.update_unit(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_version int;
  v_old app.device_units;
  v_new app.device_units;
  v_changes jsonb := '{}'::jsonb;
begin
  ctx := private.begin_command('update_unit', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('catalog.manage');

  perform private.check_fields(p, array[
    'unit_id', 'version', 'grade', 'price', 'battery_health_pct', 'supplier_warranty_until', 'notes']);
  v_id := private.get_uuid(p, 'unit_id', true);
  v_version := private.get_int(p, 'version', true, 1, 2147483647);

  select * into v_old from app.device_units u where u.id = v_id and u.shop_id = ctx.shop_id for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', v_id));
  end if;
  if v_old.status in ('sold', 'returned_to_supplier', 'written_off') then
    perform private.raise('state_conflict', jsonb_build_object('action', 'update_unit', 'entity', 'unit', 'state', v_old.status));
  end if;
  v_new := v_old;
  if p ? 'grade' then v_new.grade := private.get_text(p, 'grade', false, 20); end if;
  if p ? 'price' then
    v_new.price := private.get_int(p, 'price', false, 0, null);
    if v_new.price > 10000000 then
      perform private.raise('amount_out_of_range', jsonb_build_object('field', 'price', 'max', 10000000));
    end if;
    if v_new.price is not null and v_old.condition = 'new' then
      perform private.invalid('price', 'condition', to_jsonb(array['open_box', 'used', 'refurbished']));
    end if;
  end if;
  if p ? 'battery_health_pct' then v_new.battery_health_pct := private.get_int(p, 'battery_health_pct', false, 0, 100); end if;
  if p ? 'supplier_warranty_until' then
    v_new.supplier_warranty_until := private.get_date(p, 'supplier_warranty_until', false);
  end if;
  if p ? 'notes' then v_new.notes := private.get_text(p, 'notes', false, 500); end if;

  if v_old.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'unit', 'version', v_old.version));
  end if;

  update app.device_units u
     set grade = v_new.grade, price = v_new.price, battery_health_pct = v_new.battery_health_pct,
         supplier_warranty_until = v_new.supplier_warranty_until, notes = v_new.notes,
         version = u.version + 1, updated_at = private.clock_now()
   where u.id = v_id;
  if v_new.price is distinct from v_old.price then
    v_changes := v_changes || jsonb_build_object('price', jsonb_build_object('from', v_old.price, 'to', v_new.price));
  end if;
  if v_new.grade is distinct from v_old.grade then
    v_changes := v_changes || jsonb_build_object('grade', jsonb_build_object('from', v_old.grade, 'to', v_new.grade));
  end if;
  if v_changes <> '{}'::jsonb then
    insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, details, member_id)
    values (ctx.shop_id, v_id, 'updated', v_old.status, v_old.status, v_old.branch_id, v_changes, ctx.member_id);
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object(
      'unit', private.units_json(ctx.shop_id, array[v_id], private.has_perm_in(ctx.shop_id, 'cost.view')) -> 0,
      'version', v_old.version + 1),
    jsonb_build_object(
      'entity_type', 'unit', 'entity_id', v_id, 'summary', 'update_unit',
      'before', jsonb_build_object('grade', v_old.grade, 'price', v_old.price, 'battery_health_pct', v_old.battery_health_pct,
                                   'supplier_warranty_until', v_old.supplier_warranty_until, 'notes', v_old.notes),
      'after', jsonb_build_object('grade', v_new.grade, 'price', v_new.price, 'battery_health_pct', v_new.battery_health_pct,
                                  'supplier_warranty_until', v_new.supplier_warranty_until, 'notes', v_new.notes))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.correct_unit_imei · command · idempotent. The device is in stock in the
-- request's branch and was never sold (no 'sold' event: M2 writes them).
-- ---------------------------------------------------------------------------
create function api.correct_unit_imei(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_reason text;
  v_old app.device_units;
  v_new app.device_units;
  v_identity text;
  v_before jsonb;
  v_after jsonb;
begin
  ctx := private.begin_command('correct_unit_imei', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('inventory.adjust');

  perform private.check_fields(p, array['unit_id', 'imei1', 'imei2', 'serial_no', 'reason']);
  perform private.require_branch(ctx.branch_id);
  v_id := private.get_uuid(p, 'unit_id', true);
  v_reason := private.get_text(p, 'reason', false, 500);
  if v_reason is null then
    perform private.raise('reason_required', jsonb_build_object('field', 'reason'));
  end if;
  if not (p ? 'imei1' or p ? 'imei2' or p ? 'serial_no') then
    perform private.invalid('imei1', 'required');
  end if;

  perform private.lock_imeis(ctx.shop_id);
  select * into v_old from app.device_units u where u.id = v_id and u.shop_id = ctx.shop_id for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', v_id));
  end if;
  if v_old.branch_id <> ctx.branch_id then
    perform private.raise('unit_wrong_branch', jsonb_build_object('branch', private.branch_code(v_old.branch_id)));
  end if;
  if v_old.status <> 'in_stock' then
    perform private.raise('unit_not_available', jsonb_build_object('status', v_old.status));
  end if;
  if exists (select 1 from app.unit_events e where e.unit_id = v_id and e.type = 'sold') then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'correct_unit_imei', 'entity', 'unit', 'state', 'sold'));
  end if;
  select v.identity into v_identity from app.variants v where v.id = v_old.variant_id;

  v_new := v_old;
  if p ? 'imei1' then
    v_new.imei1 := private.get_text(p, 'imei1', false, 40);
    if v_new.imei1 is not null then perform private.validate_imei(v_new.imei1, 'imei1'); end if;
  end if;
  if p ? 'imei2' then
    v_new.imei2 := private.get_text(p, 'imei2', false, 40);
    if v_new.imei2 is not null then perform private.validate_imei(v_new.imei2, 'imei2'); end if;
  end if;
  if p ? 'serial_no' then
    v_new.serial_no := private.get_text(p, 'serial_no', false, 64);
    if v_new.serial_no !~ '^\S{1,64}$' then perform private.invalid('serial_no', 'format'); end if;
  end if;
  if v_identity in ('imei', 'imei_dual') and v_new.imei1 is null then
    perform private.raise('imei_required', jsonb_build_object('field', 'imei1'));
  end if;
  if v_identity = 'imei_dual' and v_new.imei2 is null then
    perform private.raise('imei_required', jsonb_build_object('field', 'imei2'));
  end if;
  if v_identity = 'serial' and v_new.serial_no is null then
    perform private.invalid('serial_no', 'required');
  end if;
  if v_new.imei2 is not null and v_new.imei1 is null then
    perform private.invalid('imei1', 'required');
  end if;
  if v_new.imei1 = v_new.imei2 then
    perform private.invalid('imei2', 'same_as_imei1');
  end if;
  if v_new.imei1 is not distinct from v_old.imei1 and v_new.imei2 is not distinct from v_old.imei2
     and v_new.serial_no is not distinct from v_old.serial_no then
    perform private.invalid('imei1', 'unchanged');
  end if;
  perform private.check_new_codes(ctx.shop_id, jsonb_build_array(jsonb_build_object(
    'imei1', v_new.imei1, 'imei2', v_new.imei2, 'serial_no', v_new.serial_no)), v_id);

  begin
    update app.device_units u
       set imei1 = v_new.imei1, imei2 = v_new.imei2, serial_no = v_new.serial_no,
           version = u.version + 1, updated_at = private.clock_now()
     where u.id = v_id;
  exception when unique_violation then
    perform private.check_new_codes(ctx.shop_id, jsonb_build_array(jsonb_build_object(
      'imei1', v_new.imei1, 'imei2', v_new.imei2, 'serial_no', v_new.serial_no)), v_id);
    raise;
  end;
  v_before := jsonb_build_object('imei1', v_old.imei1, 'imei2', v_old.imei2, 'serial_no', v_old.serial_no);
  v_after := jsonb_build_object('imei1', v_new.imei1, 'imei2', v_new.imei2, 'serial_no', v_new.serial_no);
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, details, member_id)
  values (ctx.shop_id, v_id, 'imei_corrected', v_old.status, v_old.status, v_old.branch_id,
          jsonb_build_object('before', v_before, 'after', v_after, 'reason', v_reason), ctx.member_id);

  return private.finish_command(
    ctx,
    jsonb_build_object('unit', private.units_json(ctx.shop_id, array[v_id], private.has_perm_in(ctx.shop_id, 'cost.view')) -> 0),
    jsonb_build_object(
      'entity_type', 'unit', 'entity_id', v_id, 'summary', 'correct_unit_imei', 'reason', v_reason,
      'before', v_before, 'after', v_after)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.adjust_stock · command · idempotent (3.9).
--   Quantity lines { variant_id, qty_delta } move on_hand: negative for
--   damaged, lost, stolen and internal_use, positive for found, either way
--   for a correction; mark_faulty and cleared move qty_delta (positive)
--   between on_hand and faulty.
--   Device lines { unit_id }: damaged, lost, stolen and internal_use write off
--   a device in stock or faulty; found brings a written-off device into the
--   request's branch; mark_faulty and cleared go between in_stock and faulty.
--   A device is in the request's branch (unit_wrong_branch), except when found.
-- ---------------------------------------------------------------------------
create function api.adjust_stock(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_reason text;
  v_lines jsonb;
  v_line jsonb;
  v_path text;
  v_note text;
  v_attachments uuid[];
  v_var app.variants;
  v_delta bigint;
  v_qty_lines jsonb := '[]'::jsonb;
  v_unit_ids uuid[] := '{}';
  v_variant_ids uuid[] := '{}';
  v_unit_moves jsonb := '[]'::jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_pairs jsonb := '[]'::jsonb;
  v_avg jsonb;
  v_adjustment uuid := gen_random_uuid();
  v_no text;
  v_count int := 0;
  u app.device_units;
  r record;
  v_to text;
  v_type text;
  v_id uuid;
  i int;
begin
  ctx := private.begin_command('adjust_stock', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('inventory.adjust');

  perform private.check_fields(p, array['reason', 'lines', 'attachment_ids', 'note']);
  perform private.require_branch(ctx.branch_id);
  if coalesce(jsonb_typeof(p -> 'reason'), 'null') = 'null' then
    perform private.raise('adjustment_reason_required');
  end if;
  v_reason := private.get_enum(p, 'reason', true, array[
    'damaged', 'lost', 'stolen', 'found', 'correction', 'internal_use', 'mark_faulty', 'cleared']);
  v_note := private.get_text(p, 'note', false, 500);
  v_lines := p -> 'lines';
  if v_lines is null or jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    perform private.invalid('lines', 'min_items', to_jsonb(1));
  end if;
  if jsonb_array_length(v_lines) > 500 then
    perform private.invalid('lines', 'max_items', to_jsonb(500));
  end if;
  for i in 0 .. jsonb_array_length(v_lines) - 1 loop
    v_path := 'lines[' || i || '].';
    v_line := private.require_object(v_lines -> i, 'lines[' || i || ']');
    if v_line ? 'unit_id' then
      perform private.check_fields(v_line, array['unit_id'], v_path);
      v_id := private.get_uuid(v_line, 'unit_id', true, v_path);
      if v_reason = 'correction' then
        perform private.invalid(v_path || 'unit_id', 'reason', to_jsonb(array[
          'damaged', 'lost', 'stolen', 'found', 'internal_use', 'mark_faulty', 'cleared']));
      end if;
      if not exists (select 1 from app.device_units d where d.id = v_id and d.shop_id = ctx.shop_id) then
        perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', v_id, 'field', v_path || 'unit_id'));
      end if;
      if v_id = any (v_unit_ids) then
        perform private.invalid(v_path || 'unit_id', 'duplicate');
      end if;
      v_unit_ids := v_unit_ids || v_id;
    else
      perform private.check_fields(v_line, array['variant_id', 'qty_delta'], v_path);
      v_var := private.stock_variant(ctx.shop_id, private.get_uuid(v_line, 'variant_id', true, v_path),
                                     v_path || 'variant_id', null);
      if exists (select 1 from app.products x where x.id = v_var.product_id and x.tracking = 'serialized') then
        perform private.invalid(v_path || 'variant_id', 'unit_required');
      end if;
      if v_var.id = any (v_variant_ids) then
        perform private.invalid(v_path || 'variant_id', 'duplicate');
      end if;
      v_variant_ids := v_variant_ids || v_var.id;
      v_delta := private.get_int(v_line, 'qty_delta', true, -100000, 100000, v_path);
      if v_delta = 0
         or (v_reason in ('damaged', 'lost', 'stolen', 'internal_use') and v_delta > 0)
         or (v_reason in ('found', 'mark_faulty', 'cleared') and v_delta < 0) then
        perform private.invalid(v_path || 'qty_delta', 'sign', to_jsonb(case
          when v_reason in ('damaged', 'lost', 'stolen', 'internal_use') then 'negative'
          when v_reason = 'correction' then 'non_zero' else 'positive' end));
      end if;
      v_qty_lines := v_qty_lines || jsonb_build_array(jsonb_build_object('variant_id', v_var.id, 'qty_delta', v_delta));
    end if;
  end loop;
  v_attachments := private.read_adjustment_attachments(ctx.shop_id, p, 'attachment_ids');
  if v_reason in ('lost', 'stolen') and cardinality(v_attachments) = 0 then
    perform private.raise('evidence_required', jsonb_build_object('reason', v_reason));
  end if;

  -- Locks (1.11): the devices by id, the levels, the averages.
  for u in
    select d.* from app.device_units d where d.id = any (v_unit_ids) and d.shop_id = ctx.shop_id
     order by d.id for no key update
  loop
    v_to := case
      when v_reason in ('damaged', 'lost', 'stolen', 'internal_use') and u.status in ('in_stock', 'faulty') then 'written_off'
      when v_reason = 'found' and u.status = 'written_off' then 'in_stock'
      when v_reason = 'mark_faulty' and u.status = 'in_stock' then 'faulty'
      when v_reason = 'cleared' and u.status = 'faulty' then 'in_stock'
    end;
    if v_to is null then
      perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
    end if;
    if v_reason <> 'found' and u.branch_id <> ctx.branch_id then
      perform private.raise('unit_wrong_branch', jsonb_build_object('branch', private.branch_code(u.branch_id), 'unit_id', u.id));
    end if;
    v_type := case v_to when 'written_off' then 'written_off' when 'faulty' then 'marked_faulty'
                        else case when v_reason = 'found' then 'found' else 'cleared' end end;
    v_unit_moves := v_unit_moves || jsonb_build_array(jsonb_build_object(
      'unit_id', u.id, 'to_status', v_to, 'to_branch', ctx.branch_id, 'type', v_type, 'reason', v_reason));
    v_pairs := v_pairs || jsonb_build_array(
      jsonb_build_object('variant_id', u.variant_id, 'branch_id', u.branch_id),
      jsonb_build_object('variant_id', u.variant_id, 'branch_id', ctx.branch_id));
    v_variant_ids := v_variant_ids || u.variant_id;
  end loop;
  v_pairs := v_pairs || coalesce((
    select jsonb_agg(jsonb_build_object('variant_id', l.value ->> 'variant_id', 'branch_id', ctx.branch_id))
      from jsonb_array_elements(v_qty_lines) l), '[]'::jsonb);
  perform private.lock_levels(ctx.shop_id, v_pairs);
  v_avg := private.lock_costs(v_variant_ids);

  -- Quantity items, at the average.
  for r in
    select (l.value ->> 'variant_id')::uuid as variant_id, (l.value ->> 'qty_delta')::int as qty
      from jsonb_array_elements(v_qty_lines) l
  loop
    v_moves := v_moves || case v_reason
      when 'mark_faulty' then jsonb_build_array(
        jsonb_build_object('bucket', 'on_hand', 'qty', -r.qty), jsonb_build_object('bucket', 'faulty', 'qty', r.qty))
      when 'cleared' then jsonb_build_array(
        jsonb_build_object('bucket', 'faulty', 'qty', -r.qty), jsonb_build_object('bucket', 'on_hand', 'qty', r.qty))
      else jsonb_build_array(jsonb_build_object('bucket', 'on_hand', 'qty', r.qty))
    end;
    -- Every move of this line: its variant, branch, reason and cost.
    v_moves := (
      select jsonb_agg(case when m.value ? 'variant_id' then m.value else m.value || jsonb_build_object(
               'variant_id', r.variant_id, 'branch_id', ctx.branch_id, 'reason', v_reason,
               'unit_cost', (v_avg ->> r.variant_id::text)::bigint) end order by m.ord)
        from jsonb_array_elements(v_moves) with ordinality as m(value, ord));
  end loop;
  -- The ledger refuses going below zero first (insufficient_stock), then the
  -- pool follows what left or came into the shop.
  v_count := private.post_moves(ctx.shop_id, 'stock_adjustment', v_adjustment, v_moves);
  if v_reason not in ('mark_faulty', 'cleared') then
    for r in
      select (l.value ->> 'variant_id')::uuid as variant_id, sum((l.value ->> 'qty_delta')::bigint)::bigint as qty
        from jsonb_array_elements(v_qty_lines) l
       group by 1 order by 1
    loop
      perform private.pool_adjust(r.variant_id, r.qty);
    end loop;
  end if;
  -- Devices.
  v_count := v_count + private.move_units(ctx.shop_id, 'stock_adjustment', v_adjustment, v_unit_moves);

  v_no := private.next_inventory_no(ctx.shop_id, 'stock_adjustment');
  insert into app.stock_adjustments (id, shop_id, branch_id, adjustment_no, reason, note, member_id)
  values (v_adjustment, ctx.shop_id, ctx.branch_id, v_no, v_reason, v_note, ctx.member_id);
  update app.attachments a set entity_id = v_adjustment, branch_id = ctx.branch_id where a.id = any (v_attachments);

  return private.finish_command(
    ctx,
    jsonb_build_object('adjustment_id', v_adjustment, 'adjustment_no', v_no),
    jsonb_build_object(
      'entity_type', 'stock_adjustment', 'entity_id', v_adjustment, 'summary', 'adjust_stock', 'reason', v_reason,
      'after', jsonb_build_object('adjustment_no', v_no, 'reason', v_reason, 'movements', v_count,
                                  'lines', jsonb_array_length(v_lines), 'attachments', cardinality(v_attachments)))
  );
end
$$;

grant execute on function
  api.save_category(jsonb),
  api.create_product(jsonb),
  api.update_product(jsonb),
  api.save_variant(jsonb),
  api.archive_catalog_item(jsonb),
  api.receive_goods(jsonb),
  api.update_unit(jsonb),
  api.correct_unit_imei(jsonb),
  api.adjust_stock(jsonb)
to authenticated;
