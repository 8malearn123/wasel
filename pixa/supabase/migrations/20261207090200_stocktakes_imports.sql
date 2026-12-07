-- M1's stocktakes and imports (docs/contracts.md 3.8 and section 4, M1):
-- start_stocktake, record_stocktake_counts, submit_stocktake,
-- reopen_stocktake, apply_stocktake, cancel_stocktake and import_batch.
--
-- A stocktake records the difference and never overwrites a quantity
-- (invariant 3). Its row is locked first: FOR SHARE to record counts, so
-- several devices count at once, and FOR NO KEY UPDATE to change its status.
-- The caller must be allowed in the stocktake's branch.

create function private.lock_stocktake(p_shop uuid, p_id uuid, p_share boolean) returns app.stocktakes
language plpgsql security definer set search_path = ''
as $$
declare
  s app.stocktakes;
begin
  if p_share then
    select * into s from app.stocktakes x where x.id = p_id and x.shop_id = p_shop for share;
  else
    select * into s from app.stocktakes x where x.id = p_id and x.shop_id = p_shop for no key update;
  end if;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'stocktake', 'id', p_id));
  end if;
  perform private.require_branch_access(p_shop, s.branch_id);
  return s;
end
$$;

create function private.require_stocktake_status(s app.stocktakes, p_action text, p_allowed text[]) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if not (s.status = any (p_allowed)) then
    perform private.raise('state_conflict', jsonb_build_object('action', p_action, 'entity', 'stocktake', 'state', s.status));
  end if;
end
$$;

-- The stocktake's scans and what each one is (3.8):
--   expected    a device on hand in the branch, of a variant in the stocktake;
--   found       a written-off device of a variant in the stocktake: back in
--               stock when the stocktake is applied;
--   unexpected  no device of the shop has the code, its variant is not in
--               the stocktake, or it is elsewhere (sold, in another branch,
--               faulty). Reported, never moved.
-- line_id: the line of the device's variant. SECURITY INVOKER: get_stocktake
-- reads it under the caller's row level security.
create function private.stocktake_scan_states(p_stocktake uuid)
returns table (scan_id uuid, imei text, serial_no text, unit_id uuid, line_id uuid, state text, at timestamptz)
language sql stable set search_path = ''
as $$
  select sc.id, sc.imei, sc.serial_no, sc.unit_id, l.id,
         case
           when l.id is not null and u.status in ('in_stock', 'reserved') and u.branch_id = s.branch_id then 'expected'
           when l.id is not null and u.status = 'written_off' then 'found'
           else 'unexpected'
         end,
         sc.at
    from app.stocktake_scans sc
    join app.stocktakes s on s.id = sc.stocktake_id
    left join app.device_units u on u.id = sc.unit_id
    left join app.stocktake_lines l on l.stocktake_id = s.id and l.variant_id = u.variant_id
   where sc.stocktake_id = p_stocktake
$$;

-- Lines counted so far: a quantity line someone counted, a serialized line
-- with a device of its variant scanned.
create function private.stocktake_counted_lines(p_stocktake uuid) returns int
language sql stable security definer set search_path = ''
as $$
  select count(*)::int
    from app.stocktake_lines l
   where l.stocktake_id = p_stocktake
     and (exists (select 1 from app.stocktake_counts c where c.line_id = l.id)
          or exists (select 1 from app.stocktake_scans sc join app.device_units u on u.id = sc.unit_id
                      where sc.stocktake_id = p_stocktake and u.variant_id = l.variant_id))
$$;

-- ---------------------------------------------------------------------------
-- api.start_stocktake · command · idempotent. The lines: the stocked
-- variants in scope (a category with the categories under it; brands
-- case-insensitive) that are not archived or still have stock in the
-- branch, each with on_hand now as its snapshot. One open stocktake per
-- variant and branch (stocktake_in_progress).
-- ---------------------------------------------------------------------------
create function api.start_stocktake(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_scope jsonb;
  v_kind text;
  v_ids jsonb;
  v_uuids uuid[];
  v_brands text[] := '{}';
  v_blind boolean;
  v_note text;
  v_variants uuid[];
  v_open app.stocktakes;
  v_id uuid := gen_random_uuid();
  v_no text;
  v_bad uuid;
  i int;
begin
  ctx := private.begin_command('start_stocktake', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('stocktake.count');

  perform private.check_fields(p, array['scope', 'blind', 'note']);
  perform private.require_branch(ctx.branch_id);
  v_scope := private.require_object(p -> 'scope', 'scope');
  perform private.check_fields(v_scope, array['kind', 'ids'], 'scope.');
  v_kind := private.get_enum(v_scope, 'kind', true, array['all', 'category', 'brand', 'variants'], 'scope.');
  v_blind := coalesce(private.get_bool(p, 'blind', false), true);
  v_note := private.get_text(p, 'note', false, 500);
  v_ids := v_scope -> 'ids';
  if v_kind = 'all' then
    if coalesce(jsonb_typeof(v_ids), 'null') <> 'null' then
      perform private.invalid('scope.ids', 'not_allowed');
    end if;
  elsif v_kind = 'brand' then
    if v_ids is null or jsonb_typeof(v_ids) <> 'array' or jsonb_array_length(v_ids) = 0 then
      perform private.invalid('scope.ids', 'min_items', to_jsonb(1));
    end if;
    if jsonb_array_length(v_ids) > 100 then
      perform private.invalid('scope.ids', 'max_items', to_jsonb(100));
    end if;
    for i in 0 .. jsonb_array_length(v_ids) - 1 loop
      if jsonb_typeof(v_ids -> i) <> 'string' or btrim(v_ids ->> i) = '' or char_length(btrim(v_ids ->> i)) > 120 then
        perform private.invalid('scope.ids[' || i || ']', 'type', to_jsonb('string'::text));
      end if;
      v_brands := v_brands || lower(btrim(v_ids ->> i));
    end loop;
  else
    v_uuids := private.get_uuids(v_scope, 'ids', true, 500, 'scope.');
    if cardinality(v_uuids) = 0 then
      perform private.invalid('scope.ids', 'min_items', to_jsonb(1));
    end if;
    if v_kind = 'category' then
      select x.id into v_bad
        from unnest(v_uuids) as x(id)
       where not exists (select 1 from app.categories c where c.id = x.id and c.shop_id = ctx.shop_id)
       limit 1;
      if v_bad is not null then
        perform private.raise('not_found', jsonb_build_object('entity', 'category', 'id', v_bad, 'field', 'scope.ids'));
      end if;
    else
      for i in 1 .. cardinality(v_uuids) loop
        perform private.stock_variant(ctx.shop_id, v_uuids[i], 'scope.ids[' || (i - 1) || ']', null);
      end loop;
    end if;
  end if;

  select coalesce(array_agg(v.id order by v.id), '{}') into v_variants
    from app.variants v
    join app.products x on x.id = v.product_id
    left join app.stock_levels l on l.variant_id = v.id and l.branch_id = ctx.branch_id
   where v.shop_id = ctx.shop_id
     and x.tracking <> 'none'
     and (v_kind = 'variants' or (v.archived_at is null and x.archived_at is null) or coalesce(l.on_hand, 0) > 0)
     and case v_kind
       when 'all' then true
       when 'brand' then lower(x.brand) = any (v_brands)
       when 'variants' then v.id = any (v_uuids)
       else x.category_id in (
         with recursive tree as (
           select c.id from app.categories c where c.id = any (v_uuids) and c.shop_id = ctx.shop_id
           union
           select c.id from app.categories c join tree t on c.parent_id = t.id
         )
         select t.id from tree t)
     end;
  if cardinality(v_variants) = 0 then
    perform private.invalid('scope', 'empty');
  end if;

  -- Checked under the branch's stocktake lock, so two starts cannot both pass.
  perform pg_advisory_xact_lock(hashtextextended('pixa.stocktake:' || ctx.branch_id::text, 0));
  select s.* into v_open
    from app.stocktakes s
   where s.branch_id = ctx.branch_id and s.status in ('counting', 'submitted')
     and exists (select 1 from app.stocktake_lines l where l.stocktake_id = s.id and l.variant_id = any (v_variants))
   order by s.started_at
   limit 1;
  if v_open.id is not null then
    perform private.raise('stocktake_in_progress', jsonb_build_object(
      'stocktake_id', v_open.id, 'stocktake_no', v_open.stocktake_no));
  end if;

  v_no := private.next_doc_counter(ctx.shop_id, 'stocktake');
  insert into app.stocktakes (id, shop_id, branch_id, stocktake_no, scope, blind, note, started_by)
  values (v_id, ctx.shop_id, ctx.branch_id, v_no,
          jsonb_build_object('kind', v_kind) || case
            when v_kind = 'brand' then jsonb_build_object('ids', (
              select jsonb_agg(btrim(x.value #>> '{}') order by x.ord)
                from jsonb_array_elements(v_ids) with ordinality as x(value, ord)))
            when v_kind <> 'all' then jsonb_build_object('ids', to_jsonb(v_uuids))
            else '{}'::jsonb end,
          v_blind, v_note, ctx.member_id);
  insert into app.stocktake_lines (stocktake_id, shop_id, branch_id, variant_id, snapshot_expected)
  select v_id, ctx.shop_id, ctx.branch_id, x.id, coalesce(l.on_hand, 0)
    from unnest(v_variants) as x(id)
    left join app.stock_levels l on l.variant_id = x.id and l.branch_id = ctx.branch_id;

  return private.finish_command(
    ctx,
    jsonb_build_object('stocktake_id', v_id, 'stocktake_no', v_no, 'expected_lines', cardinality(v_variants)),
    jsonb_build_object(
      'entity_type', 'stocktake', 'entity_id', v_id, 'summary', 'start_stocktake',
      'after', jsonb_build_object('stocktake_no', v_no, 'scope', v_kind, 'blind', v_blind,
                                  'lines', cardinality(v_variants)))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.record_stocktake_counts · command · idempotent. counts: this member's
-- count of a quantity line (it replaces their earlier one; the line counts
-- the sum over members). scans: devices, by IMEI or, for devices with a
-- serial number only, serial_no; a code scanned twice counts once.
-- ---------------------------------------------------------------------------
create function api.record_stocktake_counts(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  s app.stocktakes;
  v_counts jsonb;
  v_scans jsonb;
  v_el jsonb;
  v_path text;
  v_variant uuid;
  v_line uuid;
  v_tracking text;
  v_seen uuid[] := '{}';
  v_count_rows jsonb := '[]'::jsonb;
  v_scan_rows jsonb := '[]'::jsonb;
  v_imei text;
  v_serial text;
  v_unit uuid;
  v_unexpected jsonb;
  i int;
begin
  ctx := private.begin_command('record_stocktake_counts', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('stocktake.count');

  perform private.check_fields(p, array['stocktake_id', 'counts', 'scans']);
  s := private.lock_stocktake(ctx.shop_id, private.get_uuid(p, 'stocktake_id', true), true);
  perform private.require_stocktake_status(s, 'record_stocktake_counts', array['counting']);

  v_counts := coalesce(p -> 'counts', 'null'::jsonb);
  if jsonb_typeof(v_counts) = 'null' then
    v_counts := '[]'::jsonb;
  elsif jsonb_typeof(v_counts) <> 'array' then
    perform private.invalid('counts', 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v_counts) > 2000 then
    perform private.invalid('counts', 'max_items', to_jsonb(2000));
  end if;
  for i in 0 .. jsonb_array_length(v_counts) - 1 loop
    v_path := 'counts[' || i || '].';
    v_el := private.require_object(v_counts -> i, 'counts[' || i || ']');
    perform private.check_fields(v_el, array['variant_id', 'qty'], v_path);
    v_variant := private.get_uuid(v_el, 'variant_id', true, v_path);
    v_line := null;
    select l.id, x.tracking into v_line, v_tracking
      from app.stocktake_lines l
      join app.variants v on v.id = l.variant_id
      join app.products x on x.id = v.product_id
     where l.stocktake_id = s.id and l.variant_id = v_variant;
    if v_line is null then
      perform private.invalid(v_path || 'variant_id', 'not_in_stocktake');
    end if;
    if v_tracking = 'serialized' then
      perform private.invalid(v_path || 'variant_id', 'scan_required');
    end if;
    if v_variant = any (v_seen) then
      perform private.invalid(v_path || 'variant_id', 'duplicate');
    end if;
    v_seen := v_seen || v_variant;
    v_count_rows := v_count_rows || jsonb_build_array(jsonb_build_object(
      'line_id', v_line, 'qty', private.get_int(v_el, 'qty', true, 0, 1000000, v_path)));
  end loop;

  v_scans := coalesce(p -> 'scans', 'null'::jsonb);
  if jsonb_typeof(v_scans) = 'null' then
    v_scans := '[]'::jsonb;
  elsif jsonb_typeof(v_scans) <> 'array' then
    perform private.invalid('scans', 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v_scans) > 2000 then
    perform private.invalid('scans', 'max_items', to_jsonb(2000));
  end if;
  for i in 0 .. jsonb_array_length(v_scans) - 1 loop
    v_path := 'scans[' || i || '].';
    v_el := private.require_object(v_scans -> i, 'scans[' || i || ']');
    perform private.check_fields(v_el, array['imei', 'serial_no'], v_path);
    v_imei := private.get_text(v_el, 'imei', false, 40, v_path);
    v_serial := private.get_text(v_el, 'serial_no', false, 64, v_path);
    if v_imei is null and v_serial is null then
      perform private.invalid(v_path || 'imei', 'required');
    end if;
    if v_imei is not null and v_serial is not null then
      perform private.invalid(v_path || 'serial_no', 'not_allowed');
    end if;
    v_unit := null;
    if v_imei is not null then
      perform private.validate_imei(v_imei, v_path || 'imei');
      select r.unit_id into v_unit from app.unit_imeis r where r.shop_id = ctx.shop_id and r.imei = v_imei;
    else
      if v_serial !~ '^\S{1,64}$' then
        perform private.invalid(v_path || 'serial_no', 'format');
      end if;
      select u.id into v_unit from app.device_units u
       where u.shop_id = ctx.shop_id and upper(u.serial_no) = upper(v_serial);
    end if;
    v_scan_rows := v_scan_rows || jsonb_build_array(jsonb_build_object(
      'imei', v_imei, 'serial_no', v_serial, 'unit_id', v_unit));
  end loop;

  insert into app.stocktake_counts (line_id, member_id, shop_id, branch_id, qty)
  select x.line_id, ctx.member_id, ctx.shop_id, s.branch_id, x.qty
    from jsonb_to_recordset(v_count_rows) as x(line_id uuid, qty int)
  on conflict (line_id, member_id) do update set qty = excluded.qty, at = private.clock_now();
  insert into app.stocktake_scans (stocktake_id, shop_id, branch_id, imei, serial_no, unit_id, member_id)
  select s.id, ctx.shop_id, s.branch_id, x.imei, x.serial_no, x.unit_id, ctx.member_id
    from jsonb_array_elements(v_scan_rows) with ordinality as e(value, ord)
    cross join lateral jsonb_to_record(e.value) as x(imei text, serial_no text, unit_id uuid)
   order by e.ord
  on conflict do nothing;

  -- This call's scans that are not on hand where the stocktake expects them.
  select coalesce(jsonb_agg(jsonb_build_object('imei', x.imei, 'serial_no', x.serial_no, 'unit_id', x.unit_id)
                            order by x.at, x.scan_id), '[]'::jsonb)
    into v_unexpected
    from private.stocktake_scan_states(s.id) x
   where x.state <> 'expected'
     and exists (
       select 1 from jsonb_to_recordset(v_scan_rows) as r(imei text, serial_no text)
        where r.imei = x.imei or upper(r.serial_no) = upper(x.serial_no));

  return private.finish_command(
    ctx,
    jsonb_build_object('counted_lines', private.stocktake_counted_lines(s.id), 'unexpected', v_unexpected),
    jsonb_build_object(
      'entity_type', 'stocktake', 'entity_id', s.id, 'summary', 'record_stocktake_counts',
      'after', jsonb_build_object('counts', jsonb_array_length(v_count_rows), 'scans', jsonb_array_length(v_scan_rows)))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.submit_stocktake · command · idempotent (3.8). Per line, expected is
-- on hand now (the snapshot plus the movements since) and variance =
-- counted - expected. A quantity line counts what its counters counted
-- (nobody counted it: 0). A serialized line lists the devices on hand that
-- nobody scanned (missing) and the written-off ones scanned (found):
-- counted = expected - missing + found.
-- ---------------------------------------------------------------------------
create function api.submit_stocktake(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  s app.stocktakes;
  v_out jsonb;
begin
  ctx := private.begin_command('submit_stocktake', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('stocktake.count');

  perform private.check_fields(p, array['stocktake_id']);
  s := private.lock_stocktake(ctx.shop_id, private.get_uuid(p, 'stocktake_id', true), false);
  perform private.require_stocktake_status(s, 'submit_stocktake', array['counting']);

  update app.stocktake_lines l
     set expected = x.expected, counted = x.counted, variance = x.counted - x.expected,
         missing_unit_ids = x.missing, found_unit_ids = x.found
    from (
      select l2.id, coalesce(lv.on_hand, 0) as expected,
             case when pr.tracking = 'serialized'
               then coalesce(lv.on_hand, 0) - cardinality(a.missing) + cardinality(a.found)
               else a.qty_counted end as counted,
             a.missing, a.found
        from app.stocktake_lines l2
        join app.variants v on v.id = l2.variant_id
        join app.products pr on pr.id = v.product_id
        left join app.stock_levels lv on lv.variant_id = l2.variant_id and lv.branch_id = s.branch_id
        cross join lateral (
          select array(
                   select u.id from app.device_units u
                    where pr.tracking = 'serialized' and u.variant_id = l2.variant_id and u.branch_id = s.branch_id
                      and u.status in ('in_stock', 'reserved')
                      and not exists (select 1 from app.stocktake_scans sc where sc.stocktake_id = s.id and sc.unit_id = u.id)
                    order by u.id) as missing,
                 array(
                   select distinct u.id from app.stocktake_scans sc join app.device_units u on u.id = sc.unit_id
                    where sc.stocktake_id = s.id and u.variant_id = l2.variant_id and u.status = 'written_off'
                    order by u.id) as found,
                 (select coalesce(sum(c.qty), 0)::int from app.stocktake_counts c where c.line_id = l2.id) as qty_counted
        ) a
       where l2.stocktake_id = s.id
    ) x
   where l.id = x.id;
  update app.stocktakes x set status = 'submitted', submitted_at = private.clock_now() where x.id = s.id;

  select jsonb_build_object(
           'variances', (select count(*) from app.stocktake_lines l where l.stocktake_id = s.id
                           and (l.variance <> 0 or cardinality(l.missing_unit_ids) + cardinality(l.found_unit_ids) > 0)),
           'missing_units', (select coalesce(sum(cardinality(l.missing_unit_ids)), 0) from app.stocktake_lines l
                              where l.stocktake_id = s.id),
           'unexpected_units', (select count(distinct coalesce(x.unit_id::text, x.imei, upper(x.serial_no)))
                                  from private.stocktake_scan_states(s.id) x where x.state <> 'expected'))
    into v_out;

  return private.finish_command(
    ctx,
    v_out,
    jsonb_build_object(
      'entity_type', 'stocktake', 'entity_id', s.id, 'summary', 'submit_stocktake',
      'before', jsonb_build_object('status', s.status), 'after', jsonb_build_object('status', 'submitted') || v_out)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.reopen_stocktake · command · idempotent. Back to counting: the counts
-- and scans stay, the results go.
-- ---------------------------------------------------------------------------
create function api.reopen_stocktake(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  s app.stocktakes;
begin
  ctx := private.begin_command('reopen_stocktake', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('stocktake.apply');

  perform private.check_fields(p, array['stocktake_id']);
  s := private.lock_stocktake(ctx.shop_id, private.get_uuid(p, 'stocktake_id', true), false);
  perform private.require_stocktake_status(s, 'reopen_stocktake', array['submitted']);

  update app.stocktake_lines l
     set expected = null, counted = null, variance = null, missing_unit_ids = '{}', found_unit_ids = '{}'
   where l.stocktake_id = s.id;
  update app.stocktakes x set status = 'counting', submitted_at = null where x.id = s.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('status', 'counting'),
    jsonb_build_object(
      'entity_type', 'stocktake', 'entity_id', s.id, 'summary', 'reopen_stocktake',
      'before', jsonb_build_object('status', s.status), 'after', jsonb_build_object('status', 'counting'))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.apply_stocktake · command · idempotent (3.8). One resolution per line
-- with a difference. A line that loses stock (a negative quantity variance,
-- or missing devices) is lost, stolen, damaged or a correction; a line that
-- only gains is found or a correction. Missing devices lost or stolen need
-- evidence. Missing devices are written off and found ones come back in
-- stock in the stocktake's branch, with the line's reason (found devices of
-- a line that also lost some: 'found'). The devices must still be where
-- submit saw them (state_conflict otherwise: reopen and submit again). One
-- adjustment, reason 'stocktake', carries every movement, even none.
-- ---------------------------------------------------------------------------
create function api.apply_stocktake(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  s app.stocktakes;
  v_res jsonb;
  v_el jsonb;
  v_path text;
  v_line app.stocktake_lines;
  v_reason text;
  v_files uuid[];
  v_all_files uuid[] := '{}';
  v_resolved jsonb := '{}'::jsonb;
  v_lines_seen uuid[] := '{}';
  v_unit_moves jsonb := '[]'::jsonb;
  v_unit_ids uuid[];
  v_moves jsonb := '[]'::jsonb;
  v_pairs jsonb := '[]'::jsonb;
  v_variants uuid[] := '{}';
  v_avg jsonb;
  v_adjustment uuid := gen_random_uuid();
  v_no text;
  v_count int := 0;
  v_value numeric := 0;
  u app.device_units;
  r record;
  i int;
begin
  ctx := private.begin_command('apply_stocktake', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('stocktake.apply');

  perform private.check_fields(p, array['stocktake_id', 'resolutions']);
  s := private.lock_stocktake(ctx.shop_id, private.get_uuid(p, 'stocktake_id', true), false);
  perform private.require_stocktake_status(s, 'apply_stocktake', array['submitted']);

  v_res := coalesce(p -> 'resolutions', 'null'::jsonb);
  if jsonb_typeof(v_res) = 'null' then
    v_res := '[]'::jsonb;
  elsif jsonb_typeof(v_res) <> 'array' then
    perform private.invalid('resolutions', 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v_res) > 5000 then
    perform private.invalid('resolutions', 'max_items', to_jsonb(5000));
  end if;
  for i in 0 .. jsonb_array_length(v_res) - 1 loop
    v_path := 'resolutions[' || i || '].';
    v_el := private.require_object(v_res -> i, 'resolutions[' || i || ']');
    perform private.check_fields(v_el, array['line_id', 'reason', 'attachment_ids'], v_path);
    select * into v_line from app.stocktake_lines l
     where l.id = private.get_uuid(v_el, 'line_id', true, v_path) and l.stocktake_id = s.id;
    if not found then
      perform private.raise('not_found', jsonb_build_object(
        'entity', 'stocktake_line', 'id', v_el ->> 'line_id', 'field', v_path || 'line_id'));
    end if;
    if v_line.id = any (v_lines_seen) then
      perform private.invalid(v_path || 'line_id', 'duplicate');
    end if;
    v_lines_seen := v_lines_seen || v_line.id;
    if v_line.variance = 0 and cardinality(v_line.missing_unit_ids) + cardinality(v_line.found_unit_ids) = 0 then
      perform private.invalid(v_path || 'line_id', 'no_variance');
    end if;
    if coalesce(jsonb_typeof(v_el -> 'reason'), 'null') = 'null' then
      perform private.raise('adjustment_reason_required', jsonb_build_object(
        'line_id', v_line.id, 'field', v_path || 'reason'));
    end if;
    v_reason := private.get_enum(v_el, 'reason', true, array['lost', 'stolen', 'damaged', 'found', 'correction'], v_path);
    if (v_line.variance < 0 or cardinality(v_line.missing_unit_ids) > 0) and v_reason = 'found' then
      perform private.invalid(v_path || 'reason', 'sign', to_jsonb(array['lost', 'stolen', 'damaged', 'correction']));
    end if;
    if not (v_line.variance < 0 or cardinality(v_line.missing_unit_ids) > 0)
       and v_reason in ('lost', 'stolen', 'damaged') then
      perform private.invalid(v_path || 'reason', 'sign', to_jsonb(array['found', 'correction']));
    end if;
    v_files := private.read_adjustment_attachments(ctx.shop_id, v_el, 'attachment_ids', v_path);
    if v_files && v_all_files then
      perform private.invalid(v_path || 'attachment_ids', 'duplicate');
    end if;
    v_all_files := v_all_files || v_files;
    if v_reason in ('lost', 'stolen') and cardinality(v_line.missing_unit_ids) > 0 and cardinality(v_files) = 0 then
      perform private.raise('evidence_required', jsonb_build_object('reason', v_reason, 'line_id', v_line.id));
    end if;
    v_resolved := v_resolved || jsonb_build_object(v_line.id::text, v_reason);
  end loop;
  -- Every line with a difference has its reason.
  v_line := null;
  select l.* into v_line
    from app.stocktake_lines l
   where l.stocktake_id = s.id
     and (l.variance <> 0 or cardinality(l.missing_unit_ids) + cardinality(l.found_unit_ids) > 0)
     and not (v_resolved ? l.id::text)
   order by l.id
   limit 1;
  if v_line.id is not null then
    perform private.raise('adjustment_reason_required', jsonb_build_object('line_id', v_line.id));
  end if;

  -- The devices, locked by id (1.11), still where submit saw them.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_unit_ids
    from (select unnest(l.missing_unit_ids || l.found_unit_ids) as id
            from app.stocktake_lines l where l.stocktake_id = s.id) x;
  for u in
    select d.* from app.device_units d where d.id = any (v_unit_ids) and d.shop_id = ctx.shop_id
     order by d.id for no key update
  loop
    select l.* into v_line from app.stocktake_lines l
     where l.stocktake_id = s.id and (u.id = any (l.missing_unit_ids) or u.id = any (l.found_unit_ids));
    v_reason := v_resolved ->> v_line.id::text;
    if u.id = any (v_line.missing_unit_ids) then
      if u.status <> 'in_stock' or u.branch_id <> s.branch_id then
        perform private.raise('state_conflict', jsonb_build_object(
          'action', 'apply_stocktake', 'entity', 'unit', 'state', u.status, 'unit_id', u.id));
      end if;
      v_unit_moves := v_unit_moves || jsonb_build_array(jsonb_build_object(
        'unit_id', u.id, 'to_status', 'written_off', 'to_branch', s.branch_id, 'type', 'written_off',
        'reason', v_reason, 'doc_line_id', v_line.id));
    else
      if u.status <> 'written_off' then
        perform private.raise('state_conflict', jsonb_build_object(
          'action', 'apply_stocktake', 'entity', 'unit', 'state', u.status, 'unit_id', u.id));
      end if;
      v_unit_moves := v_unit_moves || jsonb_build_array(jsonb_build_object(
        'unit_id', u.id, 'to_status', 'in_stock', 'to_branch', s.branch_id, 'type', 'found',
        'reason', case when v_reason in ('found', 'correction') then v_reason else 'found' end,
        'doc_line_id', v_line.id));
    end if;
    v_pairs := v_pairs || jsonb_build_array(
      jsonb_build_object('variant_id', u.variant_id, 'branch_id', u.branch_id),
      jsonb_build_object('variant_id', u.variant_id, 'branch_id', s.branch_id));
    v_variants := v_variants || u.variant_id;
  end loop;

  -- Quantity lines: their variance on hand, at the average.
  for r in
    select l.variant_id
      from app.stocktake_lines l
      join app.variants v on v.id = l.variant_id
      join app.products x on x.id = v.product_id
     where l.stocktake_id = s.id and x.tracking = 'quantity' and l.variance <> 0
  loop
    v_pairs := v_pairs || jsonb_build_array(jsonb_build_object('variant_id', r.variant_id, 'branch_id', s.branch_id));
    v_variants := v_variants || r.variant_id;
  end loop;
  perform private.lock_levels(ctx.shop_id, v_pairs);
  v_avg := private.lock_costs(v_variants);
  for r in
    select l.id, l.variant_id, l.variance
      from app.stocktake_lines l
      join app.variants v on v.id = l.variant_id
      join app.products x on x.id = v.product_id
     where l.stocktake_id = s.id and x.tracking = 'quantity' and l.variance <> 0
     order by l.variant_id
  loop
    v_moves := v_moves || jsonb_build_array(jsonb_build_object(
      'branch_id', s.branch_id, 'variant_id', r.variant_id, 'bucket', 'on_hand', 'qty', r.variance,
      'doc_line_id', r.id, 'reason', v_resolved ->> r.id::text,
      'unit_cost', (v_avg ->> r.variant_id::text)::bigint));
    v_value := v_value + r.variance::numeric * (v_avg ->> r.variant_id::text)::bigint;
  end loop;
  -- The devices' value, before they move.
  select v_value + coalesce(sum(case when x.to_status = 'written_off' then -1 else 1 end * private.unit_cost_of(d)), 0)
    into v_value
    from jsonb_to_recordset(v_unit_moves) as x(unit_id uuid, to_status text)
    join app.device_units d on d.id = x.unit_id;
  -- The ledger first (insufficient_stock if sales took what is now missing),
  -- then the pool.
  v_count := private.post_moves(ctx.shop_id, 'stock_adjustment', v_adjustment, v_moves);
  for r in
    select (m.value ->> 'variant_id')::uuid as variant_id, (m.value ->> 'qty')::bigint as qty
      from jsonb_array_elements(v_moves) m
     order by 1
  loop
    perform private.pool_adjust(r.variant_id, r.qty);
  end loop;
  v_count := v_count + private.move_units(ctx.shop_id, 'stock_adjustment', v_adjustment, v_unit_moves);

  v_no := private.next_inventory_no(ctx.shop_id, 'stock_adjustment');
  insert into app.stock_adjustments (id, shop_id, branch_id, adjustment_no, reason, stocktake_id, member_id)
  values (v_adjustment, ctx.shop_id, s.branch_id, v_no, 'stocktake', s.id, ctx.member_id);
  update app.attachments a set entity_id = v_adjustment, branch_id = s.branch_id where a.id = any (v_all_files);
  update app.stocktakes x set status = 'applied', applied_at = private.clock_now() where x.id = s.id;

  return private.finish_command(
    ctx,
    jsonb_build_object(
      'adjustment_id', v_adjustment, 'adjustment_no', v_no, 'movements', v_count,
      'value_delta', case when private.has_perm_in(ctx.shop_id, 'cost.view') then v_value::bigint end),
    jsonb_build_object(
      'entity_type', 'stocktake', 'entity_id', s.id, 'summary', 'apply_stocktake',
      'before', jsonb_build_object('status', s.status),
      'after', jsonb_build_object('status', 'applied', 'adjustment_no', v_no, 'movements', v_count,
                                  'resolutions', jsonb_array_length(v_res)))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.cancel_stocktake · command · idempotent. Nothing moves.
-- ---------------------------------------------------------------------------
create function api.cancel_stocktake(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  s app.stocktakes;
  v_reason text;
begin
  ctx := private.begin_command('cancel_stocktake', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('inventory');
  perform private.require_perm('stocktake.count');

  perform private.check_fields(p, array['stocktake_id', 'reason']);
  v_reason := private.get_text(p, 'reason', false, 500);
  s := private.lock_stocktake(ctx.shop_id, private.get_uuid(p, 'stocktake_id', true), false);
  perform private.require_stocktake_status(s, 'cancel_stocktake', array['counting', 'submitted']);
  if v_reason is null then
    perform private.raise('reason_required', jsonb_build_object('field', 'reason'));
  end if;

  update app.stocktakes x
     set status = 'canceled', canceled_at = private.clock_now(), cancel_reason = v_reason
   where x.id = s.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('status', 'canceled'),
    jsonb_build_object(
      'entity_type', 'stocktake', 'entity_id', s.id, 'summary', 'cancel_stocktake', 'reason', v_reason,
      'before', jsonb_build_object('status', s.status), 'after', jsonb_build_object('status', 'canceled'))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Imports (import_batch). Rows the app parsed from a spreadsheet, checked
-- one by one: a row's first error is { row (0-based), field (its column),
-- key, rule? }. Only our own errors (P0001) are caught; anything else fails
-- the command.
-- ---------------------------------------------------------------------------
create function private.import_error(p_row int, p_key text, p_detail text, p_input jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  d jsonb := coalesce(nullif(p_detail, '')::jsonb, '{}'::jsonb);
begin
  return jsonb_build_object(
    'row', p_row,
    'field', coalesce(d ->> 'field', case
      when p_key = 'imei_duplicate' and d ->> 'imei' = p_input ->> 'imei2' then 'imei2'
      when p_key = 'imei_duplicate' then 'imei1'
      when p_key = 'serial_duplicate' then 'serial_no'
      else '' end),
    'key', p_key)
    || case when d ? 'rule' then jsonb_build_object('rule', d ->> 'rule') else '{}'::jsonb end;
end
$$;

-- A row is an object of known columns (the envelope's names are not columns).
create function private.import_row(p_rows jsonb, p_row int, p_columns text[]) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p_rows -> p_row;
  k text;
begin
  if v is null or jsonb_typeof(v) <> 'object' then
    perform private.invalid('', 'type', to_jsonb('object'::text));
  end if;
  for k in select jsonb_object_keys(v) order by 1 loop
    if not (k = any (p_columns)) then
      perform private.invalid(k, 'unknown_field');
    end if;
  end loop;
  return v;
end
$$;

-- Products, one row per variant: { kind, name, brand?, model?, category?
-- (a name: the shop's category of that name, or a new one at the top),
-- tracking? (device: serialized; service: none; others: quantity),
-- warranty_months?, color?, storage?, region?, sku?, barcode?, identity?
-- (serialized devices: imei; other serialized items: serial), price,
-- tax_category?, reorder_point? }. Rows of the same kind, name, brand and
-- model are one product. A product the shop already has is not imported
-- again (name: exists): add its variants with save_variant.
create function private.import_products(p_shop uuid, p_rows jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb;
  v_invalid jsonb := '[]'::jsonb;
  v_groups jsonb := '{}'::jsonb;
  v_group jsonb;
  v_codes jsonb := '{}'::jsonb;
  v_key text;
  v_kind text;
  v_name text;
  v_brand text;
  v_model text;
  v_category text;
  v_tracking text;
  v_warranty int;
  v_v jsonb;
  v_field text;
  v_err text;
  v_detail text;
  v_cats jsonb := '{}'::jsonb;
  v_cat uuid;
  v_new_cats int := 0;
  v_products int := 0;
  v_variants int := 0;
  v_product uuid;
  r record;
  i int;
  j int;
begin
  -- Committed under the catalog lock, so the checks hold for the writes.
  if p_commit then
    perform private.lock_catalog(p_shop);
  end if;
  for i in 0 .. jsonb_array_length(p_rows) - 1 loop
    begin
      v_row := private.import_row(p_rows, i, array[
        'kind', 'name', 'brand', 'model', 'category', 'tracking', 'warranty_months', 'color', 'storage', 'region',
        'sku', 'barcode', 'identity', 'price', 'tax_category', 'reorder_point']);
      v_kind := private.get_enum(v_row, 'kind', true, array['device', 'accessory', 'part', 'service']);
      v_name := private.get_text(v_row, 'name', true);
      v_brand := private.get_text(v_row, 'brand', false);
      v_model := private.get_text(v_row, 'model', false);
      v_category := private.get_text(v_row, 'category', false);
      v_tracking := coalesce(private.get_enum(v_row, 'tracking', false, array['serialized', 'quantity', 'none']),
                             case v_kind when 'device' then 'serialized' when 'service' then 'none' else 'quantity' end);
      perform private.check_tracking(v_kind, v_tracking);
      v_warranty := private.get_int(v_row, 'warranty_months', false, 0, 120);
      v_v := private.read_variant(
        (v_row - array['kind', 'name', 'brand', 'model', 'category', 'tracking', 'warranty_months'])
          || case when coalesce(jsonb_typeof(v_row -> 'identity'), 'null') = 'null' then jsonb_build_object('identity',
               case when v_tracking <> 'serialized' then 'none' when v_kind = 'device' then 'imei' else 'serial' end)
             else '{}'::jsonb end,
        v_tracking, null);

      v_key := v_kind || '|' || lower(v_name) || '|' || lower(coalesce(v_brand, '')) || '|' || lower(coalesce(v_model, ''));
      v_group := v_groups -> v_key;
      if v_group is null then
        if exists (
          select 1 from app.products x
           where x.shop_id = p_shop and x.archived_at is null and x.kind = v_kind and lower(x.name) = lower(v_name)
             and lower(coalesce(x.brand, '')) = lower(coalesce(v_brand, ''))
             and lower(coalesce(x.model, '')) = lower(coalesce(v_model, ''))
        ) then
          perform private.invalid('name', 'exists');
        end if;
        v_group := jsonb_build_object(
          'kind', v_kind, 'name', v_name, 'brand', v_brand, 'model', v_model, 'category', v_category,
          'tracking', v_tracking, 'warranty_months', v_warranty, 'row', i, 'variants', '[]'::jsonb);
      else
        if v_group ->> 'tracking' <> v_tracking then
          perform private.invalid('tracking', 'conflict');
        end if;
        if lower(coalesce(v_group ->> 'category', '')) <> lower(coalesce(v_category, '')) then
          perform private.invalid('category', 'conflict');
        end if;
        if (v_group ->> 'warranty_months')::int is distinct from v_warranty then
          perform private.invalid('warranty_months', 'conflict');
        end if;
        for j in 0 .. jsonb_array_length(v_group -> 'variants') - 1 loop
          if lower(coalesce(v_group -> 'variants' -> j ->> 'storage', '')) = lower(coalesce(v_v ->> 'storage', ''))
             and lower(coalesce(v_group -> 'variants' -> j ->> 'color', '')) = lower(coalesce(v_v ->> 'color', ''))
             and lower(coalesce(v_group -> 'variants' -> j ->> 'region', '')) = lower(coalesce(v_v ->> 'region', '')) then
            perform private.invalid('variant', 'duplicate');
          end if;
        end loop;
      end if;
      -- SKUs and barcodes: free in the shop and in the file.
      foreach v_field in array array['sku', 'barcode'] loop
        if v_codes ? upper(v_v ->> v_field) then
          perform private.raise('sku_taken', jsonb_build_object('field', v_field));
        end if;
      end loop;
      perform private.check_variant_codes(p_shop, jsonb_build_array(
        jsonb_build_object('code', v_v ->> 'sku', 'field', 'sku', 'owner', 'row'),
        jsonb_build_object('code', v_v ->> 'barcode', 'field', 'barcode', 'owner', 'row')));

      v_groups := v_groups || jsonb_build_object(v_key, jsonb_set(v_group, '{variants}',
        (v_group -> 'variants') || jsonb_build_array(v_v || jsonb_build_object('id', gen_random_uuid()))));
      if v_v ->> 'sku' is not null then
        v_codes := v_codes || jsonb_build_object(upper(v_v ->> 'sku'), i);
      end if;
      if v_v ->> 'barcode' is not null then
        v_codes := v_codes || jsonb_build_object(upper(v_v ->> 'barcode'), i);
      end if;
    exception when sqlstate 'P0001' then
      get stacked diagnostics v_err = message_text, v_detail = pg_exception_detail;
      v_invalid := v_invalid || jsonb_build_array(private.import_error(i, v_err, v_detail, p_rows -> i));
    end;
  end loop;
  if not p_commit or jsonb_array_length(v_invalid) > 0 then
    return jsonb_build_object('invalid', v_invalid);
  end if;

  -- Categories by name: the shop's (not archived, the oldest of that name),
  -- else a new one at the top, spelled as in its first row.
  for r in
    select lower(x.value ->> 'category') as lname,
           (array_agg(x.value ->> 'category' order by (x.value ->> 'row')::int))[1] as name
      from jsonb_each(v_groups) x
     where x.value ->> 'category' is not null
     group by lower(x.value ->> 'category')
     order by 1
  loop
    v_cat := null;
    select c.id into v_cat from app.categories c
     where c.shop_id = p_shop and c.archived_at is null and lower(c.name) = r.lname
     order by c.created_at, c.id
     limit 1;
    if v_cat is null then
      insert into app.categories (shop_id, name) values (p_shop, r.name) returning id into v_cat;
      v_new_cats := v_new_cats + 1;
    end if;
    v_cats := v_cats || jsonb_build_object(r.lname, v_cat);
  end loop;

  for r in select x.value as g from jsonb_each(v_groups) x order by (x.value ->> 'row')::int loop
    insert into app.products (shop_id, kind, name, brand, model, category_id, tracking, warranty_months)
    values (p_shop, r.g ->> 'kind', r.g ->> 'name', r.g ->> 'brand', r.g ->> 'model',
            (v_cats ->> lower(r.g ->> 'category'))::uuid, r.g ->> 'tracking', (r.g ->> 'warranty_months')::int)
    returning id into v_product;
    insert into app.variants (
      id, shop_id, product_id, color, storage, region, sku, barcode, identity, price, tax_category, reorder_point)
    select x.id, p_shop, v_product, x.color, x.storage, x.region, x.sku, x.barcode, x.identity, x.price,
           x.tax_category, x.reorder_point
      from jsonb_to_recordset(r.g -> 'variants') as x(
             id uuid, color text, storage text, region text, sku text, barcode text, identity text, price bigint,
             tax_category text, reorder_point int);
    insert into app.variant_costs (variant_id, shop_id)
    select (x.value ->> 'id')::uuid, p_shop from jsonb_array_elements(r.g -> 'variants') x;
    insert into app.price_history (shop_id, variant_id, price, member_id)
    select p_shop, (x.value ->> 'id')::uuid, (x.value ->> 'price')::bigint, private.ctx_member()
      from jsonb_array_elements(r.g -> 'variants') x;
    v_products := v_products + 1;
    v_variants := v_variants + jsonb_array_length(r.g -> 'variants');
  end loop;
  return jsonb_build_object('invalid', v_invalid, 'created', jsonb_build_object(
    'products', v_products, 'variants', v_variants, 'categories', v_new_cats));
end
$$;

-- Opening stock, into the request's branch: { variant_id? | sku? | barcode?
-- (the first given finds the variant), unit_cost, qty (quantity items),
-- and for a device imei1?, imei2?, serial_no?, condition? (default new),
-- grade?, price?, supplier_warranty_until? }, one row per device. One goods
-- receipt of kind opening_balance; rows of one variant and cost share a line.
create function private.import_opening_stock(p_shop uuid, p_branch uuid, p_rows jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb;
  v_invalid jsonb := '[]'::jsonb;
  v_lines jsonb := '{}'::jsonb;
  v_line jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_var app.variants;
  v_tracking text;
  v_field text;
  v_code text;
  v_id uuid;
  v_cost bigint;
  v_qty bigint;
  v_unit jsonb;
  v_key text;
  v_err text;
  v_detail text;
  v_norm jsonb;
  v_out jsonb;
  i int;
begin
  -- Committed under the IMEI lock, so the checks hold for the writes.
  if p_commit then
    perform private.lock_imeis(p_shop);
  end if;
  for i in 0 .. jsonb_array_length(p_rows) - 1 loop
    begin
      v_row := private.import_row(p_rows, i, array[
        'variant_id', 'sku', 'barcode', 'qty', 'unit_cost', 'imei1', 'imei2', 'serial_no', 'condition', 'grade',
        'price', 'supplier_warranty_until']);
      v_id := private.get_uuid(v_row, 'variant_id', false);
      v_field := 'variant_id';
      if v_id is null then
        foreach v_field in array array['sku', 'barcode'] loop
          v_code := private.get_text(v_row, v_field, false, 64);
          exit when v_code is not null;
        end loop;
        if v_code is null then
          perform private.invalid('sku', 'required');
        end if;
        select v.id into v_id from app.variants v
         where v.shop_id = p_shop
           and upper(case v_field when 'sku' then v.sku else v.barcode end) = upper(v_code);
        if v_id is null then
          perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'field', v_field));
        end if;
      end if;
      v_var := private.stock_variant(p_shop, v_id, v_field, 'import_batch');
      select x.tracking into v_tracking from app.products x where x.id = v_var.product_id;
      v_cost := private.get_int(v_row, 'unit_cost', true, 0, null);
      if v_cost > 10000000 then
        perform private.raise('amount_out_of_range', jsonb_build_object('field', 'unit_cost', 'max', 10000000));
      end if;
      if v_tracking = 'quantity' then
        foreach v_field in array array['imei1', 'imei2', 'serial_no', 'condition', 'grade', 'price',
                                       'supplier_warranty_until'] loop
          if coalesce(jsonb_typeof(v_row -> v_field), 'null') <> 'null' then
            perform private.invalid(v_field, 'not_allowed');
          end if;
        end loop;
        v_qty := private.get_int(v_row, 'qty', true, 1, 100000);
        v_key := v_var.id::text || '|' || v_cost || '|quantity';
        v_line := coalesce(v_lines -> v_key, jsonb_build_object(
          'variant_id', v_var.id, 'unit_cost', v_cost, 'pooled', true, 'qty', 0, 'units', '[]'::jsonb, 'row', i));
        v_line := jsonb_set(v_line, '{qty}', to_jsonb((v_line ->> 'qty')::bigint + v_qty));
      else
        perform private.get_int(v_row, 'qty', false, 1, 1);
        v_unit := private.read_receipt_unit(
          (v_row - array['variant_id', 'sku', 'barcode', 'qty', 'unit_cost'])
            || case when coalesce(jsonb_typeof(v_row -> 'condition'), 'null') = 'null'
                 then jsonb_build_object('condition', 'new') else '{}'::jsonb end,
          v_var.identity, '');
        if v_seen ? coalesce(v_unit ->> 'imei1', '') then
          perform private.raise('imei_duplicate', jsonb_build_object('imei', v_unit ->> 'imei1', 'field', 'imei1'));
        end if;
        if v_seen ? coalesce(v_unit ->> 'imei2', '') then
          perform private.raise('imei_duplicate', jsonb_build_object('imei', v_unit ->> 'imei2', 'field', 'imei2'));
        end if;
        if v_seen ? ('serial:' || upper(coalesce(v_unit ->> 'serial_no', ''))) and v_unit ->> 'serial_no' is not null then
          perform private.raise('serial_duplicate', jsonb_build_object('serial_no', v_unit ->> 'serial_no', 'field', 'serial_no'));
        end if;
        perform private.check_new_codes(p_shop, jsonb_build_array(v_unit));
        v_key := v_var.id::text || '|' || v_cost || '|units';
        v_line := coalesce(v_lines -> v_key, jsonb_build_object(
          'variant_id', v_var.id, 'unit_cost', v_cost, 'pooled', false, 'qty', 0, 'units', '[]'::jsonb, 'row', i));
        v_line := jsonb_set(jsonb_set(v_line, '{qty}', to_jsonb((v_line ->> 'qty')::int + 1)),
                            '{units}', (v_line -> 'units') || jsonb_build_array(v_unit));
        v_seen := v_seen
          || case when v_unit ->> 'imei1' is not null then jsonb_build_object(v_unit ->> 'imei1', i) else '{}'::jsonb end
          || case when v_unit ->> 'imei2' is not null then jsonb_build_object(v_unit ->> 'imei2', i) else '{}'::jsonb end
          || case when v_unit ->> 'serial_no' is not null
               then jsonb_build_object('serial:' || upper(v_unit ->> 'serial_no'), i) else '{}'::jsonb end;
      end if;
      v_lines := v_lines || jsonb_build_object(v_key, v_line);
    exception when sqlstate 'P0001' then
      get stacked diagnostics v_err = message_text, v_detail = pg_exception_detail;
      v_invalid := v_invalid || jsonb_build_array(private.import_error(i, v_err, v_detail, p_rows -> i));
    end;
  end loop;
  if not p_commit or jsonb_array_length(v_invalid) > 0 then
    return jsonb_build_object('invalid', v_invalid);
  end if;

  select coalesce(jsonb_agg(l.line || jsonb_build_object('line_id', gen_random_uuid(), 'line_no', l.n) order by l.n),
                  '[]'::jsonb)
    into v_norm
    from (select x.value - 'row' as line, row_number() over (order by (x.value ->> 'row')::int, x.key) as n
            from jsonb_each(v_lines) x) l;
  v_out := private.post_receipt(p_shop, p_branch, 'opening_balance', v_norm, null, null);
  return jsonb_build_object('invalid', v_invalid, 'created', jsonb_build_object(
    'units', jsonb_array_length(v_out -> 'unit_ids'),
    'quantity', (select coalesce(sum((l.value ->> 'qty')::bigint), 0) from jsonb_array_elements(v_norm) l
                  where (l.value ->> 'pooled')::boolean),
    'receipt_id', v_out ->> 'receipt_id', 'receipt_no', v_out ->> 'receipt_no'));
end
$$;

-- ---------------------------------------------------------------------------
-- api.import_batch · command · idempotent. validate checks every row and
-- writes nothing but the command's own record; commit writes all or nothing
-- (import_rows_invalid). Customers and suppliers arrive with their modules
-- (M3, M5): after the feature and permission checks, validation_failed
-- (kind: not_supported).
-- ---------------------------------------------------------------------------
create function api.import_batch(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_kind text;
  v_mode text;
  v_rows jsonb;
  v_result jsonb;
  v_invalid int;
  v_data jsonb;
  v_batch uuid;
begin
  ctx := private.begin_command('import_batch', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  v_kind := private.get_enum(p, 'kind', true, array['products', 'opening_stock', 'customers', 'suppliers']);
  perform private.require_feature(case v_kind when 'customers' then 'customers' when 'suppliers' then 'purchasing'
                                  else 'inventory' end);
  perform private.require_perm('import.run');
  if v_kind = 'customers' then
    perform private.require_perm('customers.manage');
  elsif v_kind = 'suppliers' then
    perform private.require_perm('suppliers.manage');
  end if;

  perform private.check_fields(p, array['kind', 'mode', 'rows']);
  v_mode := private.get_enum(p, 'mode', true, array['validate', 'commit']);
  v_rows := p -> 'rows';
  if v_rows is null or jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then
    perform private.invalid('rows', 'min_items', to_jsonb(1));
  end if;
  if jsonb_array_length(v_rows) > 2000 then
    perform private.invalid('rows', 'max_items', to_jsonb(2000));
  end if;
  if v_kind in ('customers', 'suppliers') then
    perform private.invalid('kind', 'not_supported', to_jsonb(array['products', 'opening_stock']));
  end if;

  if v_kind = 'products' then
    v_result := private.import_products(ctx.shop_id, v_rows, v_mode = 'commit');
  else
    perform private.require_branch(ctx.branch_id);
    v_result := private.import_opening_stock(ctx.shop_id, ctx.branch_id, v_rows, v_mode = 'commit');
  end if;
  v_invalid := jsonb_array_length(v_result -> 'invalid');
  if v_mode = 'commit' and v_invalid > 0 then
    perform private.raise('import_rows_invalid', jsonb_build_object('count', v_invalid, 'invalid', v_result -> 'invalid'));
  end if;
  v_data := jsonb_build_object('valid', jsonb_array_length(v_rows) - v_invalid, 'invalid', v_result -> 'invalid');
  if v_mode = 'commit' then
    v_data := v_data || jsonb_build_object('created', v_result -> 'created');
    -- A catalog import is the shop's; opening stock its branch's (2.3).
    insert into app.import_batches (shop_id, branch_id, kind, rows, created, receipt_id, member_id)
    values (ctx.shop_id, case when v_kind = 'opening_stock' then ctx.branch_id end, v_kind, jsonb_array_length(v_rows),
            v_result -> 'created', (v_result -> 'created' ->> 'receipt_id')::uuid, ctx.member_id)
    returning id into v_batch;
  end if;

  return private.finish_command(
    ctx,
    v_data,
    jsonb_build_object(
      'entity_type', 'import_batch', 'entity_id', v_batch, 'summary', 'import_batch',
      'after', jsonb_build_object('kind', v_kind, 'mode', v_mode, 'rows', jsonb_array_length(v_rows),
                                  'invalid', v_invalid, 'created', v_result -> 'created'))
  );
end
$$;

grant execute on function
  api.start_stocktake(jsonb),
  api.record_stocktake_counts(jsonb),
  api.submit_stocktake(jsonb),
  api.reopen_stocktake(jsonb),
  api.apply_stocktake(jsonb),
  api.cancel_stocktake(jsonb),
  api.import_batch(jsonb)
to authenticated;
