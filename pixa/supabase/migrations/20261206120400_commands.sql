-- The command and query frames (docs/contracts.md 1.4, 1.5, 1.6), subscription
-- and permission checks, approvals with PIN lockout, and gapless numbering
-- (1.10, 1.11).
--
-- Check order in every command (1.4): sign-in and membership (and that the
-- branch is the shop's), the key (replay or claim), the branch (the member's,
-- active, within the quota), subscription mode, feature, permission and
-- approval, input, locks, writes, the stored response. A command that takes
-- an approval locks the approver first, at its top level (1.6).

create function private.ctx_command() returns text
language sql stable set search_path = ''
as $$ select nullif(current_setting('pixa.command', true), '') $$;

-- ---------------------------------------------------------------------------
-- Branch access (contracts 1.2, 1.9): the branch is the shop's, the member
-- may use it, it is active, and (for commands) within the branch quota.
-- Commands check that the branch is the shop's before the idempotency key,
-- and the rest after it: a retry of a command that ran replays its answer
-- even if the branch, the member's branches or the quota changed since
-- (contracts 1.4).
-- ---------------------------------------------------------------------------
create function private.check_branch_of_shop(p_shop uuid, p_branch uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from app.branches b where b.id = p_branch and b.shop_id = p_shop) then
    perform private.raise('branch_not_allowed', jsonb_build_object('branch_id', p_branch));
  end if;
end
$$;

create function private.check_branch(p_shop uuid, p_branch uuid, p_member app.memberships, p_command boolean)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_branch app.branches;
begin
  select * into v_branch from app.branches b where b.id = p_branch and b.shop_id = p_shop;
  if not found then
    perform private.raise('branch_not_allowed', jsonb_build_object('branch_id', p_branch));
  end if;
  if not p_member.all_branches and not exists (
    select 1 from app.membership_branches mb where mb.membership_id = p_member.id and mb.branch_id = p_branch
  ) then
    perform private.raise('branch_not_allowed', jsonb_build_object('branch_id', p_branch));
  end if;
  if not v_branch.active then
    perform private.raise('branch_inactive', jsonb_build_object('branch_id', p_branch));
  end if;
  if p_command and v_branch.ordinal > private.quota(p_shop, 'branches') then
    perform private.raise('quota_exceeded', jsonb_build_object(
      'quota', 'branches', 'limit', private.quota(p_shop, 'branches'), 'branch_id', p_branch));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- begin_command (contracts 1.5). p_scope:
--   'shop'  member endpoints: shop_id required and checked against memberships
--   'user'  signed-in user, no shop yet (create_shop, accept_invite)
-- ---------------------------------------------------------------------------
create function private.begin_command(p_command text, p jsonb, p_scope text default 'shop')
returns private.command_ctx
language plpgsql security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_member app.memberships;
  v_existing private.idempotency;
  v_rows int;
begin
  ctx.command := p_command;
  perform private.require_object(p, 'p');
  if p_scope not in ('shop', 'user') then
    raise exception using errcode = '22023', message = 'unknown command scope ' || p_scope;
  end if;

  -- 1. Who is calling, and their membership. A branch must be the shop's;
  -- whether the member may use it now is checked after the key (below).
  ctx.user_id := private.uid();
  if ctx.user_id is null then
    perform private.raise('not_authenticated');
  end if;
  ctx.actor_user_id := ctx.user_id;
  if p_scope = 'user' then
    if p ? 'shop_id' then perform private.invalid('shop_id', 'unexpected'); end if;
    if p ? 'branch_id' then perform private.invalid('branch_id', 'unexpected'); end if;
    ctx.scope_id := '00000000-0000-0000-0000-000000000000';
  else
    ctx.shop_id := private.get_uuid(p, 'shop_id', true);
    select * into v_member from app.memberships m where m.shop_id = ctx.shop_id and m.user_id = ctx.user_id;
    if not found then
      perform private.raise('shop_not_member');
    end if;
    if not v_member.active then
      perform private.raise('member_inactive');
    end if;
    ctx.member_id := v_member.id;
    ctx.role_id := v_member.role_id;
    ctx.is_owner := v_member.is_owner;
    ctx.scope_id := ctx.shop_id;
    ctx.branch_id := private.get_uuid(p, 'branch_id', false);
    if ctx.branch_id is not null then
      perform private.check_branch_of_shop(ctx.shop_id, ctx.branch_id);
    end if;
  end if;

  -- 2. The idempotency key: replay a stored response, or claim the key. A
  -- concurrent call with the same key waits here on the unique index until
  -- the first one ends, then replays its response (1.4, rule 5).
  if jsonb_typeof(p -> 'idempotency_key') is distinct from 'string' then
    perform private.raise('idempotency_key_required');
  end if;
  ctx.idempotency_key := private.get_uuid(p, 'idempotency_key', true);
  ctx.request_hash := sha256(convert_to((p - 'idempotency_key')::text, 'UTF8'));
  insert into private.idempotency (shop_id, key, command, actor_user_id, request_hash)
  values (ctx.scope_id, ctx.idempotency_key, p_command, ctx.actor_user_id, ctx.request_hash)
  on conflict (shop_id, key) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select * into v_existing
      from private.idempotency i
     where i.shop_id = ctx.scope_id and i.key = ctx.idempotency_key;
    if v_existing.command = p_command
       and v_existing.actor_user_id = ctx.actor_user_id
       and v_existing.request_hash = ctx.request_hash
       and v_existing.response is not null then
      ctx.replay := jsonb_set(v_existing.response, '{meta,replayed}', 'true'::jsonb, true);
      return ctx;
    end if;
    perform private.raise('idempotency_conflict');
  end if;

  -- The member may use the branch, it is active, and within the quota.
  if ctx.branch_id is not null then
    perform private.check_branch(ctx.shop_id, ctx.branch_id, v_member, true);
  end if;

  -- 3. Transaction-local context for the helpers.
  perform set_config('pixa.command', p_command, true);
  perform set_config('pixa.shop_id', coalesce(ctx.shop_id::text, ''), true);
  perform set_config('pixa.branch_id', coalesce(ctx.branch_id::text, ''), true);
  perform set_config('pixa.member_id', coalesce(ctx.member_id::text, ''), true);
  perform set_config('pixa.approvals', '', true);
  return ctx;
end
$$;

-- finish_command: writes the approvals used, the audit event and the stored
-- response (contracts 1.5). p_audit: { entity_type, entity_id, summary,
-- before, after, reason, shop_id (commands that create the shop), member_id }.
create function private.finish_command(ctx private.command_ctx, p_data jsonb, p_audit jsonb default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_audit jsonb := coalesce(p_audit, '{}'::jsonb);
  v_shop uuid := coalesce((v_audit ->> 'shop_id')::uuid, ctx.shop_id);
  v_member uuid := coalesce((v_audit ->> 'member_id')::uuid, ctx.member_id);
  v_response jsonb := jsonb_build_object(
    'data', p_data,
    'meta', jsonb_build_object('server_time', private.clock_now())
  );
  v_approval jsonb;
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  for v_approval in
    select a.value from jsonb_array_elements(coalesce(nullif(current_setting('pixa.approvals', true), '')::jsonb, '[]'::jsonb)) a
  loop
    insert into app.approvals (
      shop_id, branch_id, command, perm_key, requested_by, approver_member_id, requested_value,
      limit_value, reason, before, after, entity_type, entity_id, idempotency_key
    ) values (
      v_shop, ctx.branch_id, ctx.command, v_approval ->> 'perm', v_member,
      (v_approval ->> 'approver_member_id')::uuid, (v_approval ->> 'requested')::bigint,
      (v_approval ->> 'limit')::bigint, v_audit ->> 'reason', v_audit -> 'before', v_audit -> 'after',
      v_audit ->> 'entity_type', (v_audit ->> 'entity_id')::uuid, ctx.idempotency_key
    )
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  insert into app.audit_events (
    shop_id, branch_id, actor_user_id, actor_member_id, command, entity_type, entity_id,
    idempotency_key, summary, before, after, approval_ids
  ) values (
    v_shop, ctx.branch_id, ctx.user_id, v_member, ctx.command, v_audit ->> 'entity_type',
    (v_audit ->> 'entity_id')::uuid, ctx.idempotency_key, coalesce(v_audit ->> 'summary', ctx.command),
    v_audit -> 'before', v_audit -> 'after', v_ids
  );

  -- An upsert: a command that empties private.idempotency (the demo's reset,
  -- db/pglite/demo.sql) still stores its response.
  insert into private.idempotency (shop_id, key, command, actor_user_id, request_hash, response)
  values (ctx.scope_id, ctx.idempotency_key, ctx.command, ctx.actor_user_id, ctx.request_hash, v_response)
  on conflict (shop_id, key) do update set response = excluded.response;
  return v_response;
end
$$;

-- ---------------------------------------------------------------------------
-- begin_query: sign-in, membership and branch for the read endpoints. The
-- queries themselves run as `authenticated`, under row level security.
-- ---------------------------------------------------------------------------
create function private.begin_query(p_name text, p jsonb, p_scope text default 'shop')
returns private.command_ctx
language plpgsql security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_member app.memberships;
begin
  ctx.command := p_name;
  perform private.require_object(p, 'p');
  ctx.user_id := private.uid();
  if ctx.user_id is null then
    perform private.raise('not_authenticated');
  end if;
  if p_scope = 'shop' then
    ctx.shop_id := private.get_uuid(p, 'shop_id', true);
    select * into v_member from app.memberships m where m.shop_id = ctx.shop_id and m.user_id = ctx.user_id;
    if not found then
      perform private.raise('shop_not_member');
    end if;
    if not v_member.active then
      perform private.raise('member_inactive');
    end if;
    ctx.member_id := v_member.id;
    ctx.role_id := v_member.role_id;
    ctx.is_owner := v_member.is_owner;
    ctx.branch_id := private.get_uuid(p, 'branch_id', false);
    if ctx.branch_id is not null then
      perform private.check_branch(ctx.shop_id, ctx.branch_id, v_member, false);
    end if;
  elsif p_scope <> 'user' then
    raise exception using errcode = '22023', message = 'unknown query scope ' || p_scope;
  end if;
  if p ? 'idempotency_key' then
    perform private.invalid('idempotency_key', 'unexpected');
  end if;
  perform set_config('pixa.command', p_name, true);
  perform set_config('pixa.shop_id', coalesce(ctx.shop_id::text, ''), true);
  perform set_config('pixa.branch_id', coalesce(ctx.branch_id::text, ''), true);
  perform set_config('pixa.member_id', coalesce(ctx.member_id::text, ''), true);
  return ctx;
end
$$;

-- ---------------------------------------------------------------------------
-- Subscription mode, features and permissions (contracts 1.9, 2.3)
-- ---------------------------------------------------------------------------
create function private.require_writable() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_shop uuid := private.ctx_shop();
  v_command text := private.ctx_command();
begin
  if v_shop is null then
    return;
  end if;
  if private.shop_mode(v_shop) = 'read_only' and not (coalesce(v_command, '') = any (private.read_only_allowed())) then
    perform private.raise('subscription_read_only', jsonb_build_object('command', v_command));
  end if;
end
$$;

create function private.require_feature(p_feature text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from app.features f where f.key = p_feature) then
    raise exception using errcode = '22023', message = 'unknown feature ' || p_feature;
  end if;
  if not private.entitled(private.ctx_shop(), p_feature) then
    perform private.raise('feature_not_entitled', jsonb_build_object(
      'feature', p_feature,
      'addon_key', (select f.addon_key from app.addon_features f where f.feature_key = p_feature)
    ));
  end if;
end
$$;

-- Queries: the shop has had the feature (data stays when an add-on ends).
create function private.require_feature_ever(p_feature text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from app.features f where f.key = p_feature) then
    raise exception using errcode = '22023', message = 'unknown feature ' || p_feature;
  end if;
  if not private.ever_entitled(private.ctx_shop(), p_feature) then
    perform private.raise('feature_not_entitled', jsonb_build_object(
      'feature', p_feature,
      'addon_key', (select f.addon_key from app.addon_features f where f.feature_key = p_feature)
    ));
  end if;
end
$$;

-- Queries: the caller holds one of the permissions, in any mode (an
-- 'approval' permission may look; its command asks for the approval).
create function private.require_any_perm(p_perms text[]) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_perm text;
begin
  foreach v_perm in array p_perms loop
    if not exists (select 1 from app.permissions x where x.key = v_perm) then
      raise exception using errcode = '22023', message = 'unknown permission ' || v_perm;
    end if;
    if private.has_perm_in(private.ctx_shop(), v_perm) then
      return;
    end if;
  end loop;
  perform private.raise('permission_denied', jsonb_build_object('perm', p_perms[1]));
end
$$;

-- Commands (contracts 1.6). 'allow' passes, within its limit if it has one.
-- 'approval', or a value above the limit, needs p_approval =
-- { approver_member_id, pin }. No row: permission_denied.
--
-- A permission with a limit needs the amount, always: a command that forgets
-- it fails (internal_error) instead of passing every limit.
create function private.require_perm(p_perm text, p_requested bigint default null, p_approval jsonb default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_perm app.permissions;
  v_member app.memberships;
  v_rp app.role_permissions;
begin
  select * into v_perm from app.permissions x where x.key = p_perm;
  if not found then
    raise exception using errcode = '22023', message = 'unknown permission ' || p_perm;
  end if;
  if v_perm.limit_unit is not null and p_requested is null then
    raise exception using errcode = '22023', message = 'permission ' || p_perm || ' needs the requested amount';
  end if;
  if v_perm.limit_unit is null and p_requested is not null then
    raise exception using errcode = '22023', message = 'permission ' || p_perm || ' takes no amount';
  end if;
  select * into v_member from app.memberships m where m.id = private.ctx_member() and m.shop_id = private.ctx_shop();
  if not found then
    perform private.raise('shop_not_member');
  end if;
  if v_member.is_owner then
    return;
  end if;
  select * into v_rp from app.role_permissions rp where rp.role_id = v_member.role_id and rp.perm_key = p_perm;
  if v_perm.owner_only or not found then
    perform private.raise('permission_denied', jsonb_build_object('perm', p_perm));
  end if;
  if v_rp.mode = 'allow' and (v_rp.limit_value is null or p_requested <= v_rp.limit_value) then
    return;
  end if;
  if p_approval is null or jsonb_typeof(p_approval) = 'null' then
    perform private.raise('approval_required', jsonb_build_object(
      'perm', p_perm, 'limit', v_rp.limit_value, 'requested', p_requested));
  end if;
  perform private.verify_approval(p_perm, p_requested, p_approval, v_rp.limit_value);
end
$$;

-- The approval frame (contracts 1.6, D26). A command that takes an approval
-- calls this at its top level, BEFORE the block whose handler catches PXA01:
--
--   begin
--     perform private.lock_approver(p);
--     begin
--       ctx := private.begin_command(…);  …  return private.finish_command(…);
--     exception when sqlstate 'PXA01' then
--       get stacked diagnostics v_detail = pg_exception_detail;
--       return private.approval_failed(v_detail);
--     end;
--   end
--
-- It locks the approver's membership for the whole transaction. A lock taken
-- inside the block is released when the block rolls back, so parallel wrong
-- PINs would all read the attempt count before any failure is saved, and a
-- right PIN could clear a lock set a moment before. With the row locked
-- here, the attempts on one approver run one after the other.
--
-- Only a member of the caller's shop is locked, and only when the input is
-- well formed; the command's own validation reports the rest. It records the
-- approver it locked, and private.verify_approval refuses any other: a
-- command without this frame fails (internal_error) in its first test.
create function private.lock_approver(p jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_shop text;
  v_approver text;
begin
  if jsonb_typeof(p) is distinct from 'object' or jsonb_typeof(p -> 'approval') is distinct from 'object' then
    return;
  end if;
  v_shop := p ->> 'shop_id';
  v_approver := p -> 'approval' ->> 'approver_member_id';
  if not coalesce(v_shop ~ v_uuid and v_approver ~ v_uuid, false) then
    return;
  end if;
  perform 1
     from app.memberships m
    where m.id = v_approver::uuid
      and m.shop_id = v_shop::uuid
      and exists (
        select 1 from app.memberships me
         where me.shop_id = m.shop_id and me.user_id = private.uid() and me.active)
      for no key update of m;
  perform set_config('pixa.approver_locked', v_approver::uuid::text, true);
end
$$;

-- The approver is another active member of the shop and branch, holds the
-- permission as 'allow' with a limit not below the request, and their PIN
-- matches sha256(salt || pin). A wrong PIN raises SQLSTATE PXA01: the command
-- catches it and calls private.approval_failed, so the attempt is counted
-- even though the command's own work is rolled back.
create function private.verify_approval(p_perm text, p_requested bigint, p_approval jsonb, p_limit bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_approver uuid;
  v_pin text;
  v_a app.memberships;
  v_branch uuid := private.ctx_branch();
begin
  perform private.check_fields(p_approval, array['approver_member_id', 'pin'], 'approval.');
  v_approver := private.get_uuid(p_approval, 'approver_member_id', true, 'approval.');
  v_pin := p_approval ->> 'pin';
  if jsonb_typeof(p_approval -> 'pin') is distinct from 'string' or v_pin !~ '^[0-9]{4,8}$' then
    perform private.invalid('approval.pin', 'format');
  end if;
  -- The command must have locked this approver at its top level (above).
  if current_setting('pixa.approver_locked', true) is distinct from v_approver::text then
    raise exception using errcode = '22023',
      message = 'the command did not call private.lock_approver(p) at its top level (contracts 1.6)';
  end if;
  select * into v_a from app.memberships m where m.id = v_approver and m.shop_id = private.ctx_shop();
  if not found or not v_a.active or v_a.id = private.ctx_member() then
    perform private.raise('approver_not_permitted', jsonb_build_object('perm', p_perm));
  end if;
  if v_branch is not null and not v_a.all_branches and not exists (
    select 1 from app.membership_branches mb where mb.membership_id = v_a.id and mb.branch_id = v_branch
  ) then
    perform private.raise('approver_not_permitted', jsonb_build_object('perm', p_perm));
  end if;
  if not v_a.is_owner and not exists (
    select 1
      from app.role_permissions rp
     where rp.role_id = v_a.role_id and rp.perm_key = p_perm and rp.mode = 'allow'
       and (rp.limit_value is null or p_requested <= rp.limit_value)
  ) then
    perform private.raise('approver_not_permitted', jsonb_build_object('perm', p_perm));
  end if;
  if v_a.pin_locked_until is not null and v_a.pin_locked_until > private.clock_now() then
    perform private.raise('approval_locked', jsonb_build_object(
      'approver_member_id', v_a.id, 'locked_until', v_a.pin_locked_until));
  end if;
  if v_a.pin_hash is null then
    -- Nothing to guess, so nothing to count.
    perform private.raise('approval_invalid', jsonb_build_object('approver_member_id', v_a.id, 'reason', 'no_pin'));
  end if;
  if sha256(v_a.pin_salt || convert_to(v_pin, 'UTF8')) <> v_a.pin_hash then
    raise exception using
      errcode = 'PXA01',
      message = 'approval_invalid',
      detail = jsonb_build_object('approver_member_id', v_a.id)::text;
  end if;
  update app.memberships m
     set pin_failed_attempts = 0, pin_locked_until = null
   where m.id = v_a.id and (m.pin_failed_attempts <> 0 or m.pin_locked_until is not null);
  perform set_config(
    'pixa.approvals',
    (coalesce(nullif(current_setting('pixa.approvals', true), '')::jsonb, '[]'::jsonb)
      || jsonb_build_array(jsonb_build_object(
           'perm', p_perm, 'approver_member_id', v_a.id, 'requested', p_requested, 'limit', p_limit)))::text,
    true
  );
end
$$;

-- Called from a command's `exception when sqlstate 'PXA01'` handler, after its
-- work was rolled back: counts the attempt, locks the PIN for 15 minutes at
-- the 5th wrong one, and returns the error as a committed error body.
create function private.approval_failed(p_detail text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := (p_detail::jsonb ->> 'approver_member_id')::uuid;
  v_attempts int;
  v_locked_until timestamptz;
begin
  update app.memberships m
     set pin_failed_attempts = case when m.pin_failed_attempts + 1 >= 5 then 0 else m.pin_failed_attempts + 1 end,
         pin_locked_until = case when m.pin_failed_attempts + 1 >= 5
                                 then private.clock_now() + interval '15 minutes'
                                 else m.pin_locked_until end
   where m.id = v_member
  returning m.pin_failed_attempts, m.pin_locked_until into v_attempts, v_locked_until;
  if v_locked_until is not null and v_locked_until > private.clock_now() then
    return private.committed_error('approval_locked', jsonb_build_object(
      'approver_member_id', v_member, 'locked_until', v_locked_until));
  end if;
  return private.committed_error('approval_invalid', jsonb_build_object(
    'approver_member_id', v_member, 'attempts_left', 5 - v_attempts));
end
$$;

-- PIN rules (contracts M8 set_my_pin): 4 to 8 digits, not one repeated digit,
-- not a straight run like 1234 or 9876.
create function private.pin_is_weak(p_pin text) returns boolean
language sql immutable set search_path = ''
as $$
  select p_pin ~ '^(\d)\1*$'
      or position(p_pin in '0123456789') > 0
      or position(p_pin in '9876543210') > 0
$$;

create function private.set_pin(p_member uuid, p_pin text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_salt bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
begin
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' or private.pin_is_weak(p_pin) then
    perform private.raise('pin_invalid');
  end if;
  update app.memberships m
     set pin_salt = v_salt,
         pin_hash = sha256(v_salt || convert_to(p_pin, 'UTF8')),
         pin_failed_attempts = 0,
         pin_locked_until = null,
         updated_at = private.clock_now()
   where m.id = p_member;
end
$$;

-- ---------------------------------------------------------------------------
-- Gapless numbering (contracts 1.10). A row updated under its lock inside the
-- transaction; a rolled-back command gives its number back. Take it LAST in a
-- command (lock order 1.11).
-- ---------------------------------------------------------------------------
create function private.format_doc_no(p_code text, p_no bigint) returns text
language sql immutable set search_path = ''
as $$
  select p_code || '-' || case when p_no < 1000000 then lpad(p_no::text, 6, '0') else p_no::text end
$$;

-- Tax documents of an issuing unit: B01-000042 and its ICV.
create function private.next_document_no(p_shop uuid, p_unit uuid, out document_no text, out icv bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  update app.issuing_units u
     set next_document_no = u.next_document_no + 1,
         next_icv = u.next_icv + 1
   where u.id = p_unit and u.shop_id = p_shop
  returning private.format_doc_no(u.code, u.next_document_no - 1), u.next_icv - 1
    into document_no, icv;
  if document_no is null then
    perform private.raise('not_found', jsonb_build_object('entity', 'issuing_unit'));
  end if;
end
$$;

-- Documents that are not tax documents: PO-000007, per shop and kind.
create function private.next_doc_counter(p_shop uuid, p_kind text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_no text;
begin
  update app.doc_counters c
     set next_no = c.next_no + 1
   where c.shop_id = p_shop and c.kind = p_kind
  returning private.format_doc_no(c.prefix, c.next_no - 1) into v_no;
  if v_no is null then
    raise exception using errcode = '22023', message = 'no counter ' || p_kind;
  end if;
  return v_no;
end
$$;

-- PIXA's own series (subscription invoices): PIXA-000001.
create function private.next_platform_no(p_code text, out series_no bigint, out number text)
language plpgsql security definer set search_path = ''
as $$
begin
  update private.platform_series s
     set next_no = s.next_no + 1
   where s.code = p_code
  returning s.next_no - 1, private.format_doc_no(s.prefix, s.next_no - 1) into series_no, number;
  if series_no is null then
    raise exception using errcode = '22023', message = 'no platform series ' || p_code;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Grants: what the queries call as `authenticated`.
-- ---------------------------------------------------------------------------
grant execute on function
  private.ctx_command(),
  private.begin_query(text, jsonb, text),
  private.require_feature_ever(text),
  private.require_any_perm(text[])
to authenticated;
