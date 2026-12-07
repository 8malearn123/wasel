-- M0: the frame, access and add-ons (docs/contracts.md section 4, M0).
--
-- Commands: SECURITY DEFINER, volatile, through begin_command/finish_command.
-- Queries: SECURITY INVOKER, stable, through begin_query, under row level
-- security.

-- ---------------------------------------------------------------------------
-- Settings: sections, defaults and the rules for each field
-- ---------------------------------------------------------------------------
create function private.settings_defaults() returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'sales', jsonb_build_object('prices_include_vat', true, 'require_customer_for_standard', true),
    'shifts', jsonb_build_object('shift_variance_tolerance', 0, 'float_policy', 'carry'),
    'returns', jsonb_build_object('return_window_days', 7, 'refund_default', 'original_tender'),
    'warranty', jsonb_build_object('new_months', 24, 'used_months', 12, 'repair_months', 12),
    'receipt', jsonb_build_object('paper', '80mm', 'language', 'ar', 'footer', '', 'show_logo', true),
    'repairs', jsonb_build_object(
      'terms_text', '',
      'terms_version', 1,
      'intake_checklist', jsonb_build_array('الشاشة', 'الكاميرا', 'الشحن', 'الصوت', 'الشبكة', 'بصمة الوجه أو الإصبع'),
      'qc_checklist', jsonb_build_array('الشاشة', 'الكاميرا', 'الشحن', 'الصوت', 'الشبكة', 'بصمة الوجه أو الإصبع'),
      'abandon_notice_days', 30
    ),
    'loyalty_display', jsonb_build_object('show_points_on_receipt', true)
  )
$$;

-- Field rules per section. terms_version is read-only: it goes up when
-- terms_text changes.
create function private.settings_rules() returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'sales', jsonb_build_object(
      'prices_include_vat', jsonb_build_object('type', 'bool'),
      'require_customer_for_standard', jsonb_build_object('type', 'bool')),
    'shifts', jsonb_build_object(
      'shift_variance_tolerance', jsonb_build_object('type', 'int', 'min', 0, 'max', 10000000),
      'float_policy', jsonb_build_object('type', 'enum', 'values', jsonb_build_array('carry', 'empty'))),
    'returns', jsonb_build_object(
      'return_window_days', jsonb_build_object('type', 'int', 'min', 0, 'max', 365),
      'refund_default', jsonb_build_object('type', 'enum', 'values', jsonb_build_array('original_tender', 'store_credit'))),
    'warranty', jsonb_build_object(
      'new_months', jsonb_build_object('type', 'int', 'min', 0, 'max', 120),
      'used_months', jsonb_build_object('type', 'int', 'min', 0, 'max', 120),
      'repair_months', jsonb_build_object('type', 'int', 'min', 0, 'max', 120)),
    'receipt', jsonb_build_object(
      'paper', jsonb_build_object('type', 'enum', 'values', jsonb_build_array('80mm', 'a4')),
      'language', jsonb_build_object('type', 'enum', 'values', jsonb_build_array('ar', 'ar_en')),
      'footer', jsonb_build_object('type', 'text', 'max', 500),
      'show_logo', jsonb_build_object('type', 'bool')),
    'repairs', jsonb_build_object(
      'terms_text', jsonb_build_object('type', 'text', 'max', 2000),
      'terms_version', jsonb_build_object('type', 'read_only'),
      'intake_checklist', jsonb_build_object('type', 'text_list', 'max_items', 30, 'max', 120),
      'qc_checklist', jsonb_build_object('type', 'text_list', 'max_items', 30, 'max', 120),
      'abandon_notice_days', jsonb_build_object('type', 'int', 'min', 1, 'max', 365)),
    'loyalty_display', jsonb_build_object(
      'show_points_on_receipt', jsonb_build_object('type', 'bool'))
  )
$$;

-- current || the validated changes in p_values.
create function private.merge_settings(p_section text, p_current jsonb, p_values jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_rules jsonb := private.settings_rules() -> p_section;
  v_out jsonb := p_current;
  v_key text;
  v_rule jsonb;
  v_path text;
  v_text text;
  v_item jsonb;
  v_list jsonb;
  v_i int;
begin
  perform private.require_object(p_values, 'values');
  for v_key in select jsonb_object_keys(p_values) order by 1 loop
    v_path := 'values.' || v_key;
    v_rule := v_rules -> v_key;
    if v_rule is null then
      perform private.invalid(v_path, 'unknown_field');
    end if;
    case v_rule ->> 'type'
      when 'read_only' then
        perform private.invalid(v_path, 'read_only');
      when 'bool' then
        v_out := v_out || jsonb_build_object(v_key, private.get_bool(p_values, v_key, true, 'values.'));
      when 'int' then
        v_out := v_out || jsonb_build_object(v_key, private.get_int(
          p_values, v_key, true, (v_rule ->> 'min')::bigint, (v_rule ->> 'max')::bigint, 'values.'));
      when 'enum' then
        v_out := v_out || jsonb_build_object(v_key, private.get_enum(
          p_values, v_key, true, array(select jsonb_array_elements_text(v_rule -> 'values')), 'values.'));
      when 'text' then
        if jsonb_typeof(p_values -> v_key) = 'null' then
          v_text := '';
        else
          v_text := coalesce(private.get_text(p_values, v_key, false, (v_rule ->> 'max')::int, 'values.'), '');
        end if;
        v_out := v_out || jsonb_build_object(v_key, v_text);
      when 'text_list' then
        v_list := p_values -> v_key;
        if jsonb_typeof(v_list) is distinct from 'array' then
          perform private.invalid(v_path, 'type', to_jsonb('array'::text));
        end if;
        if jsonb_array_length(v_list) > (v_rule ->> 'max_items')::int then
          perform private.invalid(v_path, 'max_items', v_rule -> 'max_items');
        end if;
        v_item := '[]'::jsonb;
        for v_i in 0 .. jsonb_array_length(v_list) - 1 loop
          v_text := private.get_text(
            jsonb_build_object('x', v_list -> v_i), 'x', true, (v_rule ->> 'max')::int, '');
          v_item := v_item || to_jsonb(v_text);
        end loop;
        v_out := v_out || jsonb_build_object(v_key, v_item);
      else
        raise exception using errcode = '22023', message = 'unknown settings rule ' || (v_rule ->> 'type');
    end case;
  end loop;
  if p_section = 'repairs' and (v_out ->> 'terms_text') is distinct from (p_current ->> 'terms_text') then
    v_out := v_out || jsonb_build_object('terms_version', coalesce((p_current ->> 'terms_version')::int, 0) + 1);
  end if;
  return v_out;
end
$$;

-- ---------------------------------------------------------------------------
-- Shapes shared by the endpoints (contracts 1.13)
-- ---------------------------------------------------------------------------

-- ShopProfile. `missing` lists what blocks real issuing (contracts 1.10).
create function private.shop_profile(p_shop uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id,
    'trade_name', s.trade_name,
    'legal_name', s.legal_name,
    'vat_registered', s.vat_registered,
    'vat_number', s.vat_number,
    'cr_number', s.cr_number,
    'address', s.address,
    'phone', s.phone,
    'email', s.email,
    'logo_url', (select a.storage_path from app.attachments a where a.id = s.logo_attachment_id and a.shop_id = s.id),
    'timezone', s.timezone,
    'complete', cardinality(m.missing) = 0,
    'missing', to_jsonb(m.missing),
    'version', s.version
  )
  from app.shops s
  cross join lateral (
    select array_remove(array[
      case when s.legal_name is null then 'legal_name' end,
      case when s.vat_registered and s.vat_number is null then 'vat_number' end,
      case when s.cr_number is null then 'cr_number' end,
      case when s.address is null then 'address' end
    ], null) as missing
  ) m
  where s.id = p_shop
$$;

-- BranchSummary[]: all branches, or those of one member.
create function private.branch_summaries(p_shop uuid, p_member uuid default null) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id,
      'name', b.name,
      'code', b.code,
      'ordinal', b.ordinal,
      'active', b.active,
      'operable', b.active and b.ordinal <= private.quota(p_shop, 'branches'),
      'address', b.address,
      'issuing_unit_code', u.code,
      'egs_status', u.egs_status
    ) order by b.ordinal), '[]'::jsonb)
    from app.branches b
    left join app.issuing_units u on u.branch_id = b.id
   where b.shop_id = p_shop
     and (p_member is null or exists (
       select 1 from app.memberships m
        where m.id = p_member and m.shop_id = p_shop
          and (m.all_branches or exists (
            select 1 from app.membership_branches mb where mb.membership_id = m.id and mb.branch_id = b.id))
     ))
$$;

-- A role and its permissions, as list_roles returns it. `key` names a
-- built-in role (the screens translate it); `version` is what update_role
-- asks for.
create function private.role_json(p_role uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'key', r.key,
    'name', r.name,
    'is_system', r.is_system,
    'version', r.version,
    'member_count', (select count(*) from app.memberships m where m.role_id = r.id and m.active),
    'permissions', coalesce((
      select jsonb_agg(jsonb_build_object('key', rp.perm_key, 'mode', rp.mode, 'limit', rp.limit_value)
                       order by p.sort)
        from app.role_permissions rp join app.permissions p on p.key = rp.perm_key
       where rp.role_id = r.id
    ), '[]'::jsonb)
  )
  from app.roles r
  where r.id = p_role
$$;

-- The permissions of a custom role, validated: [{ key, mode, limit? }].
create function private.read_role_permissions(p jsonb, p_field text) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_item jsonb;
  v_path text;
  v_key text;
  v_perm app.permissions;
  v_mode text;
  v_limit bigint;
  v_seen text[] := '{}';
  v_i int;
begin
  if p is null or jsonb_typeof(p) is distinct from 'array' then
    perform private.invalid(p_field, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(p) > 200 then
    perform private.invalid(p_field, 'max_items', to_jsonb(200));
  end if;
  for v_i in 0 .. jsonb_array_length(p) - 1 loop
    v_item := p -> v_i;
    v_path := p_field || '[' || v_i || '].';
    perform private.check_fields(v_item, array['key', 'mode', 'limit'], v_path);
    v_key := private.get_text(v_item, 'key', true, 80, v_path);
    select * into v_perm from app.permissions x where x.key = v_key;
    if not found then
      perform private.invalid(v_path || 'key', 'unknown');
    end if;
    if v_perm.owner_only then
      perform private.raise('role_permission_forbidden', jsonb_build_object('perm', v_key));
    end if;
    if v_key = any (v_seen) then
      perform private.invalid(v_path || 'key', 'duplicate');
    end if;
    v_seen := v_seen || v_key;
    v_mode := private.get_enum(v_item, 'mode', true, array['allow', 'approval'], v_path);
    -- 'approval' only where a command asks for one (◐ and ✓≤ in 2.3): on any
    -- other key nothing would ever ask, and the key's queries would not care.
    if v_mode = 'approval' and not v_perm.approvable then
      perform private.invalid(v_path || 'mode', 'not_supported');
    end if;
    v_limit := private.get_int(v_item, 'limit', false, 0, null, v_path);
    if v_limit is not null and v_perm.limit_unit is null then
      perform private.invalid(v_path || 'limit', 'not_supported');
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', v_key, 'mode', v_mode, 'limit', v_limit));
  end loop;
  return v_out;
end
$$;

-- Role names are unique in the shop, built-in names included.
create function private.role_name_taken(p_shop uuid, p_name text, p_except uuid default null) returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select 1 from app.roles r
     where r.shop_id = p_shop and lower(r.name) = lower(p_name)
       and (p_except is null or r.id <> p_except)
  )
$$;

-- ---------------------------------------------------------------------------
-- api.create_shop · command · idempotent
-- ---------------------------------------------------------------------------
create function api.create_shop(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_trade_name text;
  v_legal_name text;
  v_vat_registered boolean;
  v_vat_number text;
  v_cr_number text;
  v_address jsonb;
  v_phone text;
  v_branch jsonb;
  v_branch_name text;
  v_branch_code text;
  v_branch_address jsonb;
  v_claims jsonb := private.jwt_claims();
  v_owner_name text;
  v_now timestamptz := private.clock_now();
  v_trial_ends_at timestamptz := private.clock_now() + interval '14 days';
  v_shop uuid;
  v_branch_id uuid;
  v_owner_role uuid;
  v_member uuid;
  v_owned int;
  v_unpaid int;
begin
  ctx := private.begin_command('create_shop', p, 'user');
  if ctx.replay is not null then return ctx.replay; end if;
  -- No shop yet: no subscription mode, feature or permission to check.

  perform private.check_fields(p, array[
    'trade_name', 'legal_name', 'vat_registered', 'vat_number', 'cr_number', 'address', 'phone', 'branch']);
  v_trade_name := private.get_text(p, 'trade_name', true);
  v_legal_name := private.get_text(p, 'legal_name', false);
  v_vat_registered := private.get_bool(p, 'vat_registered', true);
  v_vat_number := private.validate_vat_number(private.get_text(p, 'vat_number', false, 50));
  if v_vat_registered and v_vat_number is null then
    perform private.invalid('vat_number', 'required');
  end if;
  v_cr_number := private.validate_cr_number(private.get_text(p, 'cr_number', false, 50));
  v_address := private.read_address(p -> 'address', 'address');
  v_phone := private.normalize_phone(private.get_text(p, 'phone', false, 50));
  if not (p ? 'branch') or jsonb_typeof(p -> 'branch') = 'null' then
    perform private.invalid('branch', 'required');
  end if;
  v_branch := private.require_object(p -> 'branch', 'branch');
  perform private.check_fields(v_branch, array['name', 'code', 'address'], 'branch.');
  v_branch_name := private.get_text(v_branch, 'name', true, 120, 'branch.');
  v_branch_code := upper(coalesce(private.get_text(v_branch, 'code', false, 20, 'branch.'), 'B01'));
  if v_branch_code !~ '^[A-Z][A-Z0-9]{1,5}$' then
    perform private.invalid('branch.code', 'format', to_jsonb('^[A-Z][A-Z0-9]{1,5}$'::text));
  end if;
  if v_branch_code = 'WEB' then
    perform private.raise('branch_code_taken', jsonb_build_object('code', v_branch_code));
  end if;
  v_branch_address := private.read_address(v_branch -> 'address', 'branch.address');
  v_owner_name := left(coalesce(
    nullif(btrim(v_claims #>> '{user_metadata,name}'), ''),
    nullif(btrim(v_claims #>> '{user_metadata,full_name}'), ''),
    'المالك'
  ), 120);

  -- D28: at most 3 shops without a successful payment per owner, and the
  -- trial's message credits for the first shop only. Two calls of the same
  -- user wait for each other here, so they cannot both pass the count.
  perform pg_advisory_xact_lock(hashtextextended('pixa.create_shop:' || ctx.user_id::text, 0));
  select count(*)::int,
         count(*) filter (where not exists (
           select 1 from app.subscription_invoices i where i.shop_id = m.shop_id and i.status = 'paid'))::int
    into v_owned, v_unpaid
    from app.memberships m
   where m.user_id = ctx.user_id and m.is_owner;
  if v_unpaid >= 3 then
    perform private.raise('quota_exceeded', jsonb_build_object('quota', 'unpaid_shops', 'limit', 3));
  end if;

  -- The shop, its first branch, the branch and store issuing units, a drawer,
  -- counters and default settings.
  insert into app.shops (trade_name, legal_name, vat_registered, vat_number, cr_number, address, phone, created_by)
  values (v_trade_name, v_legal_name, v_vat_registered, v_vat_number, v_cr_number, v_address, v_phone, ctx.user_id)
  returning id into v_shop;
  insert into app.branches (shop_id, name, code, ordinal, address)
  values (v_shop, v_branch_name, v_branch_code, 1, v_branch_address)
  returning id into v_branch_id;
  insert into app.issuing_units (shop_id, branch_id, code)
  values (v_shop, v_branch_id, v_branch_code), (v_shop, null, 'WEB');
  insert into app.registers (shop_id, branch_id, name) values (v_shop, v_branch_id, 'الدرج 1');
  insert into app.doc_counters (shop_id, kind, prefix)
  values (v_shop, 'purchase_order', 'PO'), (v_shop, 'transfer', 'TR'),
         (v_shop, 'repair_ticket', 'RT'), (v_shop, 'stocktake', 'ST');
  insert into app.shop_settings (shop_id, section, config)
  select v_shop, s.key, s.value from jsonb_each(private.settings_defaults()) s;

  -- The built-in roles, copied, and the owner.
  insert into app.roles (shop_id, key, name)
  select v_shop, r.key, r.name_ar from private.system_roles r;
  insert into app.role_permissions (role_id, shop_id, perm_key, mode, limit_value)
  select ro.id, v_shop, g.perm_key, g.mode, g.limit_value
    from private.system_role_grants g
    join app.roles ro on ro.shop_id = v_shop and ro.key = g.role_key;
  select r.id into v_owner_role from app.roles r where r.shop_id = v_shop and r.key = 'owner';
  insert into app.memberships (shop_id, user_id, role_id, is_owner, display_name, all_branches)
  values (v_shop, ctx.user_id, v_owner_role, true, v_owner_name, true)
  returning id into v_member;

  -- The trial (contracts 2.2, 3.10): the plan and the add-ons in the trial,
  -- 14 days, and the trial's message credits for the owner's first shop (D28).
  insert into app.shop_subscription (shop_id, status, trial_ends_at, trial_used)
  values (v_shop, 'trialing', v_trial_ends_at, true);
  insert into app.shop_addons (shop_id, addon_key, status, quantity, trial_ends_at, trial_used)
  select v_shop, a.key, 'trialing', 1, v_trial_ends_at, true
    from app.addons a
   where a.type = 'toggle' and a.in_trial;
  insert into app.message_credit_ledger (shop_id, delta, reason)
  select v_shop, a.trial_credits, 'trial_grant'
    from app.addons a
   where a.type = 'consumption' and a.in_trial and a.trial_credits > 0
     and v_owned = 0;

  return private.finish_command(
    ctx,
    jsonb_build_object('shop_id', v_shop, 'branch_id', v_branch_id, 'member_id', v_member, 'trial_ends_at', v_trial_ends_at),
    jsonb_build_object(
      'shop_id', v_shop, 'member_id', v_member, 'entity_type', 'shop', 'entity_id', v_shop,
      'summary', 'create_shop',
      'after', jsonb_build_object('trade_name', v_trade_name, 'created_at', v_now))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.update_shop_profile · command · idempotent
-- ---------------------------------------------------------------------------
create function api.update_shop_profile(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_version int;
  v_old app.shops;
  v_new app.shops;
  v_logo uuid;
begin
  ctx := private.begin_command('update_shop_profile', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_perm('shop.settings');

  perform private.check_fields(p, array[
    'version', 'trade_name', 'legal_name', 'vat_registered', 'vat_number', 'cr_number', 'address',
    'phone', 'email', 'logo_attachment_id']);
  v_version := private.get_int(p, 'version', true, 1, 2147483647);

  select * into v_old from app.shops s where s.id = ctx.shop_id for update;
  v_new := v_old;
  if p ? 'trade_name' then v_new.trade_name := private.get_text(p, 'trade_name', true); end if;
  if p ? 'legal_name' then v_new.legal_name := private.get_text(p, 'legal_name', false); end if;
  if p ? 'vat_registered' then v_new.vat_registered := private.get_bool(p, 'vat_registered', true); end if;
  if p ? 'vat_number' then
    v_new.vat_number := private.validate_vat_number(private.get_text(p, 'vat_number', false, 50));
  end if;
  if p ? 'cr_number' then
    v_new.cr_number := private.validate_cr_number(private.get_text(p, 'cr_number', false, 50));
  end if;
  if p ? 'address' then v_new.address := private.read_address(p -> 'address', 'address'); end if;
  if p ? 'phone' then v_new.phone := private.normalize_phone(private.get_text(p, 'phone', false, 50)); end if;
  if p ? 'email' then v_new.email := private.validate_email(private.get_text(p, 'email', false, 254)); end if;
  if p ? 'logo_attachment_id' then
    v_logo := private.get_uuid(p, 'logo_attachment_id', false);
    if v_logo is not null and not exists (
      select 1 from app.attachments a where a.id = v_logo and a.shop_id = ctx.shop_id and a.kind = 'logo'
    ) then
      perform private.raise('not_found', jsonb_build_object('entity', 'attachment', 'id', v_logo));
    end if;
    v_new.logo_attachment_id := v_logo;
  end if;
  if v_new.vat_registered and v_new.vat_number is null then
    perform private.invalid('vat_number', 'required');
  end if;

  if v_old.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'shop', 'version', v_old.version));
  end if;

  update app.shops s
     set trade_name = v_new.trade_name,
         legal_name = v_new.legal_name,
         vat_registered = v_new.vat_registered,
         vat_number = v_new.vat_number,
         cr_number = v_new.cr_number,
         address = v_new.address,
         phone = v_new.phone,
         email = v_new.email,
         logo_attachment_id = v_new.logo_attachment_id,
         version = s.version + 1,
         updated_at = private.clock_now()
   where s.id = ctx.shop_id;

  -- A new VAT number needs a new Fatoora onboarding (phase 6). Issued
  -- documents keep their own seller snapshot.
  if v_new.vat_number is distinct from v_old.vat_number then
    update app.issuing_units u
       set egs_status = 'not_onboarded'
     where u.shop_id = ctx.shop_id and u.egs_status <> 'simulated';
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('shop', private.shop_profile(ctx.shop_id), 'version', v_old.version + 1),
    jsonb_build_object(
      'entity_type', 'shop', 'entity_id', ctx.shop_id, 'summary', 'update_shop_profile',
      'before', to_jsonb(v_old) - array['created_at', 'updated_at', 'created_by'],
      'after', to_jsonb(v_new) - array['created_at', 'updated_at', 'created_by', 'version'])
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.update_settings · command · idempotent
-- ---------------------------------------------------------------------------
create function api.update_settings(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_section text;
  v_version int;
  v_row app.shop_settings;
  v_config jsonb;
begin
  ctx := private.begin_command('update_settings', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  v_section := private.get_enum(p, 'section', true,
    array['sales', 'shifts', 'returns', 'warranty', 'receipt', 'repairs', 'loyalty_display']);
  if v_section = 'repairs' then
    perform private.require_feature('repairs');
  elsif v_section = 'loyalty_display' then
    perform private.require_feature('loyalty');
  end if;
  perform private.require_perm('shop.settings');

  perform private.check_fields(p, array['section', 'values', 'version']);
  if not (p ? 'values') then
    perform private.invalid('values', 'required');
  end if;
  v_version := private.get_int(p, 'version', true, 1, 2147483647);

  select * into v_row from app.shop_settings s
   where s.shop_id = ctx.shop_id and s.section = v_section
     for update;
  v_config := private.merge_settings(v_section, v_row.config, p -> 'values');
  if v_row.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'settings', 'version', v_row.version));
  end if;

  update app.shop_settings s
     set config = v_config, version = s.version + 1, updated_at = private.clock_now()
   where s.shop_id = ctx.shop_id and s.section = v_section;

  return private.finish_command(
    ctx,
    jsonb_build_object('section', v_section, 'values', v_config, 'version', v_row.version + 1),
    jsonb_build_object(
      'entity_type', 'shop_settings', 'entity_id', ctx.shop_id, 'summary', 'update_settings:' || v_section,
      'before', v_row.config, 'after', v_config)
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.create_role · command · idempotent
-- copy_from_role_id: the new role starts with that role's permissions, and
-- `permissions` then adds or overrides keys.
-- ---------------------------------------------------------------------------
create function api.create_role(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_name text;
  v_copy uuid;
  v_source app.roles;
  v_perms jsonb;
  v_final jsonb;
  v_role uuid;
begin
  ctx := private.begin_command('create_role', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('team');
  perform private.require_perm('roles.manage');

  perform private.check_fields(p, array['name', 'copy_from_role_id', 'permissions']);
  v_name := private.get_text(p, 'name', true);
  v_copy := private.get_uuid(p, 'copy_from_role_id', false);
  if not (p ? 'permissions') then
    perform private.invalid('permissions', 'required');
  end if;
  v_perms := private.read_role_permissions(p -> 'permissions', 'permissions');

  v_final := v_perms;
  if v_copy is not null then
    select * into v_source from app.roles r where r.id = v_copy and r.shop_id = ctx.shop_id;
    if not found then
      perform private.raise('not_found', jsonb_build_object('entity', 'role', 'id', v_copy));
    end if;
    if v_source.key = 'owner' then
      perform private.invalid('copy_from_role_id', 'owner_role');
    end if;
    select coalesce(jsonb_agg(x.item order by x.key), '[]'::jsonb) into v_final
      from (
        select rp.perm_key as key,
               jsonb_build_object('key', rp.perm_key, 'mode', rp.mode, 'limit', rp.limit_value) as item
          from app.role_permissions rp
         where rp.role_id = v_source.id
           and not exists (select 1 from jsonb_array_elements(v_perms) o where o ->> 'key' = rp.perm_key)
        union all
        select o ->> 'key', o from jsonb_array_elements(v_perms) o
      ) x;
  end if;

  if private.role_name_taken(ctx.shop_id, v_name) then
    perform private.raise('role_name_taken', jsonb_build_object('name', v_name));
  end if;
  begin
    insert into app.roles (shop_id, key, name) values (ctx.shop_id, null, v_name) returning id into v_role;
  exception when unique_violation then
    perform private.raise('role_name_taken', jsonb_build_object('name', v_name));
  end;
  insert into app.role_permissions (role_id, shop_id, perm_key, mode, limit_value)
  select v_role, ctx.shop_id, o ->> 'key', o ->> 'mode', (o ->> 'limit')::bigint
    from jsonb_array_elements(v_final) o;

  return private.finish_command(
    ctx,
    jsonb_build_object('role_id', v_role),
    jsonb_build_object(
      'entity_type', 'role', 'entity_id', v_role, 'summary', 'create_role',
      'after', jsonb_build_object('name', v_name, 'copy_from_role_id', v_copy, 'permissions', v_final))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.update_role · command · idempotent. `permissions` replaces the list.
-- ---------------------------------------------------------------------------
create function api.update_role(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_role_id uuid;
  v_version int;
  v_name text;
  v_perms jsonb;
  v_role app.roles;
  v_before jsonb;
  v_affected int;
begin
  ctx := private.begin_command('update_role', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('team');
  perform private.require_perm('roles.manage');

  perform private.check_fields(p, array['role_id', 'version', 'name', 'permissions']);
  v_role_id := private.get_uuid(p, 'role_id', true);
  v_version := private.get_int(p, 'version', true, 1, 2147483647);
  if p ? 'name' then v_name := private.get_text(p, 'name', true); end if;
  if p ? 'permissions' then v_perms := private.read_role_permissions(p -> 'permissions', 'permissions'); end if;

  select * into v_role from app.roles r where r.id = v_role_id and r.shop_id = ctx.shop_id for update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'role', 'id', v_role_id));
  end if;
  if v_role.is_system then
    perform private.raise('system_role_readonly', jsonb_build_object('role_id', v_role_id));
  end if;
  if v_role.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'role', 'version', v_role.version));
  end if;
  if v_name is not null and private.role_name_taken(ctx.shop_id, v_name, v_role_id) then
    perform private.raise('role_name_taken', jsonb_build_object('name', v_name));
  end if;

  v_before := private.role_json(v_role_id) - 'member_count';
  begin
    update app.roles r
       set name = coalesce(v_name, r.name), version = r.version + 1, updated_at = private.clock_now()
     where r.id = v_role_id;
  exception when unique_violation then
    perform private.raise('role_name_taken', jsonb_build_object('name', v_name));
  end;
  if v_perms is not null then
    delete from app.role_permissions rp where rp.role_id = v_role_id;
    insert into app.role_permissions (role_id, shop_id, perm_key, mode, limit_value)
    select v_role_id, ctx.shop_id, o ->> 'key', o ->> 'mode', (o ->> 'limit')::bigint
      from jsonb_array_elements(v_perms) o;
  end if;
  -- Sessions re-read get_session when perm_version moves (contracts 2.3).
  update app.memberships m
     set perm_version = m.perm_version + 1, updated_at = private.clock_now()
   where m.role_id = v_role_id;
  get diagnostics v_affected = row_count;

  return private.finish_command(
    ctx,
    jsonb_build_object('role_id', v_role_id, 'version', v_role.version + 1, 'affected_members', v_affected),
    jsonb_build_object(
      'entity_type', 'role', 'entity_id', v_role_id, 'summary', 'update_role',
      'before', v_before, 'after', private.role_json(v_role_id) - 'member_count')
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.delete_role · command · idempotent
-- ---------------------------------------------------------------------------
create function api.delete_role(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_role_id uuid;
  v_role app.roles;
  v_before jsonb;
  v_count int;
begin
  ctx := private.begin_command('delete_role', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  perform private.require_feature('team');
  perform private.require_perm('roles.manage');

  perform private.check_fields(p, array['role_id']);
  v_role_id := private.get_uuid(p, 'role_id', true);

  select * into v_role from app.roles r where r.id = v_role_id and r.shop_id = ctx.shop_id for update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'role', 'id', v_role_id));
  end if;
  if v_role.is_system then
    perform private.raise('system_role_readonly', jsonb_build_object('role_id', v_role_id));
  end if;
  select count(*) into v_count from app.memberships m where m.role_id = v_role_id;
  if v_count > 0 then
    perform private.raise('role_in_use', jsonb_build_object('count', v_count));
  end if;

  v_before := private.role_json(v_role_id) - 'member_count';
  delete from app.role_permissions rp where rp.role_id = v_role_id;
  delete from app.roles r where r.id = v_role_id;

  return private.finish_command(
    ctx,
    jsonb_build_object('deleted', true),
    jsonb_build_object('entity_type', 'role', 'entity_id', v_role_id, 'summary', 'delete_role', 'before', v_before)
  );
end
$$;

-- The entity an attachment names is the shop's. M0 has the shop; each
-- module replaces this with its own entities added.
create function private.attachment_entity_exists(p_shop uuid, p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select p_type = 'shop' and p_id = p_shop $$;

-- The branch of the entity an attachment names, for a branch's document
-- (contracts 2.3); null for the shop's own entities. M0 has none; each
-- module with branch documents replaces this.
create function private.attachment_entity_branch(p_shop uuid, p_type text, p_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select null::uuid $$;

-- ---------------------------------------------------------------------------
-- api.create_attachment · command · idempotent
-- Permission and feature are those of the entity the file belongs to. There
-- is no ID document kind; any attempt to label a file as one is refused. A
-- branch's document takes files from its branch's members only, and the
-- file carries that branch (contracts 2.3).
-- ---------------------------------------------------------------------------
create function api.create_attachment(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_entity_type text;
  v_kind text;
  v_entity_id uuid;
  v_path text;
  v_sha text;
  v_mime text;
  v_bytes bigint;
  v_branch uuid;
  v_member app.memberships;
  v_id uuid;
begin
  ctx := private.begin_command('create_attachment', p);
  if ctx.replay is not null then return ctx.replay; end if;
  perform private.require_writable();
  v_entity_type := private.get_enum(p, 'entity_type', true,
    array['product', 'unit', 'repair_ticket', 'trade_in', 'stock_adjustment', 'cash_movement', 'expense', 'shop']);
  if lower(coalesce(p ->> 'kind', '')) in (
    'id_document', 'id', 'id_card', 'id_image', 'identity', 'national_id', 'iqama', 'passport'
  ) then
    perform private.raise('id_image_forbidden');
  end if;
  v_kind := private.get_enum(p, 'kind', true, array['photo', 'evidence', 'signature', 'document', 'logo']);
  -- In read-only mode only what the allowed commands need (contracts 1.9,
  -- D17): the customer's signature when a repair is handed over or closed.
  if private.shop_mode(ctx.shop_id) = 'read_only' and not (v_kind = 'signature' and v_entity_type = 'repair_ticket') then
    perform private.raise('subscription_read_only', jsonb_build_object('command', 'create_attachment'));
  end if;
  case v_entity_type
    when 'shop' then
      perform private.require_perm('shop.settings');
    when 'product', 'unit' then
      perform private.require_feature('inventory');
      perform private.require_perm('catalog.manage');
    when 'stock_adjustment' then
      perform private.require_feature('inventory');
      perform private.require_perm('inventory.adjust');
    when 'cash_movement' then
      -- The receipt of a paid-out (M2). shift.cash_move has a limit, checked
      -- by record_cash_movement on the amount; here any grant of it will do.
      perform private.require_feature('pos');
      perform private.require_any_perm(array['shift.cash_move']);
    when 'repair_ticket' then
      -- The handover signature serves deliver_repair and
      -- close_repair_unrepaired, which work after the add-on ends («تصفية»).
      if v_kind = 'signature' then
        perform private.require_feature_ever('repairs');
      else
        perform private.require_feature('repairs');
      end if;
      perform private.require_perm('repairs.intake');
    when 'trade_in' then
      perform private.require_feature('trade_in');
      perform private.require_perm('trade_in.create');
    when 'expense' then
      perform private.require_feature('accounting');
      perform private.require_perm('expenses.manage');
  end case;

  perform private.check_fields(p, array['kind', 'entity_type', 'entity_id', 'storage_path', 'sha256', 'mime', 'bytes']);
  v_entity_id := private.get_uuid(p, 'entity_id', false);
  -- A path in the shop's own folder: <shop_id>/ then segments of letters,
  -- digits, '.', '_' and '-' that start with a letter or digit. No scheme,
  -- no '..', no backslash, no percent-encoding, no other shop's folder: the
  -- path is returned to members (logo_url) and handed to the storage API.
  v_path := private.get_text(p, 'storage_path', true, 300);
  if left(v_path, 37) is distinct from ctx.shop_id::text || '/'
     or v_path !~ '^[0-9a-f-]{36}(/[A-Za-z0-9][A-Za-z0-9._-]{0,127})+$'
     or strpos(v_path, '..') > 0 then
    perform private.invalid('storage_path', 'format');
  end if;
  v_sha := lower(private.get_text(p, 'sha256', true, 64));
  if v_sha !~ '^[0-9a-f]{64}$' then
    perform private.invalid('sha256', 'format');
  end if;
  v_mime := lower(private.get_text(p, 'mime', true, 100));
  if v_mime !~ '^[a-z]+/[a-z0-9.+-]+$' then
    perform private.invalid('mime', 'format');
  end if;
  v_bytes := private.get_int(p, 'bytes', true, 1, 10485760);

  -- The entity must be the shop's. Each module answers for its own entities
  -- (private.attachment_entity_exists); until it exists, none is the shop's.
  if v_entity_id is not null and not private.attachment_entity_exists(ctx.shop_id, v_entity_type, v_entity_id) then
    perform private.raise('not_found', jsonb_build_object('entity', v_entity_type, 'id', v_entity_id));
  end if;
  -- A branch's document: the caller works in its branch (branch_not_allowed).
  if v_entity_id is not null then
    v_branch := private.attachment_entity_branch(ctx.shop_id, v_entity_type, v_entity_id);
  end if;
  if v_branch is not null then
    select * into v_member from app.memberships m where m.id = ctx.member_id and m.shop_id = ctx.shop_id;
    perform private.check_branch(ctx.shop_id, v_branch, v_member, true);
  end if;

  insert into app.attachments (shop_id, branch_id, kind, entity_type, entity_id, storage_path, sha256, mime, bytes, created_by)
  values (ctx.shop_id, v_branch, v_kind, v_entity_type, v_entity_id, v_path, v_sha, v_mime, v_bytes, ctx.member_id)
  returning id into v_id;

  return private.finish_command(
    ctx,
    jsonb_build_object('attachment_id', v_id),
    jsonb_build_object(
      'entity_type', 'attachment', 'entity_id', v_id, 'summary', 'create_attachment',
      'after', jsonb_build_object('kind', v_kind, 'entity_type', v_entity_type, 'entity_id', v_entity_id,
                                  'mime', v_mime, 'bytes', v_bytes))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_session · query
-- ---------------------------------------------------------------------------
create function api.get_session(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_claims jsonb := private.jwt_claims();
  v_uid uuid;
  v_shop uuid;
  v_member_id uuid;
  v_role_id uuid;
  v_is_owner boolean;
  v_perm_version int;
  v_display_name text;
  v_memberships jsonb;
  v_active jsonb;
  v_trial_ends_at timestamptz;
  v_grace_ends_at timestamptz;
  v_name text;
begin
  perform private.check_fields(p, '{}'::text[]);
  if p ? 'shop_id' then
    ctx := private.begin_query('get_session', p, 'shop');
  else
    ctx := private.begin_query('get_session', p, 'user');
  end if;
  v_uid := ctx.user_id;

  select coalesce(jsonb_agg(jsonb_build_object(
      'shop_id', m.shop_id,
      'shop_name', s.trade_name,
      'role', coalesce(r.key, r.name),
      'branch_ids', case when m.all_branches then to_jsonb('all'::text) else coalesce((
        select jsonb_agg(mb.branch_id order by b.ordinal)
          from app.membership_branches mb join app.branches b on b.id = mb.branch_id
         where mb.membership_id = m.id), '[]'::jsonb) end
    ) order by s.trade_name collate "und-x-icu", m.shop_id), '[]'::jsonb)
    into v_memberships
    from app.memberships m
    join app.shops s on s.id = m.shop_id
    join app.roles r on r.id = m.role_id
   where m.user_id = v_uid and m.active;

  -- The active shop: the one asked for; else the only one.
  v_shop := ctx.shop_id;
  if v_shop is null and jsonb_array_length(v_memberships) = 1 then
    v_shop := (v_memberships -> 0 ->> 'shop_id')::uuid;
  end if;

  if v_shop is not null then
    -- Named columns: the PIN columns are not readable by this role.
    select m.id, m.role_id, m.is_owner, m.perm_version, m.display_name
      into v_member_id, v_role_id, v_is_owner, v_perm_version, v_display_name
      from app.memberships m
     where m.shop_id = v_shop and m.user_id = v_uid and m.active;
  end if;
  if v_member_id is not null then
    select x.trial_ends_at, x.grace_ends_at into v_trial_ends_at, v_grace_ends_at
      from app.shop_subscription x where x.shop_id = v_shop;
    v_active := jsonb_build_object(
      'shop_id', v_shop,
      'member_id', v_member_id,
      'role_id', v_role_id,
      'perm_version', v_perm_version,
      'permissions', case when v_is_owner then (
          select coalesce(jsonb_agg(jsonb_build_object('key', x.key, 'mode', 'allow', 'limit', null) order by x.sort), '[]'::jsonb)
            from app.permissions x
        ) else (
          select coalesce(jsonb_agg(jsonb_build_object('key', rp.perm_key, 'mode', rp.mode, 'limit', rp.limit_value)
                                    order by x.sort), '[]'::jsonb)
            from app.role_permissions rp join app.permissions x on x.key = rp.perm_key
           where rp.role_id = v_role_id
        ) end,
      'features', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'key', f.key,
            'entitled', private.entitled(v_shop, f.key),
            'addon_key', case when a.type = 'base' then null else a.key end,
            'state', case
              when a.type in ('base', 'consumption') then 'base'
              when sa.addon_key is null then 'none'
              else private.effective_status(sa.status, sa.trial_ends_at, sa.current_period_end,
                                            sa.grace_ends_at, sa.cancel_at_period_end, private.clock_now())
            end
          ) order by f.sort), '[]'::jsonb)
          from app.features f
          join app.addon_features af on af.feature_key = f.key
          join app.addons a on a.key = af.addon_key
          left join app.shop_addons sa on sa.shop_id = v_shop and sa.addon_key = a.key
      ),
      'shop_mode', private.shop_mode(v_shop),
      'trial_ends_at', v_trial_ends_at,
      'grace_ends_at', v_grace_ends_at,
      'branches', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', b ->> 'id', 'name', b ->> 'name', 'code', b ->> 'code', 'operable', (b ->> 'operable')::boolean
          ) order by (b ->> 'ordinal')::int), '[]'::jsonb)
          from jsonb_array_elements(private.branch_summaries(v_shop, v_member_id)) b
      )
    );
  end if;

  -- The name from the sign-in, else the one the shop knows the member by.
  v_name := coalesce(
    nullif(btrim(v_claims #>> '{user_metadata,name}'), ''),
    nullif(btrim(v_claims #>> '{user_metadata,full_name}'), ''),
    v_display_name,
    (select m.display_name from app.memberships m where m.user_id = v_uid and m.active order by m.created_at limit 1),
    ''
  );

  return private.ok(jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_uid,
      'name', v_name,
      'phone', nullif(v_claims ->> 'phone', '')
    ),
    'memberships', v_memberships,
    'active', v_active
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_shop · query
-- ---------------------------------------------------------------------------
create function api.get_shop(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  perform private.check_fields(p, '{}'::text[]);
  ctx := private.begin_query('get_shop', p);
  return private.ok(jsonb_build_object(
    'profile', private.shop_profile(ctx.shop_id),
    'settings', (
      select coalesce(jsonb_object_agg(s.section, jsonb_build_object('values', s.config, 'version', s.version)), '{}'::jsonb)
        from app.shop_settings s
       where s.shop_id = ctx.shop_id
    ),
    'branches', private.branch_summaries(ctx.shop_id),
    'issuing_units', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', u.id, 'code', u.code, 'branch_id', u.branch_id, 'egs_status', u.egs_status
        ) order by u.branch_id is null, u.code), '[]'::jsonb)
        from app.issuing_units u
       where u.shop_id = ctx.shop_id
    )
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_roles · query. The owner role is not listed: it is never assigned
-- and has every permission.
-- ---------------------------------------------------------------------------
create function api.list_roles(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  perform private.check_fields(p, '{}'::text[]);
  ctx := private.begin_query('list_roles', p);
  perform private.require_feature_ever('team');
  perform private.require_any_perm(array['roles.manage', 'team.manage']);
  return private.ok(jsonb_build_object('roles', (
    select coalesce(jsonb_agg(private.role_json(r.id) order by
               case r.key when 'manager' then 1 when 'cashier' then 2 when 'technician' then 3
                          when 'accountant' then 4 else 5 end,
               r.name collate "und-x-icu", r.id), '[]'::jsonb)
      from app.roles r
     where r.shop_id = ctx.shop_id and r.key is distinct from 'owner'
  )));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_permission_catalog · query
-- ---------------------------------------------------------------------------
create function api.get_permission_catalog(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
begin
  perform private.check_fields(p, '{}'::text[]);
  ctx := private.begin_query('get_permission_catalog', p);
  perform private.require_feature_ever('team');
  perform private.require_any_perm(array['roles.manage']);
  return private.ok(jsonb_build_object('permissions', (
    select coalesce(jsonb_agg(jsonb_build_object(
        'key', x.key,
        'module', x.module,
        'name_ar', x.name_ar,
        'name_en', x.name_en,
        'feature', x.feature_key,
        'owner_only', x.owner_only,
        'supports_limit', x.limit_unit is not null,
        'supports_approval', x.approvable,
        'limit_unit', x.limit_unit
      ) order by x.sort), '[]'::jsonb)
      from app.permissions x
  )));
end
$$;

-- ---------------------------------------------------------------------------
-- api.list_addons · query. Prices only for billing.manage.
-- ---------------------------------------------------------------------------
create function api.list_addons(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_billing boolean;
  v_now timestamptz := private.clock_now();
begin
  perform private.check_fields(p, '{}'::text[]);
  ctx := private.begin_query('list_addons', p);
  v_billing := private.has_perm_in(ctx.shop_id, 'billing.manage');
  return private.ok(jsonb_build_object('addons', (
    select coalesce(jsonb_agg(jsonb_build_object(
        'key', a.key,
        'type', a.type,
        'features', (select coalesce(jsonb_agg(af.feature_key order by f.sort), '[]'::jsonb)
                       from app.addon_features af join app.features f on f.key = af.feature_key
                      where af.addon_key = a.key),
        'price_monthly', case when v_billing then a.price_monthly end,
        -- With VAT, totaled as a subscription invoice is: the UI shows both
        -- prices and computes no money (D13).
        'price_monthly_with_vat', case when v_billing and a.price_monthly is not null then
            (private.price_lines(jsonb_build_array(jsonb_build_object('unit_price', a.price_monthly, 'qty', 1)),
                                 jsonb_build_object('prices_include_vat', false))
               #>> '{totals,total_with_vat}')::bigint end,
        'effective_status', case when sa.addon_key is not null then private.effective_status(
            sa.status, sa.trial_ends_at, sa.current_period_end, sa.grace_ends_at, sa.cancel_at_period_end, v_now) end,
        'quantity', coalesce(sa.quantity, 0),
        'trial_ends_at', sa.trial_ends_at,
        'current_period_end', sa.current_period_end,
        'cancel_at_period_end', coalesce(sa.cancel_at_period_end, false),
        'trial_used', coalesce(sa.trial_used, false),
        'usage_hint', case a.key
          when 'extra_branch' then jsonb_build_object('metric', 'active_branches', 'value', (
            select count(*) from app.branches b where b.shop_id = ctx.shop_id and b.active))
          when 'message_credits' then jsonb_build_object('metric', 'credit_balance', 'value', (
            select coalesce(sum(l.delta), 0) from app.message_credit_ledger l where l.shop_id = ctx.shop_id))
          end
      ) order by a.sort), '[]'::jsonb)
      from app.addons a
      left join app.shop_addons sa on sa.shop_id = ctx.shop_id and sa.addon_key = a.key
     where a.type <> 'base'
  )));
end
$$;

-- ---------------------------------------------------------------------------
-- api.get_monthly_bill · query. The plan and every add-on that is on and not
-- set to end, at the locked price while the lock lasts.
-- ---------------------------------------------------------------------------
create function api.get_monthly_bill(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_sub record;
  v_status text;
  v_lines jsonb;
  v_priced jsonb;
begin
  perform private.check_fields(p, '{}'::text[]);
  ctx := private.begin_query('get_monthly_bill', p);
  perform private.require_any_perm(array['billing.manage']);

  -- Named columns: the card reference is not readable by this role.
  select s.status, s.cycle, s.trial_ends_at, s.current_period_end, s.grace_ends_at,
         s.cancel_at_period_end, s.unit_price, s.price_locked_until
    into v_sub
    from app.shop_subscription s
   where s.shop_id = ctx.shop_id;
  v_status := private.effective_status(v_sub.status, v_sub.trial_ends_at, v_sub.current_period_end,
                                       v_sub.grace_ends_at, v_sub.cancel_at_period_end, v_now);
  select jsonb_agg(l.line order by l.sort) into v_lines
    from (
      select a.sort, jsonb_build_object(
               'key', a.key,
               'quantity', 1,
               'unit_price', case when v_sub.price_locked_until > v_now and v_sub.unit_price is not null
                                  then v_sub.unit_price
                                  when v_sub.cycle = 'annual' then a.price_annual else a.price_monthly end
             ) as line
        from app.addons a
       where a.key = 'base'
      union all
      select a.sort, jsonb_build_object(
               'key', a.key,
               'quantity', coalesce(sa.pending_quantity, sa.quantity),
               'unit_price', case when sa.price_locked_until > v_now and sa.unit_price is not null
                                  then sa.unit_price
                                  when v_sub.cycle = 'annual' then a.price_annual else a.price_monthly end
             )
        from app.shop_addons sa
        join app.addons a on a.key = sa.addon_key
       where sa.shop_id = ctx.shop_id
         and a.type in ('toggle', 'quantity')
         and not sa.cancel_at_period_end
         and coalesce(sa.pending_quantity, sa.quantity) > 0
         and private.effective_status(sa.status, sa.trial_ends_at, sa.current_period_end,
                                      sa.grace_ends_at, sa.cancel_at_period_end, v_now)
             in ('trialing', 'active', 'past_due')
    ) l;
  v_priced := private.price_lines(
    (select jsonb_agg(jsonb_build_object('unit_price', (x.line ->> 'unit_price')::bigint,
                                         'qty', (x.line ->> 'quantity')::int)
                      order by x.ord)
       from jsonb_array_elements(v_lines) with ordinality as x(line, ord)),
    jsonb_build_object('prices_include_vat', false)
  );

  return private.ok(jsonb_build_object(
    'cycle', v_sub.cycle,
    'lines', (
      select jsonb_agg(jsonb_build_object(
          'key', x.line ->> 'key',
          'quantity', (x.line ->> 'quantity')::int,
          'amount', (v_priced -> 'lines' -> (x.ord::int - 1) ->> 'net')::bigint
        ) order by x.ord)
        from jsonb_array_elements(v_lines) with ordinality as x(line, ord)
    ),
    'subtotal', (v_priced #>> '{totals,net_total}')::bigint,
    'vat', (v_priced #>> '{totals,vat_total}')::bigint,
    'total', (v_priced #>> '{totals,total_with_vat}')::bigint,
    'next_charge_at', case
      when v_status = 'trialing' then v_sub.trial_ends_at
      when v_status in ('active', 'past_due') and not v_sub.cancel_at_period_end then v_sub.current_period_end
    end,
    'message_credits', (select coalesce(sum(l.delta), 0) from app.message_credit_ledger l where l.shop_id = ctx.shop_id),
    'prices_locked_until', v_sub.price_locked_until
  ));
end
$$;

-- ---------------------------------------------------------------------------
-- api.search_global · query. M0 has nothing searchable yet: devices,
-- documents, customers, products, repairs and orders arrive with their
-- modules, each adding its branch here with its own permission check.
-- ---------------------------------------------------------------------------
create function api.search_global(p jsonb) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_q text;
  v_types jsonb;
  v_i int;
begin
  perform private.check_fields(p, array['q', 'types']);
  ctx := private.begin_query('search_global', p);
  v_q := private.get_text(p, 'q', true, 200);
  if char_length(v_q) < 2 then
    perform private.invalid('q', 'min_length', to_jsonb(2));
  end if;
  v_types := p -> 'types';
  if v_types is not null and jsonb_typeof(v_types) <> 'null' then
    if jsonb_typeof(v_types) <> 'array' then
      perform private.invalid('types', 'type', to_jsonb('array'::text));
    end if;
    for v_i in 0 .. jsonb_array_length(v_types) - 1 loop
      perform private.get_enum(jsonb_build_object('t', v_types -> v_i), 't', true,
        array['unit', 'document', 'customer', 'product', 'repair', 'order'], 'types[' || v_i || '].');
    end loop;
  end if;
  return private.ok(jsonb_build_object('results', '[]'::jsonb));
end
$$;

-- ---------------------------------------------------------------------------
-- Grants: members call every M0 endpoint by name.
-- ---------------------------------------------------------------------------
grant execute on function
  api.create_shop(jsonb),
  api.update_shop_profile(jsonb),
  api.update_settings(jsonb),
  api.create_role(jsonb),
  api.update_role(jsonb),
  api.delete_role(jsonb),
  api.create_attachment(jsonb),
  api.get_session(jsonb),
  api.get_shop(jsonb),
  api.list_roles(jsonb),
  api.get_permission_catalog(jsonb),
  api.list_addons(jsonb),
  api.get_monthly_bill(jsonb),
  api.search_global(jsonb)
to authenticated;

grant execute on function
  private.shop_profile(uuid),
  private.branch_summaries(uuid, uuid),
  private.role_json(uuid)
to authenticated;
