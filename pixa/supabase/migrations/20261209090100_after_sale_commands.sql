-- M3's commands (docs/contracts.md section 4, M3): returns and the credit
-- and debit notes, the reissued invoice, customers with their consents and
-- data requests, trade-ins and refurbishment. And M2's commands with what
-- they waited for: the customer, store credit and trade-ins in a sale, its
-- warranties, and the receipt to the customer's number.
--
-- Locks, in one order for every command (1.11, extended by M3): the
-- approver; the shop's row (FOR KEY SHARE) when a tax document is issued;
-- the subscription row when a receipt is sent; the document acted on (the
-- invoice FOR NO KEY UPDATE, so two notes on one invoice run one after the
-- other; trade-ins in id order); the shop's IMEI lock when devices come in;
-- the devices in id order; the levels; the averages; the shift (FOR SHARE
-- to take money in, FOR NO KEY UPDATE to take cash out of its drawer); the
-- customer's row; the day's numbers; the counters, last.

-- ---------------------------------------------------------------------------
-- Shared readers and helpers
-- ---------------------------------------------------------------------------

-- A required array of p_min to p_max items.
create function private.read_items(p jsonb, p_key text, p_min int, p_max int) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    perform private.invalid(p_key, 'required');
  end if;
  if jsonb_typeof(v) <> 'array' then
    perform private.invalid(p_key, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v) < p_min then
    perform private.invalid(p_key, 'min_items', to_jsonb(p_min));
  end if;
  if jsonb_array_length(v) > p_max then
    perform private.invalid(p_key, 'max_items', to_jsonb(p_max));
  end if;
  return v;
end
$$;

-- What a credit note says when the return names no reason of its own.
create function private.return_reason_text(p_reason text) returns text
language sql immutable set search_path = ''
as $$
  select case p_reason
    when 'customer_return' then 'مرتجع بطلب العميل'
    when 'defective' then 'مرتجع لعيب في المنتج'
    when 'withdrawal' then 'عدول العميل عن الشراء'
    when 'exchange' then 'استبدال بصنف آخر'
  end
$$;

-- The branch's issuing unit, ready to issue (1.10): a VAT-registered shop
-- issues from a unit that signs (or the demo's simulated one), with its
-- profile complete.
create function private.issuing_unit_ready(p_shop uuid, p_branch uuid, p_vat boolean) returns app.issuing_units
language plpgsql security definer set search_path = ''
as $$
declare
  v_unit app.issuing_units;
  v_profile jsonb;
begin
  select * into v_unit from app.issuing_units x where x.branch_id = p_branch and x.shop_id = p_shop;
  if p_vat then
    if v_unit.egs_status is distinct from 'active' and v_unit.egs_status is distinct from 'simulated' then
      perform private.raise('issuing_unit_not_ready', jsonb_build_object(
        'branch', v_unit.code, 'egs_status', v_unit.egs_status));
    end if;
    v_profile := private.shop_profile(p_shop);
    if not (v_profile ->> 'complete')::boolean then
      perform private.raise('shop_profile_incomplete', jsonb_build_object('missing', v_profile -> 'missing'));
    end if;
  end if;
  return v_unit;
end
$$;

-- A note (381, 383) on invoice i, issued now by p_branch: its header, as
-- the invoice names its buyer and its VAT; the money and the number are
-- the caller's (private.set_totals, private.next_document_no).
create function private.note_header(
  s app.shops, p_branch uuid, i app.tax_documents, p_type int, p_reason_code text, p_reason_text text,
  p_incl boolean, p_customer uuid, p_shift uuid, p_member uuid, p_at timestamptz)
returns app.tax_documents
language plpgsql set search_path = ''
as $$
declare
  d app.tax_documents;
begin
  d.id := gen_random_uuid();
  d.shop_id := s.id;
  d.branch_id := p_branch;
  d.type_code := p_type;
  d.subtype := i.subtype;
  d.uuid := gen_random_uuid();
  d.issued_at := p_at;
  d.seller_snapshot := private.seller_snapshot(s, p_branch);
  d.buyer_snapshot := i.buyer_snapshot;
  d.billing_reference := private.billing_reference(i);
  d.reason_code := p_reason_code;
  d.reason_text := p_reason_text;
  d.prices_include_vat := p_incl;
  d.vat_registered := i.vat_registered;
  d.customer_id := p_customer;
  d.shift_id := p_shift;
  d.invoice_id := i.id;
  d.member_id := p_member;
  return d;
end
$$;

-- What is left of an invoice for notes: its amount with its debits, less
-- its credits.
create function private.invoice_left(p_invoice uuid) returns bigint
language sql stable security definer set search_path = ''
as $$
  select i.amount_due
         + coalesce((select sum(n.amount_due) from app.tax_documents n where n.invoice_id = i.id and n.type_code = 383), 0)
         - coalesce((select sum(n.amount_due) from app.tax_documents n where n.invoice_id = i.id and n.type_code = 381), 0)
    from app.tax_documents i
   where i.id = p_invoice
$$;

-- The invoice a note acts on: the shop's 388, locked (1.11) so two notes on
-- it run one after the other and the second sees what the first took. One
-- replaced by a reissued invoice takes no more notes.
create function private.note_invoice(p_shop uuid, p_id uuid, p_action text) returns app.tax_documents
language plpgsql security definer set search_path = ''
as $$
declare
  i app.tax_documents;
begin
  select * into i from app.tax_documents x where x.id = p_id and x.shop_id = p_shop and x.type_code = 388
     for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', p_id, 'field', 'document_id'));
  end if;
  if exists (select 1 from app.tax_documents r where r.replaces_document_id = i.id) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', p_action, 'entity', 'document', 'state', 'replaced'));
  end if;
  return i;
end
$$;

-- The card network of an invoice's sale (its latest card payment): what a
-- card refund that names none goes back through.
create function private.sale_card_network(p_invoice uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select p.card_network
    from app.tax_documents i
    join app.tax_documents x on x.sale_id = i.sale_id
    join app.payments p on p.document_id = x.id
   where i.id = p_invoice and p.tender = 'card'
   order by p.seq desc
   limit 1
$$;

-- Files for a document of M3 (a return's photos, a trade-in's): the
-- caller's own uploads (2.3, S3), filed under p_entity and not yet used by
-- another one (not_found). A trade-in's are its device's photos and the
-- seller's signature; a file kept as a document could be an image of an ID,
-- which is never kept (id_image_forbidden, invariant 15).
create function private.read_entity_files(p_shop uuid, p jsonb, p_key text, p_entity text) returns uuid[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(private.get_uuids(p, p_key, false, 10), '{}');
  v_bad uuid;
begin
  if p_entity = 'trade_in' and exists (
    select 1 from app.attachments a
     where a.id = any (v_ids) and a.shop_id = p_shop and a.kind not in ('photo', 'evidence', 'signature')) then
    perform private.raise('id_image_forbidden', jsonb_build_object('field', p_key));
  end if;
  select x.id into v_bad
    from unnest(v_ids) as x(id)
   where not exists (
     select 1 from app.attachments a
      where a.id = x.id and a.shop_id = p_shop and a.entity_type = p_entity and a.entity_id is null
        and a.kind in ('photo', 'evidence', 'signature') and a.created_by = private.ctx_member())
   limit 1;
  if v_bad is not null then
    perform private.raise('not_found', jsonb_build_object('entity', 'attachment', 'id', v_bad, 'field', p_key));
  end if;
  return v_ids;
end
$$;

-- PaymentInput (1.13, 1.12) at p_path, as M2 reads it, with M3's store
-- credit: the command checks it against the customer's balance. A trade-in
-- pays through trade_in_ids, not as a tender the client names; the online
-- tenders are the store's (M9) and tabby and tamara phase 6's.
create or replace function private.read_payment(p jsonb, p_path text) returns jsonb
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
  if v_tender in ('trade_in', 'online_card', 'cod', 'tabby', 'tamara') then
    perform private.raise('tender_not_allowed', jsonb_build_object('tender', v_tender, 'field', v_path || 'tender'));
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
    'reference', v_reference, 'card_network', v_network, 'path', v_path);
end
$$;

-- Payments as read, against a customer's store credit (1.11: under the
-- customer's lock): store_credit_insufficient.
create function private.check_store_credit(p_customer uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_spend bigint := (select coalesce(sum((x ->> 'amount')::bigint), 0)
                       from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
                      where x ->> 'tender' = 'store_credit');
  v_balance bigint;
begin
  if v_spend = 0 then
    return;
  end if;
  v_balance := private.store_credit_balance(p_customer);
  if v_balance < v_spend then
    perform private.raise('store_credit_insufficient', jsonb_build_object('balance', v_balance));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- api.park_cart · command · idempotent (3.2), with M3's customer: the
-- shop's, not anonymized.
-- ---------------------------------------------------------------------------
create or replace function api.park_cart(p jsonb) returns jsonb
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
    perform private.command_customer(ctx.shop_id, v_customer, 'park_cart', false);
  end if;
  v_label := private.get_text(p, 'label', false, 120);
  v_note := private.get_text(p, 'note', false, 500);
  v_lines := private.cart_parse(p -> 'lines');
  perform private.cart_resolve(ctx.shop_id, ctx.branch_id, v_lines, false,
                               (select s.vat_registered from app.shops s where s.id = ctx.shop_id));

  insert into app.parked_carts (id, shop_id, branch_id, lines, label, note, member_id, customer_id)
  values (
    v_id, ctx.shop_id, ctx.branch_id,
    (select jsonb_agg(jsonb_strip_nulls(l - 'line_no') order by (l ->> 'line_no')::int) from jsonb_array_elements(v_lines) l),
    v_label, v_note, ctx.member_id, v_customer);

  return private.finish_command(
    ctx,
    jsonb_build_object('parked_cart_id', v_id),
    jsonb_build_object(
      'entity_type', 'parked_cart', 'entity_id', v_id, 'summary', 'park_cart',
      'after', jsonb_build_object('lines', jsonb_array_length(v_lines), 'label', v_label,
                                  'customer', v_customer is not null))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.complete_sale · command · idempotent (3.2, 3.1), M2's with M3's parts:
-- the customer (the invoice's, its warranties', the receipt's number),
-- store credit as a tender (spent under the customer's lock), and
-- trade-ins (trade_in_ids): each one's offer pays the sale in the order
-- named, up to what is due; the rest is the seller's, in cash from the
-- shift's drawer or as store credit (trade_in_surplus). The trade-ins are
-- completed with the sale, and their devices come into stock.
--
-- Locks (1.11): the approver; the shop's row; the subscription row when a
-- receipt is asked for; the parked cart; the trade-ins in id order; the
-- IMEI lock; the devices of the cart and of the trade-ins, by id; the new
-- devices picked by variant (SKIP LOCKED); the levels; the averages; the
-- shift (FOR SHARE, or FOR NO KEY UPDATE when cash leaves the drawer); the
-- customer; the day's numbers; the invoice's number, then the purchase
-- vouchers'.
-- ---------------------------------------------------------------------------
create or replace function api.complete_sale(p jsonb) returns jsonb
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
  v_customer_id uuid;
  v_customer app.customers;
  v_trade_ids uuid[];
  v_trades jsonb := '{}'::jsonb;
  v_trade_total bigint := 0;
  v_applied bigint := 0;
  v_rest bigint;
  v_part bigint;
  v_surplus bigint := 0;
  v_surplus_mode text;
  v_surplus_cash bigint := 0;
  v_doc_discount jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_trade_payments jsonb := '[]'::jsonb;
  v_all_payments jsonb;
  v_paid bigint;
  v_credit bigint;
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
  v_receipt boolean;
  v_queued boolean := false;
  v_message uuid;
  v_pv text;
  v_sale uuid := gen_random_uuid();
  v_doc uuid := gen_random_uuid();
  r app.registers;
  u app.device_units;
  t app.trade_ins;
  d app.tax_documents;
  k record;
  x jsonb;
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
    -- The receipt (1.9): its credit is spent under the subscription row's
    -- lock, after the shop's row, as send_receipt spends it.
    v_receipt := coalesce(jsonb_typeof(p -> 'send_receipt'), 'null') <> 'null';
    if v_receipt then
      perform private.check_fields(p -> 'send_receipt', array['channel'], 'send_receipt.');
      perform private.get_enum(p -> 'send_receipt', 'channel', true, array['whatsapp'], 'send_receipt.');
      perform 1 from app.shop_subscription s where s.shop_id = ctx.shop_id for no key update;
    end if;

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

    -- The customer (M3): the shop's, not anonymized. Coupons and points
    -- arrive with M10: no coupon is the shop's, and no customer has points.
    v_customer_id := private.get_uuid(p, 'customer_id', false);
    if v_customer_id is not null then
      perform private.require_feature('customers');
      v_customer := private.command_customer(ctx.shop_id, v_customer_id, 'complete_sale', false);
    end if;
    v_text := private.get_text(p, 'coupon_code', false, 40);
    if v_text is not null then
      perform private.require_feature('promotions');
      perform private.raise('coupon_invalid', jsonb_build_object('code', v_text, 'reason', 'not_found'));
    end if;
    if private.get_int(p, 'redeem_points', false, 1, 100000000) is not null then
      perform private.require_feature('loyalty');
      if v_customer_id is null then
        perform private.raise('customer_required', jsonb_build_object('field', 'redeem_points'));
      end if;
      perform private.raise('points_insufficient', jsonb_build_object('balance', 0, 'field', 'redeem_points'));
    end if;
    -- Trade-ins (M3): the customer's, assessed, in this branch; locked below.
    v_trade_ids := coalesce(private.get_uuids(p, 'trade_in_ids', false, 10), '{}');
    if cardinality(v_trade_ids) > 0 then
      perform private.require_feature('trade_in');
      if v_customer_id is null then
        perform private.raise('customer_required', jsonb_build_object('field', 'trade_in_ids'));
      end if;
    end if;
    v_surplus_mode := private.get_enum(p, 'trade_in_surplus', false, array['cash', 'store_credit']);
    v_doc_discount := private.read_line_discount(p, 'doc_discount');

    -- Payments (1.12). Store credit is the customer's.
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
    select coalesce(sum((x2 ->> 'amount')::bigint), 0),
           coalesce(sum((x2 ->> 'amount')::bigint) filter (where x2 ->> 'tender' = 'store_credit'), 0)
      into v_paid, v_credit
      from jsonb_array_elements(v_payments) x2;
    if v_credit > 0 then
      perform private.require_feature('customers');
      if v_customer_id is null then
        perform private.raise('customer_required', jsonb_build_object('field', (
          select (x2 ->> 'path') || 'tender' from jsonb_array_elements(v_payments) x2
           where x2 ->> 'tender' = 'store_credit' limit 1)));
      end if;
    end if;

    -- The invoice (1.10): a standard one for a business, with its details;
    -- with the shop's default setting it also needs a customer.
    v_invoice := private.require_object(p -> 'invoice', 'invoice');
    perform private.check_fields(v_invoice, array['subtype', 'buyer'], 'invoice.');
    v_subtype := private.get_enum(v_invoice, 'subtype', true, array['simplified', 'standard'], 'invoice.');
    if v_subtype = 'standard' then
      if v_customer_id is null
         and coalesce((private.shop_setting(ctx.shop_id, 'sales', 'require_customer_for_standard'))::boolean, true) then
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

    -- The trade-ins, locked in id order (1.11): assessed, of this branch and
    -- this customer. Their offers pay, within the accepter's limit.
    foreach v_id in array array(select z from unnest(v_trade_ids) z order by z) loop
      select * into t from app.trade_ins x where x.id = v_id and x.shop_id = ctx.shop_id for no key update;
      if not found or t.branch_id <> v_branch then
        perform private.raise('not_found', jsonb_build_object('entity', 'trade_in', 'id', v_id, 'field', 'trade_in_ids'));
      end if;
      if t.status <> 'assessed' then
        perform private.raise('state_conflict', jsonb_build_object(
          'action', 'complete_sale', 'entity', 'trade_in', 'state', t.status));
      end if;
      if t.seller_customer_id <> v_customer_id then
        perform private.invalid('trade_in_ids', 'mismatch');
      end if;
      v_trade_total := v_trade_total + t.offer;
    end loop;
    if cardinality(v_trade_ids) > 0 then
      perform private.require_perm('trade_in.accept', v_trade_total, p -> 'approval');
      -- Their devices come in: the IMEI lock, then each one's device, the
      -- shop's own sold one with its codes (3.9) or none.
      perform private.lock_imeis(ctx.shop_id);
      for t in select * from app.trade_ins x where x.id = any (v_trade_ids) order by x.id loop
        u := private.trade_in_unit(t);
        v_trades := v_trades || jsonb_build_object(t.id::text, jsonb_build_object(
          'unit_id', u.id, 'variant_id', t.variant_id, 'offer', t.offer));
      end loop;
    end if;

    -- The cart. The devices it names and the trade-ins' own, locked in id
    -- order, then checked.
    v_parsed := private.cart_parse(p -> 'lines');
    select coalesce(array_agg((e.value ->> 'unit_id')::uuid order by (e.value ->> 'unit_id')::uuid), '{}')
      into v_named
      from jsonb_array_elements(v_parsed) e
     where e.value ->> 'unit_id' is not null;
    perform 1 from app.device_units x
     where x.shop_id = ctx.shop_id
       and (x.id = any (v_named)
            or x.id in (select (e.value ->> 'unit_id')::uuid from jsonb_each(v_trades) e where e.value ->> 'unit_id' is not null))
     order by x.id
       for no key update;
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

    -- The trade-ins pay first, in the order named, up to what is due; what
    -- is left of their value is the seller's (contracts complete_sale, 5).
    v_applied := least(v_trade_total, v_due);
    v_surplus := v_trade_total - v_applied;
    if v_surplus > 0 and v_surplus_mode is null then
      perform private.invalid('trade_in_surplus', 'required');
    end if;
    if v_paid + v_applied <> v_due then
      perform private.raise('payments_mismatch', jsonb_build_object('remaining', v_due - v_applied - v_paid));
    end if;
    v_rest := v_applied;
    for i in 1 .. cardinality(v_trade_ids) loop
      x := v_trades -> (v_trade_ids[i])::text;
      v_part := least((x ->> 'offer')::bigint, v_rest);
      v_rest := v_rest - v_part;
      v_trades := jsonb_set(v_trades, array[(v_trade_ids[i])::text],
                            x || jsonb_build_object('applied', v_part, 'surplus', (x ->> 'offer')::bigint - v_part));
      if v_part > 0 then
        v_trade_payments := v_trade_payments || jsonb_build_array(jsonb_build_object(
          'tender', 'trade_in', 'amount', v_part, 'trade_in_id', v_trade_ids[i]));
      end if;
    end loop;
    if v_surplus_mode = 'cash' then
      v_surplus_cash := v_surplus;
    end if;

    -- The shift: the drawer's, open (3.4). Every in-store sale needs one,
    -- whatever the tender (invariant 6).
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

    -- Locks (1.11): levels (the cart's and the trade-ins' devices'),
    -- averages, then the shift, checked again; then the customer.
    perform private.lock_levels(ctx.shop_id, (
      select coalesce(jsonb_agg(z.pair), '[]'::jsonb)
        from (select jsonb_build_object('variant_id', l ->> 'variant_id', 'branch_id', v_branch) as pair
                from jsonb_array_elements(v_lines) l
               where l ->> 'tracking' <> 'none'
              union all
              select jsonb_build_object('variant_id', e.value ->> 'variant_id', 'branch_id', v_branch)
                from jsonb_each(v_trades) e) z));
    v_costs := private.lock_costs(array(
      select distinct (l ->> 'variant_id')::uuid
        from jsonb_array_elements(v_lines) l
       where l ->> 'tracking' = 'quantity' or l ->> 'condition' = 'new'));
    if v_surplus_cash > 0 then
      select * into v_shift from app.shifts x where x.id = v_shift.id for no key update;
    else
      select * into v_shift from app.shifts x where x.id = v_shift.id for share;
    end if;
    if v_shift.status = 'closed' then
      perform private.raise('shift_closed', jsonb_build_object('shift_id', v_shift.id));
    end if;
    if v_shift.status <> 'open' then
      perform private.raise('shift_counted', jsonb_build_object('shift_id', v_shift.id));
    end if;
    perform private.check_drawer(ctx.shop_id, v_shift.id, v_surplus_cash);
    if v_customer_id is not null then
      v_customer := private.command_customer(ctx.shop_id, v_customer_id, 'complete_sale', true);
      perform private.check_store_credit(v_customer_id, v_payments);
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
    for k in select z.key, z.value::bigint as delta from jsonb_each_text(v_pool) z order by z.key loop
      perform private.pool_adjust(k.key::uuid, k.delta);
    end loop;

    -- The day's numbers (1.14), then the number, last.
    v_all_payments := v_trade_payments || v_payments;
    v_by_tender := private.tender_totals(v_all_payments, 1);
    perform private.add_daily_stats(
      ctx.shop_id, v_branch, (v_now at time zone v_shop.timezone)::date, 1, v_due, (v_totals ->> 'net_total')::bigint,
      (v_totals ->> 'vat_total')::bigint, (v_totals ->> 'discount_total')::bigint, 0, 0, v_by_tender, v_now);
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
    d := private.set_totals(d, v_totals, v_priced -> 'categories');
    d.payment_means := private.payment_means(array(select z ->> 'tender' from jsonb_array_elements(v_all_payments) z));
    d.member_id := ctx.member_id;
    d.customer_id := v_customer_id;
    d.shift_id := v_shift.id;
    v_doc_lines := (
      select jsonb_agg(pl || jsonb_build_object(
               'id', l ->> 'line_id', 'shop_id', ctx.shop_id, 'branch_id', v_branch, 'document_id', v_doc,
               'discount_reason', case when (pl ->> 'line_discount')::bigint > 0 then pl ->> 'discount_reason' end)
             order by (pl ->> 'line_no')::int)
        from jsonb_array_elements(v_priced -> 'lines') pl
        join jsonb_array_elements(v_lines) l on (l ->> 'line_no')::int = (pl ->> 'line_no')::int);

    insert into app.sales (id, shop_id, branch_id, channel, register_id, shift_id, member_id, parked_cart_id, completed_at)
    values (v_sale, ctx.shop_id, v_branch, 'pos', r.id, v_shift.id, ctx.member_id, v_parked, v_now);
    d := private.issue_tax_document(d, v_doc_lines, v_unit);
    insert into app.line_costs (line_id, shop_id, branch_id, unit_cost, cost)
    select (l ->> 'line_id')::uuid, ctx.shop_id, v_branch, (v_line_costs ->> (l ->> 'line_id'))::bigint,
           (v_line_costs ->> (l ->> 'line_id'))::bigint * (l ->> 'qty')::bigint
      from jsonb_array_elements(v_lines) l;
    insert into app.unit_sales (shop_id, branch_id, unit_id, sale_id, line_id, sold_at)
    select ctx.shop_id, v_branch, (l ->> 'unit_id')::uuid, v_sale, (l ->> 'line_id')::uuid, v_now
      from jsonb_array_elements(v_lines) l
     where l ->> 'unit_id' is not null;
    -- The shop's warranty from today (the delivery), and the supplier's.
    insert into app.warranties (
      shop_id, branch_id, unit_id, line_id, document_id, document_no, customer_id, delivered_at, customer_until,
      supplier_until)
    select ctx.shop_id, v_branch, du.id, (l ->> 'line_id')::uuid, v_doc, v_no, v_customer_id, v_now,
           private.warranty_until(ctx.shop_id, pr.warranty_months, du.condition, v_now), du.supplier_warranty_until
      from jsonb_array_elements(v_lines) l
      join app.device_units du on du.id = (l ->> 'unit_id')::uuid
      join app.variants v on v.id = du.variant_id
      join app.products pr on pr.id = v.product_id;
    perform private.write_payments(d, 'in', v_all_payments, v_shift.id, null, ctx.member_id, v_now);

    -- The trade-ins: their devices in, their numbers (purchase vouchers,
    -- not tax documents), and what is left of each one paid to the seller.
    for t in select * from app.trade_ins z where z.id = any (v_trade_ids) order by z.id loop
      x := v_trades -> t.id::text;
      if x ->> 'unit_id' is not null then
        select * into u from app.device_units z where z.id = (x ->> 'unit_id')::uuid;
        if u.status <> 'sold' then
          perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
        end if;
      end if;
      u := private.trade_in_receive(t, (x ->> 'unit_id')::uuid, t.offer, ctx.member_id, v_now);
      v_pv := private.next_m3_no(ctx.shop_id, 'purchase_voucher');
      update app.trade_ins z
         set status = 'completed', agreed_price = t.offer, payout_method = 'sale', sale_id = v_sale,
             shift_id = v_shift.id, purchase_no = v_pv, unit_id = u.id, completed_by = ctx.member_id,
             completed_at = v_now, version = z.version + 1
       where z.id = t.id;
      if (x ->> 'surplus')::bigint > 0 and v_surplus_mode = 'cash' then
        insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, member_id, at, trade_in_id)
        values (ctx.shop_id, v_branch, v_shift.id, 'trade_in_payout', 'out', (x ->> 'surplus')::bigint,
                'فائض استبدال ' || v_pv || ' في الفاتورة ' || v_no, ctx.member_id, v_now, t.id);
      elsif (x ->> 'surplus')::bigint > 0 then
        insert into app.store_credit_ledger (shop_id, branch_id, customer_id, delta, reason, trade_in_id, member_id, at)
        values (ctx.shop_id, v_branch, t.seller_customer_id, (x ->> 'surplus')::bigint, 'trade_in_surplus', t.id,
                ctx.member_id, v_now);
      end if;
    end loop;

    if v_customer_id is not null then
      update app.customers c set last_visit_at = v_now where c.id = v_customer_id;
    end if;
    if v_parked is not null then
      delete from app.parked_carts c where c.id = v_parked;
    end if;

    -- The receipt to the customer's number (1.9): a service message, sent
    -- unless they withdrew their consent to service messages by WhatsApp,
    -- or the shop cannot send it now. Not sending it does not fail the sale.
    if v_receipt and v_customer.phone is not null and private.entitled(ctx.shop_id, 'messages')
       and private.has_perm_in(ctx.shop_id, 'messages.send')
       and private.consent_in_force(v_customer_id, 'whatsapp', 'service_updates') is distinct from false
       and (select coalesce(sum(l.delta), 0) from app.message_credit_ledger l where l.shop_id = ctx.shop_id) >= 1 then
      v_message := gen_random_uuid();
      insert into app.messages (id, shop_id, branch_id, channel, kind, template, to_phone, params, document_id, status, member_id)
      values (v_message, ctx.shop_id, v_branch, 'whatsapp', 'utility', 'receipt', v_customer.phone,
              jsonb_build_object('document_no', v_no, 'amount_due', v_due), v_doc, 'queued', ctx.member_id);
      insert into app.message_credit_ledger (shop_id, delta, reason, ref_type, ref_id)
      values (ctx.shop_id, -1, 'send', 'message', v_message);
      insert into app.outbox (shop_id, kind, payload)
      values (ctx.shop_id, 'receipt_message', jsonb_build_object('message_id', v_message));
      v_queued := true;
    end if;

    return private.finish_command(
      ctx,
      jsonb_build_object(
        'sale_id', v_sale,
        'document', private.document_summary(d),
        'lines', v_priced -> 'lines',
        'change', (select coalesce(sum((z ->> 'change')::bigint), 0) from jsonb_array_elements(v_payments) z
                    where z ->> 'tender' = 'cash'),
        'receipt_queued', v_queued)
      || case when cardinality(v_trade_ids) > 0 then jsonb_build_object('trade_in_surplus_paid', v_surplus)
              else '{}'::jsonb end,
      jsonb_build_object(
        'entity_type', 'sale', 'entity_id', v_sale, 'summary', 'complete_sale',
        'reason', coalesce(d.doc_discount_reason, (
          select l ->> 'discount_reason' from jsonb_array_elements(v_doc_lines) l
           where l ->> 'discount_reason' is not null order by (l ->> 'line_no')::int limit 1)),
        'after', jsonb_build_object(
          'document_no', v_no, 'amount_due', v_due, 'discount_total', d.discount_total,
          'lines', jsonb_array_length(v_lines), 'tenders', v_by_tender, 'shift_id', v_shift.id,
          'customer_id', v_customer_id, 'trade_ins', cardinality(v_trade_ids), 'trade_in_surplus', v_surplus))
    );
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- api.send_receipt · command · idempotent. A service message: one credit,
-- spent under the subscription row's lock. The number is the customer's
-- unless another is given; a customer who withdrew their consent to service
-- messages by WhatsApp gets none (consent_missing). Only a document the
-- caller may read, as get_document: sales.view_all, or pos.sell for a
-- document of a shift not closed (private.document_visible).
-- ---------------------------------------------------------------------------
create or replace function api.send_receipt(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_doc uuid;
  v_phone text;
  v_customer app.customers;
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
          or (private.has_perm_in(ctx.shop_id, 'pos.sell') and private.document_visible(false, d.shift_id))) then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', v_doc));
  end if;
  ctx.branch_id := d.branch_id;
  if d.customer_id is not null then
    select * into v_customer from app.customers c where c.id = d.customer_id;
  end if;
  if v_phone is null then
    v_phone := v_customer.phone;
  end if;
  if v_phone is null then
    perform private.invalid('phone', 'required');
  end if;
  if v_phone = v_customer.phone
     and private.consent_in_force(v_customer.id, 'whatsapp', 'service_updates') is not distinct from false then
    perform private.raise('consent_missing', jsonb_build_object('purpose', 'service_updates', 'channel', 'whatsapp'));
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
      'after', jsonb_build_object('document_no', d.document_no, 'channel', 'whatsapp',
                                  'to_customer', v_phone is not distinct from v_customer.phone))
  );
end
$$;
