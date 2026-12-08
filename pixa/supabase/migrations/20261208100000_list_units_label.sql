-- api.list_units names each device (M1's screens): its variant's label, its
-- product and when it was received, as get_unit does, so the devices' list
-- reads «iPhone 15 · 128GB · أسود» without a query per row. The filters, the
-- order and the paging are 20261207090300_inventory_queries.sql's, unchanged.

-- ---------------------------------------------------------------------------
-- api.list_units · query. Newest first. q: part of an IMEI or serial number.
-- ---------------------------------------------------------------------------
create or replace function api.list_units(p jsonb) returns jsonb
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
               private.unit_json(u, v.price, case when u.condition = 'new' then c.avg_cost else uc.specific_cost end)
               || jsonb_build_object(
                    'label', private.variant_label(pr.name, v.storage, v.color, v.region),
                    'product_id', v.product_id, 'created_at', u.created_at) as item
          from app.device_units u
          join app.variants v on v.id = u.variant_id
          join app.products pr on pr.id = v.product_id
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
