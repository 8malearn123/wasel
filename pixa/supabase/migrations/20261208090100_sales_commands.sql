-- M2's ten commands (docs/contracts.md section 4, M2): drawers, shifts and
-- their cash, parked carts, the sale with its invoice, and the receipt by
-- message.
--
-- Customers, coupons, points and trade-ins arrive with M3 and M10. Until
-- then the inputs that name them are read and checked against their feature
-- first, and then refused the way the contract refuses a missing one: no
-- customer is the shop's (not_found), a coupon is not_found, and points,
-- trade-ins and store credit need a customer (customer_required).

-- ---------------------------------------------------------------------------
-- Shared readers
-- ---------------------------------------------------------------------------

-- PaymentInput (1.13, 1.12) at p_path: { tender, amount, tendered, change,
-- reference, card_network }. Cash may say what was handed over; the change
-- is the rest. Store credit and trade-ins need a customer (M3); the online
-- tenders are the store's (M9) and tabby and tamara phase 6's.
create function private.read_payment(p jsonb, p_path text) returns jsonb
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
  v_tender := private.get_enum(p, 'tender', true, array[
    'cash', 'card', 'bank_transfer', 'store_credit', 'trade_in', 'online_card', 'cod', 'tabby', 'tamara'], v_path);
  if v_tender in ('online_card', 'cod', 'tabby', 'tamara') then
    perform private.raise('tender_not_allowed', jsonb_build_object('tender', v_tender, 'field', v_path || 'tender'));
  end if;
  if v_tender in ('store_credit', 'trade_in') then
    perform private.raise('customer_required', jsonb_build_object('field', v_path || 'tender'));
  end if;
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

-- Attachments for a cash movement: the caller's own uploads, filed under
-- cash_movement and not yet used by another one (not_found). The command
-- files them with the movement's branch (2.3).
create function private.read_cash_attachments(p_shop uuid, p jsonb, p_key text) returns uuid[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(private.get_uuids(p, p_key, false, 10), '{}');
  v_bad uuid;
begin
  select x.id into v_bad
    from unnest(v_ids) as x(id)
   where not exists (
     select 1 from app.attachments a
      where a.id = x.id and a.shop_id = p_shop and a.entity_type = 'cash_movement' and a.entity_id is null
        and a.kind in ('evidence', 'photo', 'document') and a.created_by = private.ctx_member())
   limit 1;
  if v_bad is not null then
    perform private.raise('not_found', jsonb_build_object('entity', 'attachment', 'id', v_bad, 'field', p_key));
  end if;
  return v_ids;
end
$$;

-- The shift a command acts on, locked, as the command's branch: approvals
-- and the audit log carry the shift's branch, and an approver must work in
-- it (1.6). A request that names another branch does not find the shift.
create function private.shift_for_command(ctx private.command_ctx, p_id uuid) returns app.shifts
language plpgsql security definer set search_path = ''
as $$
declare
  s app.shifts := private.lock_shift(ctx.shop_id, p_id);
begin
  if ctx.branch_id is not null and ctx.branch_id <> s.branch_id then
    perform private.raise('not_found', jsonb_build_object('entity', 'shift', 'id', p_id));
  end if;
  perform set_config('pixa.branch_id', s.branch_id::text, true);
  return s;
end
$$;

-- ---------------------------------------------------------------------------
-- api.save_register · command · idempotent. A new drawer is the request's
-- branch's; a drawer keeps its branch.
-- ---------------------------------------------------------------------------
create function api.save_register(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_name text;
  v_active boolean;
  v_before jsonb;
  r app.registers;
begin
  ctx := private.begin_command('save_register', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('pos');
  perform private.require_perm('shop.settings');
  perform private.check_fields(p, array['register_id', 'name', 'active']);
  v_id := private.get_uuid(p, 'register_id', false);
  v_name := private.get_text(p, 'name', true, 120);
  v_active := private.get_bool(p, 'active', false);

  if v_id is null then
    perform private.require_branch(ctx.branch_id);
    if exists (select 1 from app.registers x where x.branch_id = ctx.branch_id and x.name = v_name) then
      perform private.invalid('name', 'duplicate');
    end if;
    insert into app.registers (shop_id, branch_id, name, active)
    values (ctx.shop_id, ctx.branch_id, v_name, coalesce(v_active, true))
    returning * into r;
  else
    select * into r from app.registers x where x.id = v_id and x.shop_id = ctx.shop_id for no key update;
    if not found then
      perform private.raise('not_found', jsonb_build_object('entity', 'register', 'id', v_id));
    end if;
    perform private.require_branch_access(ctx.shop_id, r.branch_id);
    ctx.branch_id := r.branch_id;
    v_before := jsonb_build_object('name', r.name, 'active', r.active);
    if exists (select 1 from app.registers x where x.branch_id = r.branch_id and x.name = v_name and x.id <> r.id) then
      perform private.invalid('name', 'duplicate');
    end if;
    -- A drawer with a shift not yet closed stays active (register_in_use).
    if not coalesce(v_active, true) and r.active and exists (
      select 1 from app.shifts s where s.register_id = r.id and s.status <> 'closed'
    ) then
      perform private.raise('register_in_use', jsonb_build_object(
        'register_id', r.id,
        'shift_id', (select s.id from app.shifts s where s.register_id = r.id and s.status <> 'closed')));
    end if;
    update app.registers x
       set name = v_name, active = coalesce(v_active, x.active)
     where x.id = r.id
    returning * into r;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('register_id', r.id),
    jsonb_build_object(
      'entity_type', 'register', 'entity_id', r.id, 'summary', 'save_register',
      'before', v_before, 'after', jsonb_build_object('name', r.name, 'active', r.active))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.open_shift · command · idempotent (3.4). The drawer is locked, so two
-- opens of one drawer run one after the other and the second finds the
-- first (shift_already_open). What the drawer should hold is the float the
-- drawer's last shift kept; the count is the opening float, and the
-- difference is kept on the shift.
-- ---------------------------------------------------------------------------
create function api.open_shift(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_register uuid;
  v_counted bigint;
  v_note text;
  v_expected bigint;
  v_id uuid := gen_random_uuid();
  v_no text;
  r app.registers;
  s app.shifts;
begin
  ctx := private.begin_command('open_shift', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('pos');
  perform private.require_perm('shift.open');
  perform private.check_fields(p, array['register_id', 'opening_counted', 'note']);
  perform private.require_branch(ctx.branch_id);
  v_register := private.get_uuid(p, 'register_id', true);
  v_counted := private.get_int(p, 'opening_counted', true, 0, 1000000000);
  v_note := private.get_text(p, 'note', false, 500);

  select * into r from app.registers x
   where x.id = v_register and x.shop_id = ctx.shop_id and x.branch_id = ctx.branch_id
     for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'register', 'id', v_register));
  end if;
  if not r.active then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'open_shift', 'entity', 'register', 'state', 'inactive'));
  end if;
  select * into s from app.shifts x where x.register_id = r.id and x.status <> 'closed';
  if found then
    perform private.raise('shift_already_open', jsonb_build_object('shift_id', s.id, 'status', s.status));
  end if;
  v_expected := coalesce((
    select x.float_kept from app.shifts x
     where x.register_id = r.id and x.status = 'closed'
     order by x.closed_at desc, x.id desc
     limit 1), 0);

  v_no := private.next_shift_no(ctx.shop_id);
  insert into app.shifts (
    id, shop_id, branch_id, register_id, shift_no, opened_by, opening_counted, expected_opening, opening_note)
  values (v_id, ctx.shop_id, r.branch_id, r.id, v_no, ctx.member_id, v_counted, v_expected, v_note);
  if v_counted > 0 then
    insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, member_id)
    values (ctx.shop_id, r.branch_id, v_id, 'opening_float', 'in', v_counted, v_note, ctx.member_id);
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object(
      'shift_id', v_id, 'shift_no', v_no, 'expected_opening', v_expected, 'opening_variance', v_counted - v_expected),
    jsonb_build_object(
      'entity_type', 'shift', 'entity_id', v_id, 'summary', 'open_shift',
      'after', jsonb_build_object('shift_no', v_no, 'register_id', r.id, 'opening_counted', v_counted,
                                  'expected_opening', v_expected))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.record_cash_movement · command · idempotent. Takes an approval above
-- the caller's shift.cash_move limit (1.6, the frame). The drawer's cash
-- is read under the shift's lock, so two paid-outs cannot together take
-- more than it holds. A blind role (without shift.review) does not see
-- what is left, nor what the drawer holds when it refuses (3.4).
-- ---------------------------------------------------------------------------
create function api.record_cash_movement(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_detail text;
  v_shift uuid;
  v_type text;
  v_dir text;
  v_amount bigint;
  v_reason text;
  v_files uuid[];
  v_cash bigint;
  v_review boolean;
  v_id uuid := gen_random_uuid();
  s app.shifts;
begin
  perform private.lock_approver(p);
  begin
    ctx := private.begin_command('record_cash_movement', p);
    if ctx.replay is not null then
      return ctx.replay;
    end if;
    perform private.require_writable();
    perform private.require_feature('pos');
    perform private.require_any_perm(array['shift.cash_move']);
    perform private.check_fields(p, array['shift_id', 'type', 'amount', 'reason', 'attachment_ids', 'approval']);
    v_shift := private.get_uuid(p, 'shift_id', true);
    v_type := private.get_enum(p, 'type', true, array['paid_in', 'paid_out', 'drop_to_safe', 'bank_deposit']);
    v_amount := private.get_int(p, 'amount', true, 1, 1000000000);
    v_reason := private.get_text(p, 'reason', false, 500);
    if v_reason is null then
      perform private.raise('reason_required', jsonb_build_object('field', 'reason'));
    end if;
    v_files := private.read_cash_attachments(ctx.shop_id, p, 'attachment_ids');

    s := private.shift_for_command(ctx, v_shift);
    ctx.branch_id := s.branch_id;
    perform private.require_perm('shift.cash_move', v_amount, p -> 'approval');
    if s.status = 'closed' then
      perform private.raise('shift_closed', jsonb_build_object('shift_id', s.id));
    end if;
    if s.status <> 'open' then
      perform private.raise('shift_counted', jsonb_build_object('shift_id', s.id));
    end if;
    v_dir := case when v_type = 'paid_in' then 'in' else 'out' end;
    v_cash := private.shift_cash(s.id);
    v_review := private.has_perm_in(ctx.shop_id, 'shift.review');
    if v_dir = 'out' and v_amount > v_cash then
      perform private.raise('cash_exceeds_drawer', jsonb_build_object('amount', v_amount)
                                                   || case when v_review then jsonb_build_object('cash', v_cash)
                                                           else '{}'::jsonb end);
    end if;

    insert into app.cash_movements (id, shop_id, branch_id, shift_id, type, direction, amount, reason, member_id)
    values (v_id, ctx.shop_id, s.branch_id, s.id, v_type, v_dir, v_amount, v_reason, ctx.member_id);
    update app.attachments a set entity_id = v_id, branch_id = s.branch_id where a.id = any (v_files) and a.shop_id = ctx.shop_id;

    return private.finish_command(
      ctx,
      jsonb_build_object(
        'movement_id', v_id,
        'expected_cash', case when v_review then v_cash + case when v_dir = 'in' then v_amount else -v_amount end end),
      jsonb_build_object(
        'entity_type', 'cash_movement', 'entity_id', v_id, 'summary', 'record_cash_movement:' || v_type,
        'reason', v_reason,
        'after', jsonb_build_object('shift_id', s.id, 'type', v_type, 'amount', v_amount,
                                    'attachments', cardinality(v_files)))
    );
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- api.park_cart · command · idempotent (3.2). Holds no stock: the cart is
-- checked against the catalog (not_found), not against what is available.
-- ---------------------------------------------------------------------------
create function api.park_cart(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_customer uuid;
  v_label text;
  v_note text;
  v_lines jsonb;
  v_id uuid := gen_random_uuid();
begin
  ctx := private.begin_command('park_cart', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('pos');
  perform private.require_perm('pos.sell');
  perform private.check_fields(p, array['lines', 'customer_id', 'label', 'note']);
  perform private.require_branch(ctx.branch_id);
  v_customer := private.get_uuid(p, 'customer_id', false);
  if v_customer is not null then
    perform private.require_feature('customers');
    perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_customer));
  end if;
  v_label := private.get_text(p, 'label', false, 120);
  v_note := private.get_text(p, 'note', false, 500);
  v_lines := private.cart_parse(p -> 'lines');
  perform private.cart_resolve(ctx.shop_id, ctx.branch_id, v_lines, false,
                               (select s.vat_registered from app.shops s where s.id = ctx.shop_id));

  insert into app.parked_carts (id, shop_id, branch_id, lines, label, note, member_id)
  values (
    v_id, ctx.shop_id, ctx.branch_id,
    (select jsonb_agg(jsonb_strip_nulls(l - 'line_no') order by (l ->> 'line_no')::int) from jsonb_array_elements(v_lines) l),
    v_label, v_note, ctx.member_id);

  return private.finish_command(
    ctx,
    jsonb_build_object('parked_cart_id', v_id),
    jsonb_build_object(
      'entity_type', 'parked_cart', 'entity_id', v_id, 'summary', 'park_cart',
      'after', jsonb_build_object('lines', jsonb_array_length(v_lines), 'label', v_label))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.discard_parked_cart · command · idempotent
-- ---------------------------------------------------------------------------
create function api.discard_parked_cart(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  c app.parked_carts;
begin
  ctx := private.begin_command('discard_parked_cart', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('pos');
  perform private.require_perm('pos.sell');
  perform private.check_fields(p, array['parked_cart_id']);
  v_id := private.get_uuid(p, 'parked_cart_id', true);
  select * into c from app.parked_carts x where x.id = v_id and x.shop_id = ctx.shop_id for update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'parked_cart', 'id', v_id));
  end if;
  perform private.require_branch_access(ctx.shop_id, c.branch_id);
  ctx.branch_id := c.branch_id;
  delete from app.parked_carts x where x.id = c.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('discarded', true),
    jsonb_build_object(
      'entity_type', 'parked_cart', 'entity_id', c.id, 'summary', 'discard_parked_cart',
      'before', jsonb_build_object('lines', jsonb_array_length(c.lines), 'label', c.label))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.complete_sale · command · idempotent (3.2, 3.1). One transaction:
-- prices again from the database, issues the invoice, records the payments,
-- takes the stock out, and keeps the day's numbers. Takes an approval for a
-- discount above the caller's limit or a changed price (1.6, the frame).
--
-- Locks (1.11): the approver; the shop's row (FOR KEY SHARE, so
-- update_shop_profile, which takes it FOR UPDATE, waits for the sale or the
-- sale for it: the registration, the VAT number and the issuing unit's
-- state are read once and cannot change under it); the parked cart; the
-- devices the cart names, by id; the new devices it picks by variant (SKIP
-- LOCKED, so two sales of one model take two devices); the levels; the
-- averages; the shift (FOR SHARE: sales on one drawer run side by side, a
-- count or a close waits for them, and they for it); the day's numbers;
-- the issuing unit's counter, last. A device is sold by a conditional
-- update (in_stock in this branch) whose row count is checked, behind the
-- unique index on its active sale.
-- ---------------------------------------------------------------------------
create function api.complete_sale(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_detail text;
  v_now timestamptz := private.clock_now();
  v_shop app.shops;
  v_branch uuid;
  v_unit app.issuing_units;
  v_shift app.shifts;
  v_shift_id uuid;
  v_parked uuid;
  v_id uuid;
  v_text text;
  v_doc_discount jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_paid bigint;
  v_invoice jsonb;
  v_subtype text;
  v_buyer jsonb;
  v_expected bigint;
  v_profile jsonb;
  v_incl boolean;
  v_parsed jsonb;
  v_named uuid[];
  v_picked uuid[] := '{}';
  v_line jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_priced jsonb;
  v_totals jsonb;
  v_due bigint;
  v_costs jsonb;
  v_cost bigint;
  v_line_costs jsonb := '{}'::jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_pool jsonb := '{}'::jsonb;
  v_rows int;
  v_by_tender jsonb;
  v_no text;
  v_icv bigint;
  v_doc_lines jsonb;
  v_sale uuid := gen_random_uuid();
  v_doc uuid := gen_random_uuid();
  r app.registers;
  u app.device_units;
  d app.tax_documents;
  k record;
  i int;
begin
  perform private.lock_approver(p);
  begin
    ctx := private.begin_command('complete_sale', p);
    if ctx.replay is not null then
      return ctx.replay;
    end if;
    perform private.require_writable();
    perform private.require_feature('pos');
    perform private.require_perm('pos.sell');
    perform private.check_fields(p, array[
      'register_id', 'shift_id', 'parked_cart_id', 'customer_id', 'lines', 'doc_discount', 'coupon_code',
      'redeem_points', 'trade_in_ids', 'trade_in_surplus', 'payments', 'invoice', 'expected_amount_due',
      'approval', 'send_receipt']);
    v_branch := private.require_branch(ctx.branch_id);
    -- The shop's row first (1.11): what it says about VAT holds for the whole
    -- sale, and the profile waits for it rather than for its issuing unit.
    select * into v_shop from app.shops s where s.id = ctx.shop_id for key share;

    -- The drawer: active, in this branch.
    v_id := private.get_uuid(p, 'register_id', true);
    select * into r from app.registers x where x.id = v_id and x.shop_id = ctx.shop_id and x.branch_id = v_branch;
    if not found then
      perform private.raise('not_found', jsonb_build_object('entity', 'register', 'id', v_id));
    end if;
    if not r.active then
      perform private.raise('state_conflict', jsonb_build_object(
        'action', 'complete_sale', 'entity', 'register', 'state', 'inactive'));
    end if;
    v_shift_id := private.get_uuid(p, 'shift_id', false);
    v_parked := private.get_uuid(p, 'parked_cart_id', false);

    -- Customers (M3), coupons (M10), points (M10) and trade-ins (M3).
    v_id := private.get_uuid(p, 'customer_id', false);
    if v_id is not null then
      perform private.require_feature('customers');
      perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', v_id));
    end if;
    v_text := private.get_text(p, 'coupon_code', false, 40);
    if v_text is not null then
      perform private.require_feature('promotions');
      perform private.raise('coupon_invalid', jsonb_build_object('code', v_text, 'reason', 'not_found'));
    end if;
    if private.get_int(p, 'redeem_points', false, 1, 100000000) is not null then
      perform private.require_feature('loyalty');
      perform private.raise('customer_required', jsonb_build_object('field', 'redeem_points'));
    end if;
    if cardinality(coalesce(private.get_uuids(p, 'trade_in_ids', false, 10), '{}')) > 0 then
      perform private.require_feature('trade_in');
      perform private.raise('customer_required', jsonb_build_object('field', 'trade_in_ids'));
    end if;
    perform private.get_enum(p, 'trade_in_surplus', false, array['cash', 'store_credit']);
    v_doc_discount := private.read_line_discount(p, 'doc_discount');

    -- Payments (1.12).
    if coalesce(jsonb_typeof(p -> 'payments'), 'null') <> 'null' then
      if jsonb_typeof(p -> 'payments') <> 'array' then
        perform private.invalid('payments', 'type', to_jsonb('array'::text));
      end if;
      if jsonb_array_length(p -> 'payments') > 10 then
        perform private.invalid('payments', 'max_items', to_jsonb(10));
      end if;
      for i in 0 .. jsonb_array_length(p -> 'payments') - 1 loop
        v_payments := v_payments || jsonb_build_array(private.read_payment(p -> 'payments' -> i, 'payments[' || i || ']'));
      end loop;
    end if;
    select coalesce(sum((x ->> 'amount')::bigint), 0) into v_paid
      from jsonb_array_elements(v_payments) x;

    -- The invoice (1.10): a standard one for a business, with its details;
    -- with the shop's default setting it also needs a customer (M3).
    v_invoice := private.require_object(p -> 'invoice', 'invoice');
    perform private.check_fields(v_invoice, array['subtype', 'buyer'], 'invoice.');
    v_subtype := private.get_enum(v_invoice, 'subtype', true, array['simplified', 'standard'], 'invoice.');
    if v_subtype = 'standard' then
      if coalesce((private.shop_setting(ctx.shop_id, 'sales', 'require_customer_for_standard'))::boolean, true) then
        perform private.raise('customer_required', jsonb_build_object('field', 'invoice.subtype'));
      end if;
      if coalesce(jsonb_typeof(v_invoice -> 'buyer'), 'null') = 'null' then
        perform private.raise('buyer_details_required', jsonb_build_object('field', 'invoice.buyer'));
      end if;
      v_buyer := private.read_buyer(v_invoice -> 'buyer', 'invoice.buyer');
    elsif coalesce(jsonb_typeof(v_invoice -> 'buyer'), 'null') <> 'null' then
      perform private.invalid('invoice.buyer', 'unexpected');
    end if;
    v_expected := private.get_int(p, 'expected_amount_due', false, 0, null);
    -- The receipt needs the customer's number (M3): it is not queued yet.
    if coalesce(jsonb_typeof(p -> 'send_receipt'), 'null') <> 'null' then
      perform private.check_fields(p -> 'send_receipt', array['channel'], 'send_receipt.');
      perform private.get_enum(p -> 'send_receipt', 'channel', true, array['whatsapp'], 'send_receipt.');
    end if;

    -- The branch's issuing unit. A VAT-registered shop issues tax invoices
    -- only from a unit that signs (or the demo's simulated one) and with its
    -- profile complete (1.10).
    select * into v_unit from app.issuing_units x where x.branch_id = v_branch and x.shop_id = ctx.shop_id;
    if v_shop.vat_registered then
      if v_unit.egs_status not in ('active', 'simulated') then
        perform private.raise('issuing_unit_not_ready', jsonb_build_object(
          'branch', v_unit.code, 'egs_status', v_unit.egs_status));
      end if;
      v_profile := private.shop_profile(ctx.shop_id); -- the row held above
      if not (v_profile ->> 'complete')::boolean then
        perform private.raise('shop_profile_incomplete', jsonb_build_object('missing', v_profile -> 'missing'));
      end if;
    end if;

    -- The parked cart this completes: deleted with the sale, once.
    if v_parked is not null then
      perform 1 from app.parked_carts c
       where c.id = v_parked and c.shop_id = ctx.shop_id and c.branch_id = v_branch
         for update;
      if not found then
        perform private.raise('not_found', jsonb_build_object('entity', 'parked_cart', 'id', v_parked));
      end if;
    end if;

    -- The cart. The devices it names, locked in id order, then checked.
    v_parsed := private.cart_parse(p -> 'lines');
    select coalesce(array_agg((e.value ->> 'unit_id')::uuid order by (e.value ->> 'unit_id')::uuid), '{}')
      into v_named
      from jsonb_array_elements(v_parsed) e
     where e.value ->> 'unit_id' is not null;
    perform 1 from app.device_units x where x.id = any (v_named) and x.shop_id = ctx.shop_id order by x.id for no key update;
    for v_line in
      select e.value
        from jsonb_array_elements(private.cart_resolve(ctx.shop_id, v_branch, v_parsed, true, v_shop.vat_registered) -> 'lines') e
       order by (e.value ->> 'line_no')::int
    loop
      -- A new sealed device sold by its model: the oldest one here.
      if (v_line ->> 'pick')::boolean then
        select * into u from app.device_units x
         where x.variant_id = (v_line ->> 'variant_id')::uuid and x.branch_id = v_branch and x.status = 'in_stock'
           and x.condition = 'new' and x.id <> all (v_named) and x.id <> all (v_picked)
         order by x.created_at, x.id
         limit 1
           for no key update skip locked;
        if not found then
          perform private.raise('insufficient_stock', jsonb_build_object(
            'available', 0, 'variant_id', v_line ->> 'variant_id', 'line_no', (v_line ->> 'line_no')::int));
        end if;
        v_picked := v_picked || u.id;
        v_line := v_line || jsonb_build_object(
          'unit_id', u.id,
          'description', (v_line ->> 'label') || case when u.imei1 is not null then ' · IMEI ' || u.imei1
                                                      else ' · S/N ' || u.serial_no end);
      end if;
      v_lines := v_lines || jsonb_build_array(v_line || jsonb_build_object('line_id', gen_random_uuid()));
    end loop;

    -- Money from the database only (1.7): the screen's prices are not read.
    v_incl := coalesce((private.shop_setting(ctx.shop_id, 'sales', 'prices_include_vat'))::boolean, true);
    v_priced := private.cart_price(v_lines, v_doc_discount, v_incl);
    v_totals := v_priced -> 'totals';
    v_due := (v_totals ->> 'amount_due')::bigint;
    if (v_priced ->> 'discount_bp')::int > 0 then
      perform private.require_perm('pos.discount', (v_priced ->> 'discount_bp')::bigint, p -> 'approval');
    end if;
    if (v_priced ->> 'overrides')::int > 0 then
      perform private.require_perm('pos.price_override', null, p -> 'approval');
    end if;
    if v_expected is not null and v_expected <> v_due then
      perform private.raise('price_changed', jsonb_build_object('expected', v_expected, 'actual', v_due));
    end if;
    if v_paid <> v_due then
      perform private.raise('payments_mismatch', jsonb_build_object('remaining', v_due - v_paid));
    end if;

    -- The shift: the drawer's, open (3.4). Every in-store sale needs one,
    -- whatever the tender (invariant 6): the count at its close covers the
    -- card and the transfer too, and the X and Z reports miss no sale.
    if v_shift_id is not null then
      select * into v_shift from app.shifts x
       where x.id = v_shift_id and x.shop_id = ctx.shop_id and x.register_id = r.id;
      if not found then
        perform private.raise('not_found', jsonb_build_object('entity', 'shift', 'id', v_shift_id));
      end if;
    else
      select * into v_shift from app.shifts x where x.register_id = r.id and x.status <> 'closed';
    end if;
    if v_shift.id is null then
      perform private.raise('shift_required', jsonb_build_object('register_id', r.id));
    end if;

    -- Locks (1.11): levels, averages, then the shift, checked again.
    perform private.lock_levels(ctx.shop_id, (
      select coalesce(jsonb_agg(jsonb_build_object('variant_id', l ->> 'variant_id', 'branch_id', v_branch)), '[]'::jsonb)
        from jsonb_array_elements(v_lines) l
       where l ->> 'tracking' <> 'none'));
    v_costs := private.lock_costs(array(
      select distinct (l ->> 'variant_id')::uuid
        from jsonb_array_elements(v_lines) l
       where l ->> 'tracking' = 'quantity' or l ->> 'condition' = 'new'));
    select * into v_shift from app.shifts x where x.id = v_shift.id for share;
    if v_shift.status = 'closed' then
      perform private.raise('shift_closed', jsonb_build_object('shift_id', v_shift.id));
    end if;
    if v_shift.status <> 'open' then
      perform private.raise('shift_counted', jsonb_build_object('shift_id', v_shift.id));
    end if;

    -- The stock: each line's cost (D9), its movements, the devices sold.
    for v_line in select e.value from jsonb_array_elements(v_lines) e order by (e.value ->> 'line_no')::int loop
      if v_line ->> 'tracking' = 'serialized' then
        select * into u from app.device_units x where x.id = (v_line ->> 'unit_id')::uuid;
        v_cost := case when u.condition = 'new' then coalesce((v_costs ->> u.variant_id::text)::bigint, 0)
                       else coalesce((select c.specific_cost from app.unit_costs c where c.unit_id = u.id), 0) end;
        update app.device_units x
           set status = 'sold', version = x.version + 1, updated_at = v_now
         where x.id = u.id and x.status = 'in_stock' and x.branch_id = v_branch;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then
          perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
        end if;
        v_moves := v_moves || private.unit_moves(u, 'sold', v_branch, 'sale', v_cost, (v_line ->> 'line_id')::uuid);
        insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id)
        values (ctx.shop_id, u.id, 'sold', u.status, 'sold', v_branch, 'sale', v_sale, ctx.member_id);
        if u.condition = 'new' then
          v_pool := v_pool || jsonb_build_object(
            u.variant_id::text, coalesce((v_pool ->> u.variant_id::text)::bigint, 0) - 1);
        end if;
      elsif v_line ->> 'tracking' = 'quantity' then
        v_cost := coalesce((v_costs ->> (v_line ->> 'variant_id'))::bigint, 0);
        v_moves := v_moves || jsonb_build_array(jsonb_build_object(
          'branch_id', v_branch, 'variant_id', v_line ->> 'variant_id', 'bucket', 'on_hand',
          'qty', -(v_line ->> 'qty')::int, 'doc_line_id', v_line ->> 'line_id', 'reason', 'sale', 'unit_cost', v_cost));
        v_pool := v_pool || jsonb_build_object(
          v_line ->> 'variant_id', coalesce((v_pool ->> (v_line ->> 'variant_id'))::bigint, 0) - (v_line ->> 'qty')::bigint);
      else
        v_cost := 0;
      end if;
      v_line_costs := v_line_costs || jsonb_build_object(v_line ->> 'line_id', v_cost);
    end loop;
    perform private.post_moves(ctx.shop_id, 'sale', v_sale, v_moves);
    for k in select x.key, x.value::bigint as delta from jsonb_each_text(v_pool) x order by x.key loop
      perform private.pool_adjust(k.key::uuid, k.delta);
    end loop;

    -- The day's numbers (1.14), then the number, last.
    select coalesce(jsonb_object_agg(t.tender, t.amount), '{}'::jsonb) into v_by_tender
      from (select x ->> 'tender' as tender, sum((x ->> 'amount')::bigint) as amount
              from jsonb_array_elements(v_payments) x
             group by 1) t;
    insert into app.daily_stats as ds (
      shop_id, branch_id, day, sales_count, sales_amount, net_total, vat_total, discount_total, by_tender, updated_at)
    values (
      ctx.shop_id, v_branch, (v_now at time zone v_shop.timezone)::date, 1, v_due, (v_totals ->> 'net_total')::bigint,
      (v_totals ->> 'vat_total')::bigint, (v_totals ->> 'discount_total')::bigint, v_by_tender, v_now)
    on conflict (shop_id, branch_id, day) do update
       set sales_count = ds.sales_count + 1,
           sales_amount = ds.sales_amount + excluded.sales_amount,
           net_total = ds.net_total + excluded.net_total,
           vat_total = ds.vat_total + excluded.vat_total,
           discount_total = ds.discount_total + excluded.discount_total,
           by_tender = private.add_tenders(ds.by_tender, excluded.by_tender),
           updated_at = excluded.updated_at;
    select n.document_no, n.icv into v_no, v_icv from private.next_document_no(ctx.shop_id, v_unit.id) n;

    -- The invoice, hashed as it is written (invariant 4).
    d.id := v_doc;
    d.shop_id := ctx.shop_id;
    d.branch_id := v_branch;
    d.sale_id := v_sale;
    d.type_code := 388;
    d.subtype := v_subtype;
    d.uuid := gen_random_uuid();
    d.issuing_unit_id := v_unit.id;
    d.document_no := v_no;
    d.icv := v_icv;
    d.issued_at := v_now;
    d.seller_snapshot := private.seller_snapshot(v_shop, v_branch);
    d.buyer_snapshot := v_buyer;
    d.doc_discount_reason := case when (v_priced ->> 'doc_discount')::bigint > 0 then v_doc_discount ->> 'reason' end;
    d.prices_include_vat := v_incl;
    d.vat_registered := v_shop.vat_registered;
    d.gross := (v_totals ->> 'gross')::bigint;
    d.discount_total := (v_totals ->> 'discount_total')::bigint;
    d.net_total := (v_totals ->> 'net_total')::bigint;
    d.vat_lines_total := (v_totals ->> 'vat_lines_total')::bigint;
    d.vat_total := (v_totals ->> 'vat_total')::bigint;
    d.vat_adjustment := (v_totals ->> 'vat_adjustment')::bigint;
    d.total_with_vat := (v_totals ->> 'total_with_vat')::bigint;
    d.payable_rounding := (v_totals ->> 'payable_rounding')::bigint;
    d.prepaid_amount := (v_totals ->> 'prepaid_amount')::bigint;
    d.amount_due := v_due;
    d.categories := v_priced -> 'categories';
    d.payment_means := private.payment_means(array(select x ->> 'tender' from jsonb_array_elements(v_payments) x));
    d.member_id := ctx.member_id;
    v_doc_lines := (
      select jsonb_agg(pl || jsonb_build_object(
               'id', l ->> 'line_id', 'shop_id', ctx.shop_id, 'branch_id', v_branch, 'document_id', v_doc,
               'discount_reason', case when (pl ->> 'line_discount')::bigint > 0 then pl ->> 'discount_reason' end)
             order by (pl ->> 'line_no')::int)
        from jsonb_array_elements(v_priced -> 'lines') pl
        join jsonb_array_elements(v_lines) l on (l ->> 'line_no')::int = (pl ->> 'line_no')::int);
    d.content_hash := private.tax_document_hash(d, (
      select jsonb_agg(private.tax_line_content(l) order by l.line_no)
        from jsonb_populate_recordset(null::app.tax_document_lines, v_doc_lines) l));

    insert into app.sales (id, shop_id, branch_id, channel, register_id, shift_id, member_id, parked_cart_id, completed_at)
    values (v_sale, ctx.shop_id, v_branch, 'pos', r.id, v_shift.id, ctx.member_id, v_parked, v_now);
    insert into app.tax_documents select (d).*;
    insert into app.tax_document_lines
    select * from jsonb_populate_recordset(null::app.tax_document_lines, v_doc_lines);
    insert into app.line_costs (line_id, shop_id, branch_id, unit_cost, cost)
    select (l ->> 'line_id')::uuid, ctx.shop_id, v_branch, (v_line_costs ->> (l ->> 'line_id'))::bigint,
           (v_line_costs ->> (l ->> 'line_id'))::bigint * (l ->> 'qty')::bigint
      from jsonb_array_elements(v_lines) l;
    insert into app.unit_sales (shop_id, branch_id, unit_id, sale_id, line_id, sold_at)
    select ctx.shop_id, v_branch, (l ->> 'unit_id')::uuid, v_sale, (l ->> 'line_id')::uuid, v_now
      from jsonb_array_elements(v_lines) l
     where l ->> 'unit_id' is not null;
    insert into app.payments (
      shop_id, branch_id, document_id, shift_id, direction, tender, amount, tendered, change_given, reference,
      card_network, member_id, at)
    select ctx.shop_id, v_branch, v_doc, v_shift.id, 'in', x.tender, x.amount, x.tendered, x.change, x.reference,
           x.card_network, ctx.member_id, v_now
      from jsonb_array_elements(v_payments) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as x(
             tender text, amount bigint, tendered bigint, change bigint, reference text, card_network text)
     order by e.ord;

    -- ZATCA (3.1): the first attempt, queued; the demo's unit signs it now.
    if v_shop.vat_registered then
      insert into app.zatca_documents (shop_id, branch_id, document_id, attempt, uuid, icv, issuing_unit_id, status)
      values (ctx.shop_id, v_branch, v_doc, 1, d.uuid, d.icv, v_unit.id, 'queued');
      if v_unit.egs_status = 'simulated' then
        perform private.zatca_simulate(v_doc);
      else
        insert into app.outbox (shop_id, kind, payload)
        values (ctx.shop_id, 'zatca_sign', jsonb_build_object('document_id', v_doc, 'issuing_unit_id', v_unit.id,
                                                              'icv', d.icv));
      end if;
    end if;
    if v_parked is not null then
      delete from app.parked_carts c where c.id = v_parked;
    end if;

    return private.finish_command(
      ctx,
      jsonb_build_object(
        'sale_id', v_sale,
        'document', private.document_summary(d),
        'lines', v_priced -> 'lines',
        'change', (select coalesce(sum((x ->> 'change')::bigint), 0) from jsonb_array_elements(v_payments) x
                    where x ->> 'tender' = 'cash'),
        'receipt_queued', false),
      jsonb_build_object(
        'entity_type', 'sale', 'entity_id', v_sale, 'summary', 'complete_sale',
        'reason', coalesce(d.doc_discount_reason, (
          select l ->> 'discount_reason' from jsonb_array_elements(v_doc_lines) l
           where l ->> 'discount_reason' is not null order by (l ->> 'line_no')::int limit 1)),
        'after', jsonb_build_object(
          'document_no', v_no, 'amount_due', v_due, 'discount_total', d.discount_total,
          'lines', jsonb_array_length(v_lines), 'tenders', v_by_tender, 'shift_id', v_shift.id))
    );
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- api.send_receipt · command · idempotent. A service message: one credit,
-- spent under the subscription row's lock so two sends cannot both spend
-- the last one. Sent by the server's message service (outbox). Only a
-- document the caller may read, as get_document: sales.view_all, or
-- pos.sell for a shift not closed (private.document_visible); else
-- not_found. The customer's number is M3's; until then the phone is
-- required.
-- ---------------------------------------------------------------------------
create function api.send_receipt(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_doc uuid;
  v_phone text;
  v_balance bigint;
  v_id uuid := gen_random_uuid();
  d app.tax_documents;
begin
  ctx := private.begin_command('send_receipt', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('messages');
  perform private.require_perm('messages.send');
  perform private.check_fields(p, array['document_id', 'channel', 'phone']);
  v_doc := private.get_uuid(p, 'document_id', true);
  perform private.get_enum(p, 'channel', true, array['whatsapp']);
  v_phone := private.normalize_phone(private.get_text(p, 'phone', false, 40));

  perform 1 from app.shop_subscription s where s.shop_id = ctx.shop_id for no key update;
  select * into d from app.tax_documents x where x.id = v_doc and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', v_doc));
  end if;
  perform private.require_branch_access(ctx.shop_id, d.branch_id);
  if not (private.has_perm_in(ctx.shop_id, 'sales.view_all')
          or (private.has_perm_in(ctx.shop_id, 'pos.sell') and private.document_visible(false, d.sale_id))) then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', v_doc));
  end if;
  ctx.branch_id := d.branch_id;
  if v_phone is null then
    perform private.invalid('phone', 'required');
  end if;
  v_balance := (select coalesce(sum(l.delta), 0) from app.message_credit_ledger l where l.shop_id = ctx.shop_id);
  if v_balance < 1 then
    perform private.raise('message_credits_insufficient', jsonb_build_object('balance', v_balance));
  end if;

  insert into app.messages (id, shop_id, branch_id, channel, kind, template, to_phone, params, document_id, status, member_id)
  values (v_id, ctx.shop_id, d.branch_id, 'whatsapp', 'utility', 'receipt', v_phone,
          jsonb_build_object('document_no', d.document_no, 'amount_due', d.amount_due), d.id, 'queued', ctx.member_id);
  insert into app.message_credit_ledger (shop_id, delta, reason, ref_type, ref_id)
  values (ctx.shop_id, -1, 'send', 'message', v_id);
  insert into app.outbox (shop_id, kind, payload)
  values (ctx.shop_id, 'receipt_message', jsonb_build_object('message_id', v_id));

  return private.finish_command(
    ctx,
    jsonb_build_object('message_id', v_id, 'credits_left', v_balance - 1),
    jsonb_build_object(
      'entity_type', 'message', 'entity_id', v_id, 'summary', 'send_receipt',
      'after', jsonb_build_object('document_no', d.document_no, 'channel', 'whatsapp'))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.submit_shift_count · command · idempotent (3.4). Blind: a counter
-- without shift.review learns only whether the count is within tolerance,
-- never the expected amounts nor the variance, so a recount cannot aim at
-- them. The snapshot of what was expected is kept with the count, and
-- nothing lands on the shift after it (invariant 7). Every tender with
-- money in or out is counted, cash always (required_tender): a card batch
-- left out would drop out of the variance. The variance is the sum over the
-- tenders counted; within tolerance when the sum of their differences, each
-- taken whole, is within shift_variance_tolerance (a shortage in cash is
-- not hidden by an excess on card). Allowed in read-only mode.
-- ---------------------------------------------------------------------------
create function api.submit_shift_count(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_shift uuid;
  v_note text;
  v_count jsonb;
  v_counted jsonb := '{}'::jsonb;
  v_tender text;
  v_expected jsonb;
  v_variance bigint := 0;
  v_abs bigint := 0;
  v_diff bigint;
  v_within boolean;
  v_review boolean;
  v_no int;
  s app.shifts;
  i int;
begin
  ctx := private.begin_command('submit_shift_count', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['shift.close', 'shift.review']);
  perform private.check_fields(p, array['shift_id', 'counts', 'note']);
  v_shift := private.get_uuid(p, 'shift_id', true);
  v_note := private.get_text(p, 'note', false, 500);
  if jsonb_typeof(p -> 'counts') is distinct from 'array' then
    perform private.invalid('counts', 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(p -> 'counts') > 3 then
    perform private.invalid('counts', 'max_items', to_jsonb(3));
  end if;
  for i in 0 .. jsonb_array_length(p -> 'counts') - 1 loop
    v_count := private.require_object(p -> 'counts' -> i, 'counts[' || i || ']');
    perform private.check_fields(v_count, array['tender', 'counted'], 'counts[' || i || '].');
    v_tender := private.get_enum(v_count, 'tender', true, array['cash', 'card', 'bank_transfer'], 'counts[' || i || '].');
    if v_counted ? v_tender then
      perform private.invalid('counts[' || i || '].tender', 'duplicate');
    end if;
    v_counted := v_counted || jsonb_build_object(
      v_tender, private.get_int(v_count, 'counted', true, 0, 1000000000, 'counts[' || i || '].'));
  end loop;
  if not v_counted ? 'cash' then
    perform private.invalid('counts', 'required_tender', to_jsonb('cash'::text));
  end if;

  s := private.shift_for_command(ctx, v_shift);
  ctx.branch_id := s.branch_id;
  if s.opened_by = ctx.member_id then
    perform private.require_perm('shift.close');
  else
    perform private.require_perm('shift.review');
  end if;
  if s.status = 'closed' then
    perform private.raise('shift_closed', jsonb_build_object('shift_id', s.id));
  end if;
  if s.status not in ('open', 'recount_requested') then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'submit_shift_count', 'entity', 'shift', 'state', s.status));
  end if;

  v_expected := private.shift_totals(s.id);
  v_tender := (select e ->> 'tender' from jsonb_array_elements(v_expected) with ordinality as o(e, n)
                where not v_counted ? (e ->> 'tender') order by o.n limit 1);
  if v_tender is not null then
    perform private.invalid('counts', 'required_tender', to_jsonb(v_tender));
  end if;
  for v_tender in select x.key from jsonb_each(v_counted) x order by x.key loop
    v_diff := (v_counted ->> v_tender)::bigint - coalesce((
      select (e ->> 'expected')::bigint from jsonb_array_elements(v_expected) e where e ->> 'tender' = v_tender), 0);
    v_variance := v_variance + v_diff;
    v_abs := v_abs + abs(v_diff);
  end loop;
  v_within := v_abs <= coalesce((private.shop_setting(ctx.shop_id, 'shifts', 'shift_variance_tolerance'))::bigint, 0);
  v_no := s.recount_no + 1;
  insert into app.shift_counts (
    shop_id, branch_id, shift_id, count_no, counted, expected, variance, within_tolerance, note, member_id)
  values (ctx.shop_id, s.branch_id, s.id, v_no, v_counted, v_expected, v_variance, v_within, v_note, ctx.member_id);
  update app.shifts x set status = 'counted', counted_at = private.clock_now() where x.id = s.id;
  v_review := private.has_perm_in(ctx.shop_id, 'shift.review');

  return private.finish_command(
    ctx,
    jsonb_build_object(
      'count_no', v_no,
      'expected', case when v_review then (
                    select coalesce(jsonb_agg(jsonb_build_object('tender', e ->> 'tender', 'amount', (e ->> 'expected')::bigint)
                                              order by o.n), '[]'::jsonb)
                      from jsonb_array_elements(v_expected) with ordinality as o(e, n)) end,
      'variance', case when v_review then v_variance end,
      'within_tolerance', v_within),
    jsonb_build_object(
      'entity_type', 'shift', 'entity_id', s.id, 'summary', 'submit_shift_count',
      'after', jsonb_build_object('count_no', v_no, 'counted', v_counted, 'variance', v_variance,
                                  'within_tolerance', v_within))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.request_shift_recount · command · idempotent (3.4). The manager acts
-- with their own permission: the audit line keeps the reason (no approval
-- row: nobody approves for someone else here). Allowed in read-only mode.
-- ---------------------------------------------------------------------------
create function api.request_shift_recount(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_shift uuid;
  v_reason text;
  s app.shifts;
begin
  ctx := private.begin_command('request_shift_recount', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature_ever('pos');
  perform private.require_perm('shift.review');
  perform private.check_fields(p, array['shift_id', 'reason']);
  v_shift := private.get_uuid(p, 'shift_id', true);
  v_reason := private.get_text(p, 'reason', false, 500);
  if v_reason is null then
    perform private.raise('reason_required', jsonb_build_object('field', 'reason'));
  end if;
  s := private.shift_for_command(ctx, v_shift);
  ctx.branch_id := s.branch_id;
  if s.status = 'closed' then
    perform private.raise('shift_closed', jsonb_build_object('shift_id', s.id));
  end if;
  if s.status <> 'counted' then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'request_shift_recount', 'entity', 'shift', 'state', s.status));
  end if;
  update app.shifts x set status = 'recount_requested', recount_no = x.recount_no + 1 where x.id = s.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('status', 'recount_requested', 'recount_no', s.recount_no + 1),
    jsonb_build_object(
      'entity_type', 'shift', 'entity_id', s.id, 'summary', 'request_shift_recount', 'reason', v_reason,
      'before', jsonb_build_object('status', s.status), 'after', jsonb_build_object('recount_no', s.recount_no + 1))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.close_shift · command · idempotent (3.4). Final. Its own movements
-- bring the drawer's ledger to the float it keeps: the count's difference
-- in cash, the bank deposit, and the rest to the safe (invariant 7). The
-- cashier closes their own shift with shift.close when its one count is
-- within tolerance; anything else needs shift.review: another's shift, a
-- recount, or any count outside tolerance (private.shift_needs_review). The
-- refusal names no amount: the cashier counts blind. The shift's journal
-- entry is M7's. Allowed in read-only mode.
-- ---------------------------------------------------------------------------
create function api.close_shift(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_shift uuid;
  v_float bigint;
  v_deposit bigint;
  v_note text;
  v_now timestamptz := private.clock_now();
  v_counted bigint;
  v_expected bigint;
  v_diff bigint;
  v_drop bigint;
  s app.shifts;
  c app.shift_counts;
begin
  ctx := private.begin_command('close_shift', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature_ever('pos');
  perform private.require_any_perm(array['shift.close', 'shift.review']);
  perform private.check_fields(p, array['shift_id', 'float_kept', 'bank_deposit', 'note']);
  v_shift := private.get_uuid(p, 'shift_id', true);
  v_float := private.get_int(p, 'float_kept', true, 0, 1000000000);
  v_deposit := coalesce(private.get_int(p, 'bank_deposit', false, 0, 1000000000), 0);
  v_note := private.get_text(p, 'note', false, 500);

  s := private.shift_for_command(ctx, v_shift);
  ctx.branch_id := s.branch_id;
  if s.status = 'closed' then
    perform private.raise('shift_closed', jsonb_build_object('shift_id', s.id));
  end if;
  if s.status <> 'counted' then
    perform private.raise('state_conflict', jsonb_build_object('action', 'close_shift', 'entity', 'shift', 'state', s.status));
  end if;
  select * into c from app.shift_counts x where x.shift_id = s.id and x.count_no = s.recount_no + 1;
  if s.opened_by <> ctx.member_id then
    perform private.require_perm('shift.review');
  elsif not private.shift_needs_review(s.id) then
    perform private.require_perm('shift.close');
  elsif private.has_perm_in(ctx.shop_id, 'shift.review') then
    perform private.require_perm('shift.review');
  else
    perform private.raise('variance_requires_review', jsonb_build_object('shift_id', s.id));
  end if;

  v_counted := (c.counted ->> 'cash')::bigint;
  v_expected := coalesce((select (e ->> 'expected')::bigint from jsonb_array_elements(c.expected) e
                           where e ->> 'tender' = 'cash'), 0);
  if private.shop_setting(ctx.shop_id, 'shifts', 'float_policy') #>> '{}' = 'empty' and v_float > 0 then
    perform private.invalid('float_kept', 'max', to_jsonb(0));
  end if;
  if v_float > v_counted then
    perform private.invalid('float_kept', 'max', to_jsonb(v_counted));
  end if;
  if v_deposit > v_counted - v_float then
    perform private.invalid('bank_deposit', 'max', to_jsonb(v_counted - v_float));
  end if;
  v_diff := v_counted - v_expected;
  v_drop := v_counted - v_float - v_deposit;

  if v_diff <> 0 then
    insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, at_close, member_id, at)
    values (ctx.shop_id, s.branch_id, s.id, 'count_variance', case when v_diff > 0 then 'in' else 'out' end, abs(v_diff),
            v_note, true, ctx.member_id, v_now);
  end if;
  if v_deposit > 0 then
    insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, at_close, member_id, at)
    values (ctx.shop_id, s.branch_id, s.id, 'bank_deposit', 'out', v_deposit, v_note, true, ctx.member_id, v_now);
  end if;
  if v_drop > 0 then
    insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, at_close, member_id, at)
    values (ctx.shop_id, s.branch_id, s.id, 'drop_to_safe', 'out', v_drop, v_note, true, ctx.member_id, v_now);
  end if;
  update app.shifts x
     set status = 'closed', closed_by = ctx.member_id, closed_at = v_now, float_kept = v_float,
         bank_deposit = v_deposit, variance = c.variance, close_note = v_note
   where x.id = s.id;
  insert into app.daily_stats as ds (shop_id, branch_id, day, shifts_closed, shift_variance, updated_at)
  select ctx.shop_id, s.branch_id, (v_now at time zone sh.timezone)::date, 1, c.variance, v_now
    from app.shops sh
   where sh.id = ctx.shop_id
  on conflict (shop_id, branch_id, day) do update
     set shifts_closed = ds.shifts_closed + 1,
         shift_variance = ds.shift_variance + excluded.shift_variance,
         updated_at = excluded.updated_at;

  return private.finish_command(
    ctx,
    jsonb_build_object('shift_id', s.id, 'closed_at', v_now, 'variance', c.variance, 'journal_entry_id', null),
    jsonb_build_object(
      'entity_type', 'shift', 'entity_id', s.id, 'summary', 'close_shift', 'reason', v_note,
      'after', jsonb_build_object('float_kept', v_float, 'bank_deposit', v_deposit, 'to_safe', v_drop,
                                  'variance', c.variance))
  );
end
$$;

grant execute on function
  api.save_register(jsonb),
  api.open_shift(jsonb),
  api.record_cash_movement(jsonb),
  api.park_cart(jsonb),
  api.discard_parked_cart(jsonb),
  api.complete_sale(jsonb),
  api.send_receipt(jsonb),
  api.submit_shift_count(jsonb),
  api.request_shift_recount(jsonb),
  api.close_shift(jsonb)
to authenticated;
