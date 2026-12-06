-- Demo seed: built through the same commands the UI calls (plan 3.5), in one
-- call. 60 days of history: 2 branches, 4 units received and 2 sold per day.
-- Runs as the migration role with the owner's claims set locally, so the
-- commands see auth.uid() = the demo owner. Not a migration: never on a server.
do $$
declare
  v_owner uuid := '00000000-0000-4000-8000-00000000d3e0';
  v_shop jsonb;
  v_shop_id uuid;
  v_branches uuid[];
  v_branch uuid;
  v_unit uuid;
  d int;
  i int;
begin
  insert into auth.users (id, email, role, aud)
  values (v_owner, 'owner@demo.pixa.test', 'authenticated', 'authenticated');
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  v_shop := api.create_shop(
    '{"name": "متجر بيكسا التجريبي", "branches": [{"name": "الرياض", "code": "RUH"}, {"name": "جدة", "code": "JED"}]}');
  v_shop_id := (v_shop ->> 'shop_id')::uuid;
  select array_agg((b ->> 'id')::uuid order by b ->> 'code' desc)
    into v_branches from jsonb_array_elements(v_shop -> 'branches') b;

  for d in reverse 60..1 loop
    perform set_config('pixa.clock_now', (now() - make_interval(days => d))::text, true);
    for i in 1..4 loop
      v_branch := v_branches[1 + (i % 2)];
      v_unit := (api.receive_unit(jsonb_build_object(
        'shop_id', v_shop_id, 'branch_id', v_branch,
        'model', (array['iPhone 17 Pro 256GB', 'Galaxy S26 Ultra 512GB', 'iPhone 16 128GB', 'Galaxy A57 256GB'])[i],
        'imei', '35' || lpad((d * 10 + i)::text, 13, '0'),
        'price_halalas', (array[489900, 529900, 299900, 159900])[i])) ->> 'unit_id')::uuid;
      if i <= 2 then
        perform api.sell_unit(jsonb_build_object(
          'shop_id', v_shop_id, 'branch_id', v_branch, 'unit_id', v_unit,
          'idempotency_key', 'seed-' || d || '-' || i));
      end if;
    end loop;
  end loop;
end
$$;
