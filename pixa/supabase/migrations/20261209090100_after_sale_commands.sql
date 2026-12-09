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
-- Arabic folding for search (#156, «ما وجدته» 6). Text as it is searched,
-- the way the browser's lists fold it: no tatweel (U+0640) and no harakat
-- (U+064B to U+065F, U+0670); أ إ آ ٱ as ا, ى as ي, ة as ه, ؤ as و, ئ as ي;
-- Arabic-Indic and Persian digits as 0 to 9; Latin letters in lower case.
-- Both sides of a search are folded: «ايفون» finds «آيفون», «احمد» «أحمد».
-- No index uses it: at a shop's scale a scan is fast; phase 5 may want an
-- expression index or pg_trgm.
-- ---------------------------------------------------------------------------
create function private.fold_ar(p text) returns text
language sql immutable parallel safe set search_path = ''
as $$
  select lower(translate(
    regexp_replace(p, '[ـً-ٰٟ]', '', 'g'),
    U&'\0623\0625\0622\0671\0649\0629\0624\0626\0660\0661\0662\0663\0664\0665\0666\0667\0668\0669\06F0\06F1\06F2\06F3\06F4\06F5\06F6\06F7\06F8\06F9',
    U&'\0627\0627\0627\0627\064A\0647\0648\064A01234567890123456789'))
$$;

-- A phone as it is searched: its digits once folded, without the country
-- code or the leading zero. +966551234567 is 551234567, and so are
-- «0551234567», «551234567» and «٠٥٥١٢٣٤٥٦٧».
create function private.phone_key(p text) returns text
language sql immutable parallel safe set search_path = ''
as $$
  select regexp_replace(regexp_replace(private.fold_ar(p), '[^0-9]', '', 'g'), '^(00966|966|0)', '')
$$;

-- A phone typed in Arabic-Indic digits, or after 00966, is the same phone:
-- every phone is stored in one form (+9665XXXXXXXX), as M0 stores it,
-- folded first.
create or replace function private.normalize_phone(p_value text, p_field text default 'phone') returns text
language plpgsql immutable set search_path = ''
as $$
declare
  t text;
begin
  if p_value is null then return null; end if;
  t := regexp_replace(private.fold_ar(p_value), '[\s-]', '', 'g');
  if t ~ '^\+9665[0-9]{8}$' then return t; end if;
  if t ~ '^009665[0-9]{8}$' then return '+' || substr(t, 3); end if;
  if t ~ '^9665[0-9]{8}$' then return '+' || t; end if;
  if t ~ '^05[0-9]{8}$' then return '+966' || substr(t, 2); end if;
  if t ~ '^5[0-9]{8}$' then return '+966' || t; end if;
  perform private.raise('phone_invalid', jsonb_build_object('field', p_field));
  return null;
end
$$;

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

-- ---------------------------------------------------------------------------
-- api.create_return · command · idempotent. A credit note (381) on an
-- invoice for the goods that come back, at the money of their lines (not
-- today's prices), refunded by the tenders that paid, each up to what it
-- took less what it gave back (private.refund_caps). Returns cross branches
-- (D32): the branch that takes the goods back issues the note, and its
-- stock, drawer and day take them. Allowed while the shop is read-only
-- (D17). Within the shop's window returns.create as the role holds it
-- (a cashier's needs an approval); after it, the owner, or an approval.
-- ---------------------------------------------------------------------------
create function api.create_return(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_detail text;
  v_now timestamptz := private.clock_now();
  v_shop app.shops;
  v_branch uuid;
  v_unit app.issuing_units;
  v_doc_id uuid;
  v_reason text;
  v_reason_text text;
  v_shift_id uuid;
  v_customer_id uuid;
  v_files uuid[];
  v_items jsonb;
  v_item jsonb;
  v_path text;
  v_req jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
  v_refunds jsonb;
  v_cash bigint;
  v_credit bigint;
  v_window jsonb;
  v_left jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_priced jsonb;
  v_total bigint;
  v_shift app.shifts;
  v_unit_ids uuid[] := '{}';
  v_moves jsonb := '[]'::jsonb;
  v_pool jsonb := '{}'::jsonb;
  v_line_costs jsonb := '[]'::jsonb;
  v_amount bigint;
  v_price bigint;
  v_cost bigint;
  v_qty int;
  v_to text;
  v_no text;
  v_icv bigint;
  v_note uuid := gen_random_uuid();
  i app.tax_documents;
  d app.tax_documents;
  u app.device_units;
  x jsonb;
  y jsonb;
  k record;
  n int;
begin
  perform private.lock_approver(p);
  begin
    ctx := private.begin_command('create_return', p);
    if ctx.replay is not null then
      return ctx.replay;
    end if;
    perform private.require_writable();
    perform private.require_feature_ever('returns');
    perform private.require_any_perm(array['returns.create']);
    perform private.check_fields(p, array[
      'document_id', 'lines', 'refunds', 'reason', 'reason_text', 'shift_id', 'approval', 'customer_id',
      'attachment_ids']);
    v_branch := private.require_branch(ctx.branch_id);
    v_doc_id := private.get_uuid(p, 'document_id', true);
    v_reason := private.get_enum(p, 'reason', true, array['customer_return', 'defective', 'withdrawal', 'exchange', 'other']);
    v_reason_text := private.get_text(p, 'reason_text', false, 500);
    if v_reason = 'other' and v_reason_text is null then
      perform private.raise('reason_required', jsonb_build_object('field', 'reason_text'));
    end if;
    v_reason_text := coalesce(v_reason_text, private.return_reason_text(v_reason));
    v_shift_id := private.get_uuid(p, 'shift_id', false);
    v_customer_id := private.get_uuid(p, 'customer_id', false);
    v_items := private.read_items(p, 'lines', 1, 100);
    for n in 0 .. jsonb_array_length(v_items) - 1 loop
      v_path := 'lines[' || n || '].';
      v_item := private.require_object(v_items -> n, 'lines[' || n || ']');
      perform private.check_fields(v_item, array['line_id', 'qty', 'imei', 'disposition'], v_path);
      x := jsonb_build_object(
        'line_id', private.get_uuid(v_item, 'line_id', true, v_path),
        'qty', private.get_int(v_item, 'qty', true, 1, 100000, v_path),
        'imei', private.get_text(v_item, 'imei', false, 64, v_path),
        'disposition', private.get_enum(v_item, 'disposition', true, array['restock', 'restock_as_used', 'faulty'], v_path),
        'path', v_path);
      if (x ->> 'line_id')::uuid = any (v_seen) then
        perform private.invalid(v_path || 'line_id', 'duplicate');
      end if;
      v_seen := v_seen || (x ->> 'line_id')::uuid;
      v_req := v_req || jsonb_build_array(x);
    end loop;
    v_refunds := private.read_refunds(p, 'refunds');
    select coalesce(sum((r ->> 'amount')::bigint) filter (where r ->> 'tender' = 'cash'), 0),
           coalesce(sum((r ->> 'amount')::bigint) filter (where r ->> 'tender' = 'store_credit'), 0)
      into v_cash, v_credit
      from jsonb_array_elements(v_refunds) r;
    if v_cash > 0 and v_shift_id is null then
      perform private.raise('shift_required', jsonb_build_object('field', 'shift_id'));
    end if;
    v_files := private.read_entity_files(ctx.shop_id, p, 'attachment_ids', 'credit_note');

    -- The shop's row (1.11), then the invoice, locked: two notes on one
    -- invoice run one after the other, and the second sees the first.
    select * into v_shop from app.shops s where s.id = ctx.shop_id for key share;
    i := private.note_invoice(ctx.shop_id, v_doc_id, 'create_return');
    v_unit := private.issuing_unit_ready(ctx.shop_id, v_branch, i.vat_registered);

    -- The window (returns.return_window_days, in the shop's calendar).
    v_window := private.return_window(ctx.shop_id, i.sale_id);
    if (v_window ->> 'expired')::boolean and not ctx.is_owner then
      if coalesce(jsonb_typeof(p -> 'approval'), 'null') = 'null' then
        perform private.raise('return_window_expired', jsonb_build_object(
          'days', (v_window ->> 'days_since')::int, 'window', (v_window ->> 'window_days')::int));
      end if;
      perform private.verify_approval('returns.create', null, p -> 'approval', null);
    else
      perform private.require_perm('returns.create', null, p -> 'approval');
    end if;

    -- The customer: the invoice's; a walk-in sale's return may name one,
    -- for the store credit it gives.
    if v_customer_id is not null then
      perform private.require_feature_ever('customers');
      if i.customer_id is not null and i.customer_id <> v_customer_id then
        perform private.invalid('customer_id', 'mismatch');
      end if;
      perform private.command_customer(ctx.shop_id, v_customer_id, 'create_return', false);
    end if;
    v_customer_id := coalesce(i.customer_id, v_customer_id);
    if v_credit > 0 then
      perform private.require_feature_ever('customers');
      if v_customer_id is null then
        perform private.raise('customer_required', jsonb_build_object('field', (
          select (r ->> 'path') || 'tender' from jsonb_array_elements(v_refunds) r
           where r ->> 'tender' = 'store_credit' limit 1)));
      end if;
    end if;

    -- The lines, from what is left of each (private.invoice_lines_left): its
    -- quantity and its money, so the last units take what is left of it.
    select coalesce(jsonb_object_agg(l.line_id::text, to_jsonb(l)), '{}'::jsonb) into v_left
      from private.invoice_lines_left(i.id) l;
    for n in 0 .. jsonb_array_length(v_req) - 1 loop
      x := v_req -> n;
      y := v_left -> (x ->> 'line_id');
      v_qty := (x ->> 'qty')::int;
      if y is null then
        perform private.raise('not_found', jsonb_build_object(
          'entity', 'document_line', 'id', x ->> 'line_id', 'field', (x ->> 'path') || 'line_id'));
      end if;
      if v_qty > (y ->> 'returnable_qty')::int then
        perform private.raise('return_qty_exceeds', jsonb_build_object(
          'line_id', x ->> 'line_id', 'returnable', (y ->> 'returnable_qty')::int, 'field', (x ->> 'path') || 'qty'));
      end if;
      if y ->> 'unit_id' is not null then
        select * into u from app.device_units z where z.id = (y ->> 'unit_id')::uuid;
        if x ->> 'imei' is not null and (x ->> 'imei') is distinct from u.imei1 and (x ->> 'imei') is distinct from u.imei2
           and upper(x ->> 'imei') is distinct from upper(u.serial_no) then
          perform private.raise('imei_mismatch', jsonb_build_object('field', (x ->> 'path') || 'imei'));
        end if;
        v_unit_ids := v_unit_ids || u.id;
      elsif x ->> 'imei' is not null then
        perform private.invalid((x ->> 'path') || 'imei', 'unexpected');
      end if;
      if x ->> 'disposition' = 'restock_as_used' and y ->> 'tracking' <> 'serialized' then
        perform private.invalid((x ->> 'path') || 'disposition', 'unexpected');
      end if;
      v_amount := private.return_amount(
        i.prices_include_vat, (y ->> 'vat_rate_bp')::int, (y ->> 'sold_qty')::int - (y ->> 'returned_qty')::int,
        (y ->> 'net_left')::bigint, (y ->> 'total_left')::bigint, v_qty);
      -- The line's price, and what its share of the money leaves of it as a
      -- discount: the note's line is the invoice's, less what was taken off.
      v_price := greatest((y ->> 'unit_price')::bigint, ceil(v_amount::numeric / v_qty)::bigint);
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'line_id', gen_random_uuid(), 'variant_id', y -> 'variant_id', 'unit_id', y -> 'unit_id',
        'description', y -> 'description', 'original_line_id', y -> 'line_id', 'disposition', x -> 'disposition',
        'tracking', y -> 'tracking', 'unit_price', v_price, 'qty', v_qty, 'line_discount', v_price * v_qty - v_amount,
        'tax_category', y -> 'tax_category', 'vat_rate_bp', (y ->> 'vat_rate_bp')::int));
    end loop;
    v_priced := private.price_note(v_lines, i.prices_include_vat);
    v_total := (v_priced -> 'totals' ->> 'amount_due')::bigint;
    if v_total > greatest(private.invoice_left(i.id), 0) then
      perform private.raise('credit_exceeds_original', jsonb_build_object(
        'remaining', greatest(private.invoice_left(i.id), 0)));
    end if;
    perform private.check_refunds(v_refunds, private.refund_caps(i.id), v_total);

    -- Locks (1.11): the devices in id order, the levels the goods come back
    -- to and their averages, the shift (its drawer, when cash leaves it),
    -- the customer whose credit grows.
    perform 1 from app.device_units z where z.id = any (v_unit_ids) order by z.id for no key update;
    perform private.lock_levels(ctx.shop_id, (
      select coalesce(jsonb_agg(jsonb_build_object('variant_id', l ->> 'variant_id', 'branch_id', v_branch)), '[]'::jsonb)
        from jsonb_array_elements(v_lines) l
       where l ->> 'tracking' <> 'none'));
    perform private.lock_costs(array(
      select distinct (l ->> 'variant_id')::uuid from jsonb_array_elements(v_lines) l where l ->> 'tracking' <> 'none'));
    v_shift := private.note_shift(ctx.shop_id, v_branch, v_shift_id, v_cash > 0);
    perform private.check_drawer(ctx.shop_id, v_shift.id, v_cash);
    if v_credit > 0 then
      perform private.command_customer(ctx.shop_id, v_customer_id, 'create_return', true);
    end if;

    -- The goods come back at the cost they were sold at (D9, the line's):
    -- a device still sold on this line, into stock or quarantine here; a
    -- new one back into the average, one restocked as used at its own cost.
    for y in select e.value from jsonb_array_elements(v_lines) e loop
      v_qty := (y ->> 'qty')::int;
      v_cost := coalesce((select c.unit_cost from app.line_costs c where c.line_id = (y ->> 'original_line_id')::uuid), 0);
      v_line_costs := v_line_costs || jsonb_build_array(jsonb_build_object(
        'line_id', y -> 'line_id', 'unit_cost', v_cost, 'cost', v_cost * v_qty));
      if y ->> 'tracking' = 'serialized' then
        select * into u from app.device_units z where z.id = (y ->> 'unit_id')::uuid;
        if u.status <> 'sold' or not exists (
          select 1 from app.unit_sales s
           where s.line_id = (y ->> 'original_line_id')::uuid and s.unit_id = u.id and s.returned_at is null) then
          perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
        end if;
        v_to := case when y ->> 'disposition' = 'faulty' then 'faulty' else 'in_stock' end;
        update app.device_units z
           set status = v_to, branch_id = v_branch,
               condition = case when y ->> 'disposition' = 'restock_as_used' and z.condition in ('new', 'open_box')
                                then 'used' else z.condition end,
               version = z.version + 1, updated_at = v_now
         where z.id = u.id;
        v_moves := v_moves || private.unit_moves(u, v_to, v_branch, 'return', v_cost, (y ->> 'line_id')::uuid);
        insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id)
        values (ctx.shop_id, u.id, 'returned', u.status, v_to, v_branch, 'credit_note', v_note, ctx.member_id);
        if y ->> 'disposition' = 'restock_as_used' and u.condition in ('new', 'open_box') then
          update app.unit_costs c set specific_cost = v_cost where c.unit_id = u.id;
        elsif u.condition = 'new' then
          v_pool := v_pool || jsonb_build_object(u.variant_id::text, jsonb_build_object(
            'qty', coalesce((v_pool -> u.variant_id::text ->> 'qty')::bigint, 0) + 1,
            'cost', coalesce((v_pool -> u.variant_id::text ->> 'cost')::bigint, 0) + v_cost));
        end if;
      elsif y ->> 'tracking' = 'quantity' then
        v_moves := v_moves || jsonb_build_array(jsonb_build_object(
          'branch_id', v_branch, 'variant_id', y ->> 'variant_id',
          'bucket', case when y ->> 'disposition' = 'faulty' then 'faulty' else 'on_hand' end,
          'qty', v_qty, 'doc_line_id', y ->> 'line_id', 'reason', 'return', 'unit_cost', v_cost));
        v_pool := v_pool || jsonb_build_object(y ->> 'variant_id', jsonb_build_object(
          'qty', coalesce((v_pool -> (y ->> 'variant_id') ->> 'qty')::bigint, 0) + v_qty,
          'cost', coalesce((v_pool -> (y ->> 'variant_id') ->> 'cost')::bigint, 0) + v_cost * v_qty));
      end if;
    end loop;
    perform private.post_moves(ctx.shop_id, 'credit_note', v_note, v_moves);
    for k in select z.key, (z.value ->> 'qty')::bigint as qty, (z.value ->> 'cost')::numeric as cost
               from jsonb_each(v_pool) z order by z.key loop
      perform private.pool_receive(k.key::uuid, k.qty, k.cost);
    end loop;

    -- The day's numbers (1.14), then the number, last.
    perform private.add_daily_stats(
      ctx.shop_id, v_branch, (v_now at time zone v_shop.timezone)::date, 0, 0, 0, 0, 0, 1, v_total,
      private.tender_totals(v_refunds, -1), v_now);
    select z.document_no, z.icv into v_no, v_icv from private.next_document_no(ctx.shop_id, v_unit.id) z;

    -- The note, hashed as it is written (invariant 4).
    d := private.note_header(v_shop, v_branch, i, 381, v_reason, v_reason_text, i.prices_include_vat,
                             v_customer_id, v_shift.id, ctx.member_id, v_now);
    d.id := v_note;
    d.issuing_unit_id := v_unit.id;
    d.document_no := v_no;
    d.icv := v_icv;
    d := private.set_totals(d, v_priced -> 'totals', v_priced -> 'categories');
    d.payment_means := private.payment_means(array(select r ->> 'tender' from jsonb_array_elements(v_refunds) r));
    d := private.issue_tax_document(d, private.note_line_rows(d, v_priced -> 'lines'), v_unit);
    insert into app.line_costs (line_id, shop_id, branch_id, unit_cost, cost)
    select (c ->> 'line_id')::uuid, ctx.shop_id, v_branch, (c ->> 'unit_cost')::bigint, (c ->> 'cost')::bigint
      from jsonb_array_elements(v_line_costs) c;
    update app.unit_sales s set returned_at = v_now, ended_by = 'return', ended_document_id = v_note
     where s.unit_id = any (v_unit_ids) and s.returned_at is null;
    update app.warranties w set voided_at = v_now, void_reason = 'return'
     where w.unit_id = any (v_unit_ids) and w.voided_at is null;
    perform private.write_payments(d, 'out', v_refunds, v_shift.id, private.sale_card_network(i.id), ctx.member_id, v_now);
    update app.attachments a set entity_id = v_note, branch_id = v_branch where a.id = any (v_files);

    return private.finish_command(
      ctx,
      jsonb_build_object(
        'credit_note', private.document_summary(d),
        'refunded', v_total,
        'loyalty_reversed', 0,
        'units', private.units_json(ctx.shop_id, v_unit_ids, private.has_perm_in(ctx.shop_id, 'cost.view'))),
      jsonb_build_object(
        'entity_type', 'document', 'entity_id', v_note, 'summary', 'create_return', 'reason', v_reason_text,
        'after', jsonb_build_object(
          'document_no', v_no, 'invoice_no', i.document_no, 'amount_due', v_total, 'reason', v_reason,
          'lines', jsonb_array_length(v_lines), 'refunds', private.tender_totals(v_refunds, 1),
          'shift_id', v_shift.id, 'window_expired', (v_window ->> 'expired')::boolean))
    );
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- api.issue_credit_note · command · idempotent. A price correction after the
-- sale, no goods back: each line's amount (with VAT) taken off what is left
-- of it, refunded as create_return refunds. Priced with VAT, at the
-- original line's tax.
-- ---------------------------------------------------------------------------
create function api.issue_credit_note(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_shop app.shops;
  v_branch uuid;
  v_unit app.issuing_units;
  v_doc_id uuid;
  v_reason text;
  v_reason_text text;
  v_shift_id uuid;
  v_items jsonb;
  v_item jsonb;
  v_path text;
  v_seen uuid[] := '{}';
  v_req jsonb := '[]'::jsonb;
  v_refunds jsonb;
  v_cash bigint;
  v_credit bigint;
  v_left jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_priced jsonb;
  v_total bigint;
  v_shift app.shifts;
  v_no text;
  v_icv bigint;
  i app.tax_documents;
  d app.tax_documents;
  x jsonb;
  y jsonb;
  n int;
begin
  ctx := private.begin_command('issue_credit_note', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('returns');
  perform private.require_perm('invoices.adjust');
  perform private.check_fields(p, array['document_id', 'lines', 'reason_code', 'reason_text', 'refunds', 'shift_id']);
  v_branch := private.require_branch(ctx.branch_id);
  v_doc_id := private.get_uuid(p, 'document_id', true);
  v_reason := private.get_enum(p, 'reason_code', true, array['price_adjustment', 'discount_after_sale', 'other']);
  v_reason_text := private.get_text(p, 'reason_text', false, 500);
  if v_reason_text is null then
    perform private.raise('reason_required', jsonb_build_object('field', 'reason_text'));
  end if;
  v_shift_id := private.get_uuid(p, 'shift_id', false);
  v_items := private.read_items(p, 'lines', 1, 100);
  for n in 0 .. jsonb_array_length(v_items) - 1 loop
    v_path := 'lines[' || n || '].';
    v_item := private.require_object(v_items -> n, 'lines[' || n || ']');
    perform private.check_fields(v_item, array['line_id', 'amount'], v_path);
    x := jsonb_build_object(
      'line_id', private.get_uuid(v_item, 'line_id', true, v_path),
      'amount', private.get_int(v_item, 'amount', true, 1, 1000000000, v_path),
      'path', v_path);
    if (x ->> 'line_id')::uuid = any (v_seen) then
      perform private.invalid(v_path || 'line_id', 'duplicate');
    end if;
    v_seen := v_seen || (x ->> 'line_id')::uuid;
    v_req := v_req || jsonb_build_array(x);
  end loop;
  v_refunds := private.read_refunds(p, 'refunds');
  select coalesce(sum((r ->> 'amount')::bigint) filter (where r ->> 'tender' = 'cash'), 0),
         coalesce(sum((r ->> 'amount')::bigint) filter (where r ->> 'tender' = 'store_credit'), 0)
    into v_cash, v_credit
    from jsonb_array_elements(v_refunds) r;
  if v_cash > 0 and v_shift_id is null then
    perform private.raise('shift_required', jsonb_build_object('field', 'shift_id'));
  end if;

  select * into v_shop from app.shops s where s.id = ctx.shop_id for key share;
  i := private.note_invoice(ctx.shop_id, v_doc_id, 'issue_credit_note');
  v_unit := private.issuing_unit_ready(ctx.shop_id, v_branch, i.vat_registered);
  if v_credit > 0 then
    perform private.require_feature('customers');
    if i.customer_id is null then
      perform private.raise('customer_required', jsonb_build_object('field', (
        select (r ->> 'path') || 'tender' from jsonb_array_elements(v_refunds) r
         where r ->> 'tender' = 'store_credit' limit 1)));
    end if;
  end if;

  select coalesce(jsonb_object_agg(l.line_id::text, to_jsonb(l)), '{}'::jsonb) into v_left
    from private.invoice_lines_left(i.id) l;
  for n in 0 .. jsonb_array_length(v_req) - 1 loop
    x := v_req -> n;
    y := v_left -> (x ->> 'line_id');
    if y is null then
      perform private.raise('not_found', jsonb_build_object(
        'entity', 'document_line', 'id', x ->> 'line_id', 'field', (x ->> 'path') || 'line_id'));
    end if;
    if (x ->> 'amount')::bigint > greatest((y ->> 'total_left')::bigint, 0) then
      perform private.raise('credit_exceeds_original', jsonb_build_object(
        'remaining', greatest((y ->> 'total_left')::bigint, 0), 'field', (x ->> 'path') || 'amount'));
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'line_id', gen_random_uuid(), 'variant_id', y -> 'variant_id', 'unit_id', null,
      'description', y -> 'description', 'original_line_id', y -> 'line_id', 'disposition', null,
      'unit_price', (x ->> 'amount')::bigint, 'qty', 1, 'line_discount', 0,
      'tax_category', y -> 'tax_category', 'vat_rate_bp', (y ->> 'vat_rate_bp')::int));
  end loop;
  v_priced := private.price_note(v_lines, true);
  v_total := (v_priced -> 'totals' ->> 'amount_due')::bigint;
  if v_total > greatest(private.invoice_left(i.id), 0) then
    perform private.raise('credit_exceeds_original', jsonb_build_object(
      'remaining', greatest(private.invoice_left(i.id), 0)));
  end if;
  perform private.check_refunds(v_refunds, private.refund_caps(i.id), v_total);

  v_shift := private.note_shift(ctx.shop_id, v_branch, v_shift_id, v_cash > 0);
  perform private.check_drawer(ctx.shop_id, v_shift.id, v_cash);
  if v_credit > 0 then
    perform private.command_customer(ctx.shop_id, i.customer_id, 'issue_credit_note', true);
  end if;

  perform private.add_daily_stats(
    ctx.shop_id, v_branch, (v_now at time zone v_shop.timezone)::date, 0, 0, 0, 0, 0, 1, v_total,
    private.tender_totals(v_refunds, -1), v_now);
  select z.document_no, z.icv into v_no, v_icv from private.next_document_no(ctx.shop_id, v_unit.id) z;

  d := private.note_header(v_shop, v_branch, i, 381, v_reason, v_reason_text, true, i.customer_id, v_shift.id,
                           ctx.member_id, v_now);
  d.issuing_unit_id := v_unit.id;
  d.document_no := v_no;
  d.icv := v_icv;
  d := private.set_totals(d, v_priced -> 'totals', v_priced -> 'categories');
  d.payment_means := private.payment_means(array(select r ->> 'tender' from jsonb_array_elements(v_refunds) r));
  d := private.issue_tax_document(d, private.note_line_rows(d, v_priced -> 'lines'), v_unit);
  perform private.write_payments(d, 'out', v_refunds, v_shift.id, private.sale_card_network(i.id), ctx.member_id, v_now);

  return private.finish_command(
    ctx,
    jsonb_build_object('credit_note', private.document_summary(d)),
    jsonb_build_object(
      'entity_type', 'document', 'entity_id', d.id, 'summary', 'issue_credit_note', 'reason', v_reason_text,
      'after', jsonb_build_object(
        'document_no', v_no, 'invoice_no', i.document_no, 'amount_due', v_total, 'reason_code', v_reason,
        'lines', jsonb_array_length(v_lines), 'refunds', private.tender_totals(v_refunds, 1), 'shift_id', v_shift.id))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.issue_debit_note · command · idempotent. A debit note (383) for what an
-- invoice charged too little: on a line of it (at its tax) or a charge of
-- its own (the shop's standard rate, or none when the invoice carried no
-- VAT), with VAT, paid as a sale is paid (PaymentInput). Money taken in
-- goes through a shift, as a sale's; store credit alone needs none.
-- ---------------------------------------------------------------------------
create function api.issue_debit_note(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_shop app.shops;
  v_branch uuid;
  v_unit app.issuing_units;
  v_doc_id uuid;
  v_reason text;
  v_reason_text text;
  v_shift_id uuid;
  v_items jsonb;
  v_item jsonb;
  v_path text;
  v_req jsonb := '[]'::jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_paid bigint;
  v_credit bigint;
  v_drawer boolean;
  v_lines jsonb := '[]'::jsonb;
  v_priced jsonb;
  v_total bigint;
  v_shift app.shifts;
  v_no text;
  v_icv bigint;
  i app.tax_documents;
  d app.tax_documents;
  l app.tax_document_lines;
  x jsonb;
  n int;
begin
  ctx := private.begin_command('issue_debit_note', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('returns');
  perform private.require_perm('invoices.adjust');
  perform private.check_fields(p, array['document_id', 'lines', 'reason_code', 'reason_text', 'payments', 'shift_id']);
  v_branch := private.require_branch(ctx.branch_id);
  v_doc_id := private.get_uuid(p, 'document_id', true);
  v_reason := private.get_enum(p, 'reason_code', true, array['price_correction', 'additional_charge', 'other']);
  v_reason_text := private.get_text(p, 'reason_text', false, 500);
  if v_reason_text is null then
    perform private.raise('reason_required', jsonb_build_object('field', 'reason_text'));
  end if;
  v_shift_id := private.get_uuid(p, 'shift_id', false);
  v_items := private.read_items(p, 'lines', 1, 100);
  for n in 0 .. jsonb_array_length(v_items) - 1 loop
    v_path := 'lines[' || n || '].';
    v_item := private.require_object(v_items -> n, 'lines[' || n || ']');
    perform private.check_fields(v_item, array['line_id', 'description', 'amount'], v_path);
    v_req := v_req || jsonb_build_array(jsonb_build_object(
      'line_id', private.get_uuid(v_item, 'line_id', false, v_path),
      'description', private.get_text(v_item, 'description', true, 300, v_path),
      'amount', private.get_int(v_item, 'amount', true, 1, 1000000000, v_path),
      'path', v_path));
  end loop;
  v_items := private.read_items(p, 'payments', 1, 10);
  for n in 0 .. jsonb_array_length(v_items) - 1 loop
    v_payments := v_payments || jsonb_build_array(private.read_payment(v_items -> n, 'payments[' || n || ']'));
  end loop;
  select coalesce(sum((z ->> 'amount')::bigint), 0),
         coalesce(sum((z ->> 'amount')::bigint) filter (where z ->> 'tender' = 'store_credit'), 0),
         coalesce(bool_or(z ->> 'tender' <> 'store_credit'), false)
    into v_paid, v_credit, v_drawer
    from jsonb_array_elements(v_payments) z;
  if v_drawer and v_shift_id is null then
    perform private.raise('shift_required', jsonb_build_object('field', 'shift_id'));
  end if;

  select * into v_shop from app.shops s where s.id = ctx.shop_id for key share;
  i := private.note_invoice(ctx.shop_id, v_doc_id, 'issue_debit_note');
  v_unit := private.issuing_unit_ready(ctx.shop_id, v_branch, i.vat_registered);
  if v_credit > 0 then
    perform private.require_feature('customers');
    if i.customer_id is null then
      perform private.raise('customer_required', jsonb_build_object('field', (
        select (z ->> 'path') || 'tender' from jsonb_array_elements(v_payments) z
         where z ->> 'tender' = 'store_credit' limit 1)));
    end if;
  end if;

  for n in 0 .. jsonb_array_length(v_req) - 1 loop
    x := v_req -> n;
    if x ->> 'line_id' is not null then
      select * into l from app.tax_document_lines z where z.id = (x ->> 'line_id')::uuid and z.document_id = i.id;
      if not found then
        perform private.raise('not_found', jsonb_build_object(
          'entity', 'document_line', 'id', x ->> 'line_id', 'field', (x ->> 'path') || 'line_id'));
      end if;
    else
      l := null;
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'line_id', gen_random_uuid(), 'variant_id', l.variant_id, 'unit_id', null, 'description', x ->> 'description',
      'original_line_id', l.id, 'disposition', null, 'unit_price', (x ->> 'amount')::bigint, 'qty', 1,
      'line_discount', 0,
      'tax_category', coalesce(l.tax_category, case when i.vat_registered then 'S' else 'O' end),
      'vat_rate_bp', coalesce(l.vat_rate_bp, case when i.vat_registered then 1500 else 0 end)));
  end loop;
  v_priced := private.price_note(v_lines, true);
  v_total := (v_priced -> 'totals' ->> 'amount_due')::bigint;
  if v_paid <> v_total then
    perform private.raise('payments_mismatch', jsonb_build_object('remaining', v_total - v_paid));
  end if;

  v_shift := private.note_shift(ctx.shop_id, v_branch, v_shift_id, false);
  if v_credit > 0 then
    perform private.command_customer(ctx.shop_id, i.customer_id, 'issue_debit_note', true);
    perform private.check_store_credit(i.customer_id, v_payments);
  end if;

  perform private.add_daily_stats(
    ctx.shop_id, v_branch, (v_now at time zone v_shop.timezone)::date, 0, v_total,
    (v_priced -> 'totals' ->> 'net_total')::bigint, (v_priced -> 'totals' ->> 'vat_total')::bigint, 0, 0, 0,
    private.tender_totals(v_payments, 1), v_now);
  select z.document_no, z.icv into v_no, v_icv from private.next_document_no(ctx.shop_id, v_unit.id) z;

  d := private.note_header(v_shop, v_branch, i, 383, v_reason, v_reason_text, true, i.customer_id, v_shift.id,
                           ctx.member_id, v_now);
  d.issuing_unit_id := v_unit.id;
  d.document_no := v_no;
  d.icv := v_icv;
  d := private.set_totals(d, v_priced -> 'totals', v_priced -> 'categories');
  d.payment_means := private.payment_means(array(select z ->> 'tender' from jsonb_array_elements(v_payments) z));
  d := private.issue_tax_document(d, private.note_line_rows(d, v_priced -> 'lines'), v_unit);
  perform private.write_payments(d, 'in', v_payments, v_shift.id, null, ctx.member_id, v_now);

  return private.finish_command(
    ctx,
    jsonb_build_object('debit_note', private.document_summary(d)),
    jsonb_build_object(
      'entity_type', 'document', 'entity_id', d.id, 'summary', 'issue_debit_note', 'reason', v_reason_text,
      'after', jsonb_build_object(
        'document_no', v_no, 'invoice_no', i.document_no, 'amount_due', v_total, 'reason_code', v_reason,
        'lines', jsonb_array_length(v_lines), 'tenders', private.tender_totals(v_payments, 1), 'shift_id', v_shift.id))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.reissue_invoice · command · idempotent. A new buyer on an invoice: a
-- credit note of all of it (381, buyer_details_correction), then a standard
-- invoice (388) of the same sale with the same lines and money, numbered in
-- that order. What was paid moves between them by two internal payments
-- (document_transfer), on no shift; no stock moves and the day's numbers do
-- not change. The devices' sale and warranties move to the new invoice.
-- Only in the invoice's branch, on an invoice with no note, whose devices
-- are all still sold on it; a standard one only once ZATCA rejected it.
-- ---------------------------------------------------------------------------
create function api.reissue_invoice(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_shop app.shops;
  v_branch uuid;
  v_unit app.issuing_units;
  v_doc_id uuid;
  v_buyer jsonb;
  v_status text;
  v_map jsonb;
  v_no text;
  v_icv bigint;
  i app.tax_documents;
  c app.tax_documents;
  r app.tax_documents;
begin
  ctx := private.begin_command('reissue_invoice', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('returns');
  perform private.require_perm('invoices.adjust');
  perform private.check_fields(p, array['document_id', 'buyer']);
  v_branch := private.require_branch(ctx.branch_id);
  v_doc_id := private.get_uuid(p, 'document_id', true);
  if coalesce(jsonb_typeof(p -> 'buyer'), 'null') = 'null' then
    perform private.raise('buyer_details_required', jsonb_build_object('field', 'buyer'));
  end if;
  v_buyer := private.read_buyer(p -> 'buyer', 'buyer');

  select * into v_shop from app.shops s where s.id = ctx.shop_id for key share;
  i := private.note_invoice(ctx.shop_id, v_doc_id, 'reissue_invoice');
  if i.branch_id <> v_branch then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', v_doc_id, 'field', 'document_id'));
  end if;
  if exists (select 1 from app.tax_documents n where n.invoice_id = i.id) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'reissue_invoice', 'entity', 'document', 'state', 'credited'));
  end if;
  if i.subtype = 'standard' then
    select z.status into v_status from app.zatca_documents z where z.document_id = i.id order by z.attempt desc limit 1;
    if v_status is distinct from 'rejected' then
      perform private.raise('state_conflict', jsonb_build_object(
        'action', 'reissue_invoice', 'entity', 'document', 'state', coalesce(v_status, 'standard')));
    end if;
  end if;
  if i.vat_registered <> v_shop.vat_registered then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'reissue_invoice', 'entity', 'document', 'state', 'vat_registration_changed'));
  end if;
  v_unit := private.issuing_unit_ready(ctx.shop_id, v_branch, i.vat_registered);

  -- Its devices (1.11): each still sold on it. One the shop bought back
  -- since has left it, and the invoice is no longer what was sold.
  perform 1 from app.device_units u
   where u.id in (select l.unit_id from app.tax_document_lines l where l.document_id = i.id and l.unit_id is not null)
   order by u.id
     for no key update;
  if exists (select 1 from app.tax_document_lines l
              where l.document_id = i.id and l.unit_id is not null
                and not exists (select 1 from app.unit_sales s where s.line_id = l.id and s.returned_at is null)) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'reissue_invoice', 'entity', 'document', 'state', 'returned'));
  end if;

  -- The numbers: the credit note's, then the new invoice's.
  c := private.note_header(v_shop, v_branch, i, 381, 'buyer_details_correction', 'تصحيح بيانات المشتري',
                           i.prices_include_vat, i.customer_id, null, ctx.member_id, v_now);
  select z.document_no, z.icv into v_no, v_icv from private.next_document_no(ctx.shop_id, v_unit.id) z;
  c.document_no := v_no;
  c.icv := v_icv;
  select z.document_no, z.icv into v_no, v_icv from private.next_document_no(ctx.shop_id, v_unit.id) z;

  -- Each line of the invoice, and its copies in the two documents.
  select coalesce(jsonb_agg(jsonb_build_object('old', l.id, 'c', gen_random_uuid(), 'r', gen_random_uuid())
                            order by l.line_no), '[]'::jsonb)
    into v_map
    from app.tax_document_lines l
   where l.document_id = i.id;

  -- The credit note: all of the invoice, line for line.
  c.issuing_unit_id := v_unit.id;
  c.gross := i.gross;
  c.discount_total := i.discount_total;
  c.net_total := i.net_total;
  c.vat_lines_total := i.vat_lines_total;
  c.vat_total := i.vat_total;
  c.vat_adjustment := i.vat_adjustment;
  c.total_with_vat := i.total_with_vat;
  c.payable_rounding := i.payable_rounding;
  c.prepaid_amount := i.prepaid_amount;
  c.amount_due := i.amount_due;
  c.categories := i.categories;
  c.payment_means := i.payment_means;
  c := private.issue_tax_document(c, (
    select jsonb_agg(to_jsonb(l) || jsonb_build_object(
             'id', m ->> 'c', 'document_id', c.id, 'original_line_id', l.id, 'discount_reason', null,
             'disposition', null)
           order by l.line_no)
      from app.tax_document_lines l
      join jsonb_array_elements(v_map) m on (m ->> 'old')::uuid = l.id
     where l.document_id = i.id), v_unit);

  -- The new invoice: the same sale, lines and money, for the new buyer,
  -- supplied when the first was.
  r := i;
  r.id := gen_random_uuid();
  r.uuid := gen_random_uuid();
  r.subtype := 'standard';
  r.issuing_unit_id := v_unit.id;
  r.document_no := v_no;
  r.icv := v_icv;
  r.issued_at := v_now;
  r.supply_date := coalesce(i.supply_date, (i.issued_at at time zone v_shop.timezone)::date);
  r.seller_snapshot := private.seller_snapshot(v_shop, v_branch);
  r.buyer_snapshot := v_buyer;
  r.billing_reference := null;
  r.reason_code := null;
  r.reason_text := null;
  r.shift_id := null;
  r.invoice_id := null;
  r.replaces_document_id := i.id;
  r.member_id := ctx.member_id;
  r := private.issue_tax_document(r, (
    select jsonb_agg(to_jsonb(l) || jsonb_build_object('id', m ->> 'r', 'document_id', r.id) order by l.line_no)
      from app.tax_document_lines l
      join jsonb_array_elements(v_map) m on (m ->> 'old')::uuid = l.id
     where l.document_id = i.id), v_unit);
  insert into app.line_costs (line_id, shop_id, branch_id, unit_cost, cost)
  select (m ->> 'r')::uuid, lc.shop_id, lc.branch_id, lc.unit_cost, lc.cost
    from app.line_costs lc
    join jsonb_array_elements(v_map) m on (m ->> 'old')::uuid = lc.line_id;

  -- What was paid moves from one to the other (contracts M3).
  if i.amount_due > 0 then
    perform private.write_payments(c, 'out', jsonb_build_array(jsonb_build_object(
      'tender', 'document_transfer', 'amount', i.amount_due)), null, null, ctx.member_id, v_now);
    perform private.write_payments(r, 'in', jsonb_build_array(jsonb_build_object(
      'tender', 'document_transfer', 'amount', i.amount_due)), null, null, ctx.member_id, v_now);
  end if;

  -- The devices' sale and warranties move to the new invoice's lines.
  update app.unit_sales s set returned_at = v_now, ended_by = 'reissue', ended_document_id = c.id
   where s.returned_at is null
     and s.line_id in (select l.id from app.tax_document_lines l where l.document_id = i.id);
  insert into app.unit_sales (shop_id, branch_id, unit_id, sale_id, line_id, sold_at)
  select s.shop_id, s.branch_id, s.unit_id, s.sale_id, (m ->> 'r')::uuid, s.sold_at
    from app.unit_sales s
    join jsonb_array_elements(v_map) m on (m ->> 'old')::uuid = s.line_id
   where s.ended_document_id = c.id;
  update app.warranties w set voided_at = v_now, void_reason = 'reissue'
   where w.voided_at is null
     and w.line_id in (select l.id from app.tax_document_lines l where l.document_id = i.id);
  insert into app.warranties (
    shop_id, branch_id, unit_id, line_id, document_id, document_no, customer_id, delivered_at, customer_until,
    supplier_until)
  select w.shop_id, w.branch_id, w.unit_id, (m ->> 'r')::uuid, r.id, r.document_no, r.customer_id, w.delivered_at,
         w.customer_until, w.supplier_until
    from app.warranties w
    join jsonb_array_elements(v_map) m on (m ->> 'old')::uuid = w.line_id
   where w.void_reason = 'reissue';
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id)
  select u.shop_id, u.id, 'invoice_reissued', u.status, u.status, u.branch_id, 'sale', i.sale_id, ctx.member_id
    from app.device_units u
   where u.id in (select l.unit_id from app.tax_document_lines l where l.document_id = i.id and l.unit_id is not null)
   order by u.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('credit_note', private.document_summary(c), 'invoice', private.document_summary(r)),
    jsonb_build_object(
      'entity_type', 'document', 'entity_id', r.id, 'summary', 'reissue_invoice',
      'before', jsonb_build_object('document_no', i.document_no, 'subtype', i.subtype),
      'after', jsonb_build_object('document_no', r.document_no, 'credit_note_no', c.document_no,
                                  'amount_due', r.amount_due))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Customers (1.13), the shop's (2.3). The audit trail names what changed,
-- never the personal data itself (PDPL).
-- ---------------------------------------------------------------------------

-- consents: [{ channel, purpose, granted }], one per channel and purpose.
create function private.read_consents(p jsonb, p_key text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  v_out jsonb := '[]'::jsonb;
  v_item jsonb;
  v_path text;
  v_pair text;
  v_seen text[] := '{}';
  i int;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return v_out;
  end if;
  if jsonb_typeof(v) <> 'array' then
    perform private.invalid(p_key, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v) > 6 then
    perform private.invalid(p_key, 'max_items', to_jsonb(6));
  end if;
  for i in 0 .. jsonb_array_length(v) - 1 loop
    v_path := p_key || '[' || i || '].';
    v_item := private.require_object(v -> i, p_key || '[' || i || ']');
    perform private.check_fields(v_item, array['channel', 'purpose', 'granted'], v_path);
    v_item := jsonb_build_object(
      'channel', private.get_enum(v_item, 'channel', true, array['whatsapp', 'sms', 'email'], v_path),
      'purpose', private.get_enum(v_item, 'purpose', true, array['marketing', 'service_updates'], v_path),
      'granted', private.get_bool(v_item, 'granted', true, v_path));
    v_pair := (v_item ->> 'channel') || ':' || (v_item ->> 'purpose');
    if v_pair = any (v_seen) then
      perform private.invalid(v_path || 'purpose', 'duplicate');
    end if;
    v_seen := v_seen || v_pair;
    v_out := v_out || jsonb_build_array(v_item);
  end loop;
  return v_out;
end
$$;

-- ---------------------------------------------------------------------------
-- api.create_customer · command · idempotent. The phone, in its one form, is
-- the shop's key for the customer: a second customer with it is refused
-- with the first one's id (customer_phone_taken). Consents given here were
-- given in person.
-- ---------------------------------------------------------------------------
create function api.create_customer(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_name text;
  v_phone text;
  v_email text;
  v_address jsonb;
  v_notes text;
  v_consents jsonb;
  v_rows int;
  v_id uuid := gen_random_uuid();
begin
  ctx := private.begin_command('create_customer', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('customers');
  perform private.require_perm('customers.manage');
  perform private.check_fields(p, array['name', 'phone', 'email', 'address', 'notes', 'consents']);
  v_name := private.get_text(p, 'name', true, 120);
  v_phone := private.normalize_phone(private.get_text(p, 'phone', true, 40));
  v_email := private.validate_email(private.get_text(p, 'email', false, 254));
  v_address := private.read_address(p -> 'address', 'address');
  v_notes := private.get_text(p, 'notes', false, 500);
  v_consents := private.read_consents(p, 'consents');

  insert into app.customers (id, shop_id, name, phone, email, address, notes, created_by)
  values (v_id, ctx.shop_id, v_name, v_phone, v_email, v_address, v_notes, ctx.member_id)
  on conflict (shop_id, phone) where phone is not null do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    perform private.raise('customer_phone_taken', jsonb_build_object('field', 'phone', 'customer_id', (
      select c.id from app.customers c where c.shop_id = ctx.shop_id and c.phone = v_phone)));
  end if;
  insert into app.customer_consents (shop_id, customer_id, channel, purpose, granted, evidence, member_id)
  select ctx.shop_id, v_id, x ->> 'channel', x ->> 'purpose', (x ->> 'granted')::boolean, 'in_person', ctx.member_id
    from jsonb_array_elements(v_consents) with ordinality as e(x, ord)
   order by e.ord;

  return private.finish_command(
    ctx,
    jsonb_build_object('customer_id', v_id),
    jsonb_build_object(
      'entity_type', 'customer', 'entity_id', v_id, 'summary', 'create_customer',
      'after', jsonb_build_object('consents', jsonb_array_length(v_consents), 'email', v_email is not null,
                                  'address', v_address is not null))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.update_customer · command · idempotent. The fields given change; email,
-- address and notes are removed by a null. Not once anonymized.
-- ---------------------------------------------------------------------------
create function api.update_customer(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid;
  v_version bigint;
  v_changed text[] := '{}';
  c app.customers;
  n app.customers;
begin
  ctx := private.begin_command('update_customer', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('customers');
  perform private.require_perm('customers.manage');
  perform private.check_fields(p, array['customer_id', 'version', 'name', 'phone', 'email', 'address', 'notes']);
  v_id := private.get_uuid(p, 'customer_id', true);
  v_version := private.get_int(p, 'version', true, 1, null);
  c := private.command_customer(ctx.shop_id, v_id, 'update_customer', true);
  if c.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'customer', 'version', c.version));
  end if;
  n := c;
  if p ? 'name' then
    n.name := private.get_text(p, 'name', true, 120);
  end if;
  if p ? 'phone' then
    n.phone := private.normalize_phone(private.get_text(p, 'phone', true, 40));
  end if;
  if p ? 'email' then
    n.email := private.validate_email(private.get_text(p, 'email', false, 254));
  end if;
  if p ? 'address' then
    n.address := private.read_address(p -> 'address', 'address');
  end if;
  if p ? 'notes' then
    n.notes := private.get_text(p, 'notes', false, 500);
  end if;
  select coalesce(array_agg(f order by f), '{}') into v_changed
    from unnest(array['name', 'phone', 'email', 'address', 'notes']) f
   where to_jsonb(n) -> f is distinct from to_jsonb(c) -> f;
  if n.phone <> c.phone and exists (
    select 1 from app.customers x where x.shop_id = ctx.shop_id and x.phone = n.phone and x.id <> c.id) then
    perform private.raise('customer_phone_taken', jsonb_build_object('field', 'phone', 'customer_id', (
      select x.id from app.customers x where x.shop_id = ctx.shop_id and x.phone = n.phone)));
  end if;
  if cardinality(v_changed) > 0 then
    begin
      update app.customers x
         set name = n.name, phone = n.phone, email = n.email, address = n.address, notes = n.notes,
             version = x.version + 1, updated_at = private.clock_now()
       where x.id = c.id
      returning * into n;
    exception when unique_violation then
      perform private.raise('customer_phone_taken', jsonb_build_object('field', 'phone'));
    end;
  end if;

  return private.finish_command(
    ctx,
    jsonb_build_object('customer_id', c.id, 'version', n.version),
    jsonb_build_object(
      'entity_type', 'customer', 'entity_id', c.id, 'summary', 'update_customer',
      'after', jsonb_build_object('changed', to_jsonb(v_changed)))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.record_consent · command · idempotent. A row per grant or withdrawal,
-- with its evidence; the latest is in force. Withdrawing takes what
-- granting does.
-- ---------------------------------------------------------------------------
create function api.record_consent(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_id uuid := gen_random_uuid();
  v_channel text;
  v_purpose text;
  v_granted boolean;
  v_evidence text;
  c app.customers;
begin
  ctx := private.begin_command('record_consent', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('customers');
  perform private.require_perm('customers.manage');
  perform private.check_fields(p, array['customer_id', 'channel', 'purpose', 'granted', 'evidence', 'note']);
  v_channel := private.get_enum(p, 'channel', true, array['whatsapp', 'sms', 'email']);
  v_purpose := private.get_enum(p, 'purpose', true, array['marketing', 'service_updates']);
  v_granted := private.get_bool(p, 'granted', true);
  v_evidence := private.get_enum(p, 'evidence', true, array['in_person', 'signed_form', 'link', 'message_reply']);
  c := private.command_customer(ctx.shop_id, private.get_uuid(p, 'customer_id', true), 'record_consent', true);

  insert into app.customer_consents (id, shop_id, customer_id, channel, purpose, granted, evidence, note, member_id)
  values (v_id, ctx.shop_id, c.id, v_channel, v_purpose, v_granted, v_evidence, private.get_text(p, 'note', false, 500),
          ctx.member_id);

  return private.finish_command(
    ctx,
    jsonb_build_object('consent_id', v_id),
    jsonb_build_object(
      'entity_type', 'customer', 'entity_id', c.id, 'summary', 'record_consent',
      'after', jsonb_build_object('channel', v_channel, 'purpose', v_purpose, 'granted', v_granted,
                                  'evidence', v_evidence))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.export_customer_data · audited read (contracts 0: no idempotency, its
-- answer is personal data). The data subject's copy (PDPL, within 30 days):
-- everything the shop holds on the customer, in every branch, the seller's
-- ID numbers included. Only the request is recorded (audit_events). Works
-- while the shop is read-only.
-- ---------------------------------------------------------------------------
create function api.export_customer_data(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_ref text;
  c app.customers;
begin
  perform private.check_fields(p, array['customer_id', 'request_ref']);
  ctx := private.begin_query('export_customer_data', p);
  perform private.require_feature_ever('customers');
  perform private.require_perm('customers.privacy');
  v_ref := private.get_text(p, 'request_ref', false, 120);
  select * into c from app.customers x where x.id = private.get_uuid(p, 'customer_id', true) and x.shop_id = ctx.shop_id;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', p ->> 'customer_id'));
  end if;

  insert into app.audit_events (
    shop_id, branch_id, actor_user_id, actor_member_id, command, entity_type, entity_id, summary, after)
  values (ctx.shop_id, ctx.branch_id, ctx.user_id, ctx.member_id, 'export_customer_data', 'customer', c.id,
          'export_customer_data', jsonb_build_object('request_ref', v_ref));

  return private.ok(jsonb_build_object(
    'generated_at', v_now,
    'data', jsonb_build_object(
      'profile', jsonb_build_object(
        'id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'address', c.address, 'notes', c.notes,
        'created_at', c.created_at, 'last_visit_at', c.last_visit_at, 'anonymized_at', c.anonymized_at),
      'documents', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'document_no', d.document_no, 'type_code', d.type_code, 'subtype', d.subtype, 'issued_at', d.issued_at,
                 'branch', d.seller_snapshot -> 'branch' ->> 'name', 'buyer', d.buyer_snapshot,
                 'amount_due', d.amount_due, 'vat_total', d.vat_total,
                 'lines', (select jsonb_agg(jsonb_build_object('description', l.description, 'qty', l.qty,
                                                               'total', l.total) order by l.line_no)
                             from app.tax_document_lines l where l.document_id = d.id))
               order by d.issued_at, d.id)
          from app.tax_documents d where d.customer_id = c.id), '[]'::jsonb),
      'devices', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'imei1', u.imei1, 'imei2', u.imei2, 'serial_no', u.serial_no,
                 'label', private.variant_label(pr.name, v.storage, v.color, v.region), 'document_no', w.document_no,
                 'delivered_at', w.delivered_at, 'warranty_until', w.customer_until, 'voided_at', w.voided_at)
               order by w.delivered_at, w.id)
          from app.warranties w
          join app.device_units u on u.id = w.unit_id
          join app.variants v on v.id = u.variant_id
          join app.products pr on pr.id = v.product_id
         where w.customer_id = c.id), '[]'::jsonb),
      'repairs', '[]'::jsonb,
      'trade_ins', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'trade_in_no', t.trade_in_no, 'purchase_no', t.purchase_no, 'status', t.status,
                 'id_type', t.seller_id_type, 'id_number', t.seller_id_number, 'imei1', t.imei1, 'serial_no', t.serial_no,
                 'description', t.device_description, 'agreed_price', t.agreed_price, 'created_at', t.created_at,
                 'completed_at', t.completed_at)
               order by t.created_at, t.id)
          from app.trade_ins t where t.seller_customer_id = c.id), '[]'::jsonb),
      'consents', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'channel', k.channel, 'purpose', k.purpose, 'granted', k.granted, 'evidence', k.evidence,
                 'note', k.note, 'at', k.at)
               order by k.seq)
          from app.customer_consents k where k.customer_id = c.id), '[]'::jsonb),
      'loyalty', '[]'::jsonb,
      'store_credit', coalesce((
        select jsonb_agg(jsonb_build_object('delta', l.delta, 'reason', l.reason, 'at', l.at) order by l.seq)
          from app.store_credit_ledger l where l.customer_id = c.id), '[]'::jsonb))));
end
$$;

-- ---------------------------------------------------------------------------
-- api.anonymize_customer · command · idempotent. The erasure request (PDPL):
-- the person goes (name, phone, email, address, notes, their consents'
-- notes, their parked carts), the row and every document stay, with their
-- snapshots, for six years (article 66). Not while the shop owes them store
-- credit or holds an open trade-in of theirs (customer_has_balance). Works
-- while the shop is read-only.
-- ---------------------------------------------------------------------------
create function api.anonymize_customer(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_reason text;
  v_ref text;
  v_balance bigint;
  v_open int;
  c app.customers;
begin
  ctx := private.begin_command('anonymize_customer', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature_ever('customers');
  perform private.require_perm('customers.privacy');
  perform private.check_fields(p, array['customer_id', 'reason', 'request_ref']);
  v_reason := private.get_text(p, 'reason', true, 500);
  v_ref := private.get_text(p, 'request_ref', false, 120);
  c := private.command_customer(ctx.shop_id, private.get_uuid(p, 'customer_id', true), 'anonymize_customer', true);
  v_balance := private.store_credit_balance(c.id);
  select count(*) into v_open from app.trade_ins t where t.seller_customer_id = c.id and t.status in ('draft', 'assessed');
  if v_balance <> 0 or v_open > 0 then
    perform private.raise('customer_has_balance', jsonb_build_object('store_credit', v_balance, 'open_trade_ins', v_open));
  end if;

  update app.customers x
     set name = null, phone = null, email = null, address = null, notes = null, anonymized_at = v_now,
         version = x.version + 1, updated_at = v_now
   where x.id = c.id;
  update app.customer_consents k set note = null where k.customer_id = c.id and k.note is not null;
  update app.parked_carts pc set customer_id = null where pc.customer_id = c.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('anonymized_at', v_now),
    jsonb_build_object(
      'entity_type', 'customer', 'entity_id', c.id, 'summary', 'anonymize_customer', 'reason', v_reason,
      'after', jsonb_build_object('request_ref', v_ref))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Trade-ins: buying used devices from customers.
-- ---------------------------------------------------------------------------

-- api.set_trade_in_prices · command · idempotent. The price table: per
-- device variant (model and storage) and grade. replace_all empties it first.
create function api.set_trade_in_prices(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_items jsonb;
  v_item jsonb;
  v_path text;
  v_rows jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_variant uuid;
  v_grade text;
  v_price bigint;
  v_replace boolean;
  n int;
begin
  ctx := private.begin_command('set_trade_in_prices', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('trade_in');
  perform private.require_perm('trade_in.prices');
  perform private.check_fields(p, array['rows', 'replace_all']);
  v_replace := coalesce(private.get_bool(p, 'replace_all', false), false);
  v_items := private.read_items(p, 'rows', case when v_replace then 0 else 1 end, 1000);
  for n in 0 .. jsonb_array_length(v_items) - 1 loop
    v_path := 'rows[' || n || '].';
    v_item := private.require_object(v_items -> n, 'rows[' || n || ']');
    perform private.check_fields(v_item, array['variant_id', 'grade', 'price'], v_path);
    v_variant := private.get_uuid(v_item, 'variant_id', true, v_path);
    v_grade := private.get_text(v_item, 'grade', true, 20, v_path);
    v_price := private.get_int(v_item, 'price', true, 0, null, v_path);
    if v_price > 10000000 then
      perform private.raise('amount_out_of_range', jsonb_build_object('field', v_path || 'price', 'max', 10000000));
    end if;
    if not exists (
      select 1 from app.variants v join app.products pr on pr.id = v.product_id
       where v.id = v_variant and v.shop_id = ctx.shop_id and pr.tracking = 'serialized') then
      perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_variant, 'field', v_path || 'variant_id'));
    end if;
    if (v_variant::text || ':' || v_grade) = any (v_seen) then
      perform private.invalid(v_path || 'grade', 'duplicate');
    end if;
    v_seen := v_seen || (v_variant::text || ':' || v_grade);
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'grade', v_grade, 'price', v_price));
  end loop;

  if v_replace then
    delete from app.trade_in_prices x where x.shop_id = ctx.shop_id;
  end if;
  insert into app.trade_in_prices (variant_id, grade, shop_id, price, updated_by, updated_at)
  select (r ->> 'variant_id')::uuid, r ->> 'grade', ctx.shop_id, (r ->> 'price')::bigint, ctx.member_id, private.clock_now()
    from jsonb_array_elements(v_rows) r
  on conflict (variant_id, grade) do update
     set price = excluded.price, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  return private.finish_command(
    ctx,
    jsonb_build_object('rows', jsonb_array_length(v_rows)),
    jsonb_build_object(
      'entity_type', 'shop', 'entity_id', ctx.shop_id, 'summary', 'set_trade_in_prices',
      'after', jsonb_build_object('rows', jsonb_array_length(v_rows), 'replace_all', v_replace))
  );
end
$$;

-- A trade-in of the request's branch, locked (1.11), in one of the states
-- the action takes (state_conflict otherwise).
create function private.command_trade_in(p_shop uuid, p_branch uuid, p_id uuid, p_action text, p_states text[])
returns app.trade_ins
language plpgsql security definer set search_path = ''
as $$
declare
  t app.trade_ins;
begin
  select * into t from app.trade_ins x where x.id = p_id and x.shop_id = p_shop for no key update;
  if not found or t.branch_id <> p_branch then
    perform private.raise('not_found', jsonb_build_object('entity', 'trade_in', 'id', p_id, 'field', 'trade_in_id'));
  end if;
  if not t.status = any (p_states) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', p_action, 'entity', 'trade_in', 'state', t.status));
  end if;
  return t;
end
$$;

-- ---------------------------------------------------------------------------
-- api.start_trade_in · command · idempotent. The seller (a customer), by the
-- type and number of an ID, never an image of it (invariant 15); the
-- device, by its codes when it has them; its photos. A device the shop
-- sold before is the same device (3.9): existing_unit_id. One the shop
-- holds now is unit_not_available.
-- ---------------------------------------------------------------------------
create function api.start_trade_in(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_customer app.customers;
  v_seller jsonb;
  v_type text;
  v_number text;
  v_device jsonb;
  v_imei1 text;
  v_imei2 text;
  v_serial text;
  v_variant uuid;
  v_description text;
  v_files uuid[];
  v_no text;
  v_key text;
  v_id uuid := gen_random_uuid();
  u app.device_units;
begin
  ctx := private.begin_command('start_trade_in', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('trade_in');
  perform private.require_perm('trade_in.create');
  perform private.check_fields(p, array['seller_customer_id', 'seller_id', 'device', 'photo_attachment_ids']);
  v_branch := private.require_branch(ctx.branch_id);

  -- The seller's ID: its type and number. A field that could carry an
  -- image of it is refused as such.
  v_seller := p -> 'seller_id';
  if v_seller is null or jsonb_typeof(v_seller) = 'null' then
    perform private.raise('seller_id_required', jsonb_build_object('field', 'seller_id'));
  end if;
  perform private.require_object(v_seller, 'seller_id');
  for v_key in select k from jsonb_object_keys(v_seller) k loop
    if v_key ~* '(image|photo|picture|scan|file|attachment|front|back)' then
      perform private.raise('id_image_forbidden', jsonb_build_object('field', 'seller_id.' || v_key));
    end if;
  end loop;
  perform private.check_fields(v_seller, array['type', 'number'], 'seller_id.');
  v_type := private.get_enum(v_seller, 'type', false, array['national_id', 'iqama', 'passport', 'gcc_id'], 'seller_id.');
  v_number := upper(regexp_replace(private.fold_ar(private.get_text(v_seller, 'number', false, 40, 'seller_id.')),
                                   '[\s-]', '', 'g'));
  if v_type is null or v_number is null or v_number = '' then
    perform private.raise('seller_id_required', jsonb_build_object(
      'field', case when v_type is null then 'seller_id.type' else 'seller_id.number' end));
  end if;
  if not (case v_type
             when 'national_id' then v_number ~ '^1[0-9]{9}$'
             when 'iqama' then v_number ~ '^2[0-9]{9}$'
             else v_number ~ '^[A-Z0-9]{5,20}$' end) then
    perform private.invalid('seller_id.number', 'format');
  end if;

  -- The device.
  v_device := private.require_object(p -> 'device', 'device');
  perform private.check_fields(v_device, array['imei1', 'imei2', 'serial_no', 'variant_id', 'description'], 'device.');
  v_imei1 := regexp_replace(private.fold_ar(private.get_text(v_device, 'imei1', false, 40, 'device.')), '[\s-]', '', 'g');
  v_imei2 := regexp_replace(private.fold_ar(private.get_text(v_device, 'imei2', false, 40, 'device.')), '[\s-]', '', 'g');
  v_serial := private.get_text(v_device, 'serial_no', false, 64, 'device.');
  v_variant := private.get_uuid(v_device, 'variant_id', false, 'device.');
  v_description := private.get_text(v_device, 'description', false, 200, 'device.');
  if v_imei1 is not null and not private.imei_valid(v_imei1) then
    perform private.raise('imei_invalid', jsonb_build_object('field', 'device.imei1'));
  end if;
  if v_imei2 is not null and not private.imei_valid(v_imei2) then
    perform private.raise('imei_invalid', jsonb_build_object('field', 'device.imei2'));
  end if;
  if v_imei2 is not null and v_imei1 is null then
    perform private.invalid('device.imei1', 'required');
  end if;
  if v_serial is not null and v_serial !~ '^\S{1,64}$' then
    perform private.invalid('device.serial_no', 'format');
  end if;
  if v_imei1 is null and v_serial is null and v_description is null then
    perform private.invalid('device.imei1', 'required');
  end if;
  if v_variant is not null and not exists (
    select 1 from app.variants v join app.products pr on pr.id = v.product_id
     where v.id = v_variant and v.shop_id = ctx.shop_id and pr.tracking = 'serialized') then
    perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_variant, 'field', 'device.variant_id'));
  end if;
  v_customer := private.command_customer(ctx.shop_id, private.get_uuid(p, 'seller_customer_id', true), 'start_trade_in', false);
  v_files := private.read_entity_files(ctx.shop_id, p, 'photo_attachment_ids', 'trade_in');

  -- The shop's own device, if it is one: sold, it comes back as itself.
  u := private.unit_by_codes(ctx.shop_id, v_imei1, v_imei2, v_serial);
  if u.id is not null and u.status <> 'sold' then
    perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
  end if;
  if u.id is not null and v_variant is not null and u.variant_id <> v_variant then
    perform private.invalid('device.variant_id', 'mismatch');
  end if;

  v_no := private.next_m3_no(ctx.shop_id, 'trade_in');
  insert into app.trade_ins (
    id, shop_id, branch_id, trade_in_no, seller_customer_id, seller_id_type, seller_id_number, imei1, imei2,
    serial_no, device_description, variant_id, existing_unit_id, created_by)
  values (
    v_id, ctx.shop_id, v_branch, v_no, v_customer.id, v_type, v_number, v_imei1, v_imei2, v_serial, v_description,
    coalesce(v_variant, u.variant_id), u.id, ctx.member_id);
  update app.attachments a set entity_id = v_id, branch_id = v_branch where a.id = any (v_files);

  return private.finish_command(
    ctx,
    jsonb_build_object('trade_in_id', v_id, 'trade_in_no', v_no, 'existing_unit_id', u.id),
    jsonb_build_object(
      'entity_type', 'trade_in', 'entity_id', v_id, 'summary', 'start_trade_in',
      'after', jsonb_build_object('trade_in_no', v_no, 'seller_customer_id', v_customer.id, 'id_type', v_type,
                                  'imei1', v_imei1, 'existing_unit_id', u.id, 'photos', cardinality(v_files)))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.assess_trade_in · command · idempotent. The check, the grade and the
-- offer, and the seller's declarations; again while not completed. A device
-- locked to an account, to FRP or MDM, or reported, is not bought
-- (device_lock_active). The offer defaults to the price table's, less a
-- weak battery (private.trade_in_quote).
-- ---------------------------------------------------------------------------
create function api.assess_trade_in(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_version bigint;
  v_variant uuid;
  v_grade text;
  v_battery int;
  v_checks jsonb;
  v_c jsonb;
  v_locks text[];
  v_acc jsonb;
  v_decl jsonb;
  v_d jsonb;
  v_needs boolean;
  v_offer bigint;
  v_quote jsonb;
  t app.trade_ins;
  u app.device_units;
  n int;
begin
  ctx := private.begin_command('assess_trade_in', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('trade_in');
  perform private.require_perm('trade_in.create');
  perform private.check_fields(p, array[
    'trade_in_id', 'version', 'variant_id', 'grade', 'battery_health_pct', 'checks', 'accessories',
    'needs_refurbishment', 'declarations', 'offer']);
  v_branch := private.require_branch(ctx.branch_id);
  v_version := private.get_int(p, 'version', true, 1, null);
  v_variant := private.get_uuid(p, 'variant_id', true);
  v_grade := private.get_text(p, 'grade', true, 20);
  v_battery := private.get_int(p, 'battery_health_pct', false, 0, 100);
  v_c := private.require_object(p -> 'checks', 'checks');
  perform private.check_fields(v_c, array['find_my_off', 'frp_off', 'mdm_free', 'carrier_unlocked', 'blocklist', 'notes'],
                               'checks.');
  v_checks := jsonb_build_object(
    'find_my_off', private.get_bool(v_c, 'find_my_off', true, 'checks.'),
    'frp_off', private.get_bool(v_c, 'frp_off', true, 'checks.'),
    'mdm_free', private.get_bool(v_c, 'mdm_free', true, 'checks.'),
    'carrier_unlocked', private.get_bool(v_c, 'carrier_unlocked', true, 'checks.'),
    'blocklist', private.get_enum(v_c, 'blocklist', true, array['clear', 'flagged', 'unknown'], 'checks.'),
    'notes', private.get_text(v_c, 'notes', false, 500, 'checks.'));
  if coalesce(jsonb_typeof(p -> 'accessories'), 'null') <> 'null' then
    v_acc := private.read_items(p, 'accessories', 0, 20);
    for n in 0 .. jsonb_array_length(v_acc) - 1 loop
      if jsonb_typeof(v_acc -> n) <> 'string' or char_length(btrim(v_acc ->> n)) not between 1 and 60 then
        perform private.invalid('accessories[' || n || ']', 'format');
      end if;
    end loop;
  end if;
  v_needs := private.get_bool(p, 'needs_refurbishment', true);
  v_d := private.require_object(p -> 'declarations', 'declarations');
  perform private.check_fields(v_d, array['ownership', 'data_erased'], 'declarations.');
  v_decl := jsonb_build_object(
    'ownership', private.get_bool(v_d, 'ownership', true, 'declarations.'),
    'data_erased', private.get_bool(v_d, 'data_erased', true, 'declarations.'));
  v_offer := private.get_int(p, 'offer', false, 0, null);
  if v_offer > 10000000 then
    perform private.raise('amount_out_of_range', jsonb_build_object('field', 'offer', 'max', 10000000));
  end if;

  t := private.command_trade_in(ctx.shop_id, v_branch, private.get_uuid(p, 'trade_in_id', true), 'assess_trade_in',
                                array['draft', 'assessed']);
  if t.version <> v_version then
    perform private.raise('version_conflict', jsonb_build_object('entity', 'trade_in', 'version', t.version));
  end if;
  if not exists (
    select 1 from app.variants v join app.products pr on pr.id = v.product_id
     where v.id = v_variant and v.shop_id = ctx.shop_id and pr.tracking = 'serialized') then
    perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_variant, 'field', 'variant_id'));
  end if;
  if t.existing_unit_id is not null then
    select * into u from app.device_units x where x.id = t.existing_unit_id;
    if u.variant_id <> v_variant then
      perform private.invalid('variant_id', 'mismatch');
    end if;
  end if;
  v_locks := array(
    select k from unnest(array['find_my_off', 'frp_off', 'mdm_free']) k where not (v_checks ->> k)::boolean)
    || case when v_checks ->> 'blocklist' = 'flagged' then array['blocklist'] else '{}'::text[] end;
  if cardinality(v_locks) > 0 then
    perform private.raise('device_lock_active', jsonb_build_object('checks', to_jsonb(v_locks)));
  end if;
  if not (v_decl ->> 'ownership')::boolean then
    perform private.raise('ownership_declaration_required', jsonb_build_object('field', 'declarations.ownership'));
  end if;
  v_quote := private.trade_in_quote(v_variant, v_grade, v_battery, 0);
  v_offer := coalesce(v_offer, (v_quote ->> 'suggested')::bigint);
  if v_offer is null then
    perform private.invalid('offer', 'required');
  end if;

  update app.trade_ins x
     set status = 'assessed', variant_id = v_variant, grade = v_grade, battery_health_pct = v_battery,
         checks = jsonb_strip_nulls(v_checks), accessories = v_acc, needs_refurbishment = v_needs, declarations = v_decl,
         matrix_price = (v_quote ->> 'matrix_price')::bigint, offer = v_offer, assessed_by = ctx.member_id,
         assessed_at = private.clock_now(), version = x.version + 1
   where x.id = t.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('status', 'assessed', 'offer', v_offer, 'matrix_price', (v_quote ->> 'matrix_price')::bigint),
    jsonb_build_object(
      'entity_type', 'trade_in', 'entity_id', t.id, 'summary', 'assess_trade_in',
      'before', jsonb_build_object('status', t.status, 'offer', t.offer),
      'after', jsonb_build_object('grade', v_grade, 'offer', v_offer, 'matrix_price', v_quote -> 'matrix_price',
                                  'needs_refurbishment', v_needs))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- api.accept_trade_in · command · idempotent. The purchase on its own (not
-- in a sale): the seller is paid the agreed price (the offer unless named),
-- in cash from the shift's drawer, as store credit, or by a transfer the
-- shop makes and records; the device comes in, used, at that price as its
-- own cost (no input VAT: bought from a person), in stock or to its
-- refurbishment. Above the accepter's limit, an approval (1.6).
--
-- Locks (1.11): the approver; the trade-in; the IMEI lock; the device the
-- shop sold before, if it is one; its level; the shift (FOR NO KEY UPDATE
-- when cash leaves the drawer); the seller; the voucher's number.
-- ---------------------------------------------------------------------------
create function api.accept_trade_in(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_detail text;
  v_now timestamptz := private.clock_now();
  v_branch uuid;
  v_price bigint;
  v_payout jsonb;
  v_method text;
  v_reference text;
  v_shift_id uuid;
  v_shift app.shifts;
  v_pv text;
  t app.trade_ins;
  u app.device_units;
begin
  perform private.lock_approver(p);
  begin
    ctx := private.begin_command('accept_trade_in', p);
    if ctx.replay is not null then
      return ctx.replay;
    end if;
    perform private.require_writable();
    perform private.require_feature('trade_in');
    perform private.require_any_perm(array['trade_in.accept']);
    perform private.check_fields(p, array['trade_in_id', 'agreed_price', 'payout', 'shift_id', 'approval']);
    v_branch := private.require_branch(ctx.branch_id);
    v_price := private.get_int(p, 'agreed_price', false, 0, null);
    if v_price > 10000000 then
      perform private.raise('amount_out_of_range', jsonb_build_object('field', 'agreed_price', 'max', 10000000));
    end if;
    v_payout := private.require_object(p -> 'payout', 'payout');
    perform private.check_fields(v_payout, array['method', 'reference'], 'payout.');
    v_method := private.get_enum(v_payout, 'method', true, array['cash', 'bank_transfer', 'store_credit'], 'payout.');
    v_reference := private.get_text(v_payout, 'reference', false, 120, 'payout.');
    if v_method = 'bank_transfer' and v_reference is null then
      perform private.invalid('payout.reference', 'required');
    end if;
    if v_method <> 'bank_transfer' and v_reference is not null then
      perform private.invalid('payout.reference', 'unexpected');
    end if;
    v_shift_id := private.get_uuid(p, 'shift_id', false);
    if v_method = 'cash' and v_shift_id is null then
      perform private.raise('shift_required', jsonb_build_object('field', 'shift_id'));
    end if;
    if v_method = 'store_credit' then
      perform private.require_feature('customers');
    end if;

    t := private.command_trade_in(ctx.shop_id, v_branch, private.get_uuid(p, 'trade_in_id', true), 'accept_trade_in',
                                  array['assessed']);
    v_price := coalesce(v_price, t.offer);
    perform private.require_perm('trade_in.accept', v_price, p -> 'approval');

    -- The device: the shop's own sold one with its codes (3.9), or a new one.
    perform private.lock_imeis(ctx.shop_id);
    u := private.trade_in_unit(t);
    if u.id is not null then
      select * into u from app.device_units x where x.id = u.id for no key update;
      if u.status <> 'sold' then
        perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
      end if;
    end if;
    perform private.lock_levels(ctx.shop_id, jsonb_build_array(jsonb_build_object(
      'variant_id', t.variant_id, 'branch_id', t.branch_id)));
    v_shift := private.note_shift(ctx.shop_id, v_branch, v_shift_id, v_method = 'cash');
    if v_method = 'cash' then
      perform private.check_drawer(ctx.shop_id, v_shift.id, v_price);
    end if;
    perform private.command_customer(ctx.shop_id, t.seller_customer_id, 'accept_trade_in', true);

    u := private.trade_in_receive(t, u.id, v_price, ctx.member_id, v_now);
    v_pv := private.next_m3_no(ctx.shop_id, 'purchase_voucher');
    update app.trade_ins x
       set status = 'completed', agreed_price = v_price, payout_method = v_method, payout_reference = v_reference,
           purchase_no = v_pv, unit_id = u.id, shift_id = v_shift.id, completed_by = ctx.member_id,
           completed_at = v_now, version = x.version + 1
     where x.id = t.id;
    if v_price > 0 and v_method = 'cash' then
      insert into app.cash_movements (shop_id, branch_id, shift_id, type, direction, amount, reason, member_id, at, trade_in_id)
      values (ctx.shop_id, v_branch, v_shift.id, 'trade_in_payout', 'out', v_price, 'شراء مستعمل ' || v_pv,
              ctx.member_id, v_now, t.id);
    elsif v_price > 0 and v_method = 'store_credit' then
      insert into app.store_credit_ledger (shop_id, branch_id, customer_id, delta, reason, trade_in_id, member_id, at)
      values (ctx.shop_id, v_branch, t.seller_customer_id, v_price, 'trade_in', t.id, ctx.member_id, v_now);
    end if;
    update app.customers c set last_visit_at = v_now where c.id = t.seller_customer_id;

    return private.finish_command(
      ctx,
      jsonb_build_object(
        'unit', private.units_json(ctx.shop_id, array[u.id], private.has_perm_in(ctx.shop_id, 'cost.view')) -> 0,
        'purchase_no', v_pv,
        'paid', v_price),
      jsonb_build_object(
        'entity_type', 'trade_in', 'entity_id', t.id, 'summary', 'accept_trade_in',
        'before', jsonb_build_object('offer', t.offer),
        'after', jsonb_build_object('purchase_no', v_pv, 'agreed_price', v_price, 'payout', v_method,
                                    'unit_id', u.id, 'shift_id', v_shift.id))
    );
  exception when sqlstate 'PXA01' then
    get stacked diagnostics v_detail = pg_exception_detail;
    return private.approval_failed(v_detail);
  end;
end
$$;

-- api.cancel_trade_in · command · idempotent. Draft or assessed, with why.
create function api.cancel_trade_in(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_reason text;
  t app.trade_ins;
begin
  ctx := private.begin_command('cancel_trade_in', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('trade_in');
  perform private.require_perm('trade_in.create');
  perform private.check_fields(p, array['trade_in_id', 'reason']);
  v_reason := private.get_text(p, 'reason', false, 500);
  if v_reason is null then
    perform private.raise('reason_required', jsonb_build_object('field', 'reason'));
  end if;
  t := private.command_trade_in(ctx.shop_id, private.require_branch(ctx.branch_id), private.get_uuid(p, 'trade_in_id', true),
                                'cancel_trade_in', array['draft', 'assessed']);
  update app.trade_ins x
     set status = 'canceled', cancel_reason = v_reason, canceled_by = ctx.member_id, canceled_at = private.clock_now(),
         version = x.version + 1
   where x.id = t.id;

  return private.finish_command(
    ctx,
    jsonb_build_object('status', 'canceled'),
    jsonb_build_object(
      'entity_type', 'trade_in', 'entity_id', t.id, 'summary', 'cancel_trade_in', 'reason', v_reason,
      'before', jsonb_build_object('status', t.status), 'after', jsonb_build_object('status', 'canceled'))
  );
end
$$;

-- ---------------------------------------------------------------------------
-- Refurbishment: a used device the shop owns (or one a return brought back
-- faulty) taken out of stock to be repaired and graded, in its branch.
-- ---------------------------------------------------------------------------

-- The device a refurbishment command acts on: the shop's, locked, in the
-- request's branch (unit_wrong_branch names the one it is in).
create function private.refurbishment_unit(p_shop uuid, p_branch uuid, p_id uuid) returns app.device_units
language plpgsql security definer set search_path = ''
as $$
declare
  u app.device_units;
begin
  select * into u from app.device_units x where x.id = p_id and x.shop_id = p_shop for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', p_id, 'field', 'unit_id'));
  end if;
  perform private.require_branch_access(p_shop, u.branch_id);
  if u.branch_id <> p_branch then
    perform private.raise('unit_wrong_branch', jsonb_build_object('branch', private.branch_code(u.branch_id), 'unit_id', u.id));
  end if;
  return u;
end
$$;

-- api.start_refurbishment · command · idempotent.
create function api.start_refurbishment(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_branch uuid;
  v_note text;
  v_last text;
  v_id uuid := gen_random_uuid();
  u app.device_units;
begin
  ctx := private.begin_command('start_refurbishment', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('trade_in');
  perform private.require_perm('inventory.adjust');
  perform private.check_fields(p, array['unit_id', 'note']);
  v_branch := private.require_branch(ctx.branch_id);
  v_note := private.get_text(p, 'note', false, 500);
  u := private.refurbishment_unit(ctx.shop_id, v_branch, private.get_uuid(p, 'unit_id', true));
  select e.type into v_last from app.unit_events e where e.unit_id = u.id order by e.seq desc limit 1;
  if not ((u.status in ('in_stock', 'faulty') and u.condition in ('used', 'refurbished'))
          or (u.status = 'faulty' and v_last = 'returned')) then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'start_refurbishment', 'entity', 'unit', 'state', u.status));
  end if;
  perform private.lock_levels(ctx.shop_id, jsonb_build_array(jsonb_build_object(
    'variant_id', u.variant_id, 'branch_id', u.branch_id)));

  insert into app.refurbishments (id, shop_id, branch_id, unit_id, from_status, note, started_by)
  values (v_id, ctx.shop_id, v_branch, u.id, u.status, v_note, ctx.member_id);
  perform private.post_moves(ctx.shop_id, 'refurbishment', v_id,
                             private.unit_moves(u, 'in_repair', v_branch, 'refurbishment', private.unit_cost_of(u)));
  update app.device_units x
     set status = 'in_repair', version = x.version + 1, updated_at = private.clock_now()
   where x.id = u.id;
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id, details)
  values (ctx.shop_id, u.id, 'refurbishment_started', u.status, 'in_repair', v_branch, 'refurbishment', v_id,
          ctx.member_id, case when v_note is not null then jsonb_build_object('note', v_note) end);

  return private.finish_command(
    ctx,
    jsonb_build_object('unit', private.units_json(ctx.shop_id, array[u.id], private.has_perm_in(ctx.shop_id, 'cost.view')) -> 0),
    jsonb_build_object(
      'entity_type', 'unit', 'entity_id', u.id, 'summary', 'start_refurbishment', 'reason', v_note,
      'before', jsonb_build_object('status', u.status), 'after', jsonb_build_object('status', 'in_repair'))
  );
end
$$;

-- api.finish_refurbishment · command · idempotent. The parts it used leave
-- stock at their average and add to the device's cost (D9: a new device
-- leaves the average at it); the device is graded and priced, used or
-- refurbished, back in stock. cost_added for cost.view only (invariant 12).
create function api.finish_refurbishment(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  ctx private.command_ctx;
  v_now timestamptz := private.clock_now();
  v_branch uuid;
  v_items jsonb;
  v_item jsonb;
  v_path text;
  v_parts jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
  v_variant uuid;
  v_grade text;
  v_price bigint;
  v_condition text;
  v_costs jsonb;
  v_moves jsonb := '[]'::jsonb;
  v_added bigint := 0;
  v_base bigint;
  v_cost bigint;
  r app.refurbishments;
  u app.device_units;
  x jsonb;
  n int;
begin
  ctx := private.begin_command('finish_refurbishment', p);
  if ctx.replay is not null then
    return ctx.replay;
  end if;
  perform private.require_writable();
  perform private.require_feature('trade_in');
  perform private.require_perm('inventory.adjust');
  perform private.check_fields(p, array['unit_id', 'parts', 'grade', 'price', 'condition']);
  v_branch := private.require_branch(ctx.branch_id);
  v_grade := private.get_text(p, 'grade', true, 20);
  v_price := private.get_int(p, 'price', true, 0, null);
  if v_price > 10000000 then
    perform private.raise('amount_out_of_range', jsonb_build_object('field', 'price', 'max', 10000000));
  end if;
  v_condition := coalesce(private.get_enum(p, 'condition', false, array['used', 'refurbished']), 'refurbished');
  if coalesce(jsonb_typeof(p -> 'parts'), 'null') <> 'null' then
    v_items := private.read_items(p, 'parts', 0, 50);
    for n in 0 .. jsonb_array_length(v_items) - 1 loop
      v_path := 'parts[' || n || '].';
      v_item := private.require_object(v_items -> n, 'parts[' || n || ']');
      perform private.check_fields(v_item, array['variant_id', 'qty'], v_path);
      v_variant := private.get_uuid(v_item, 'variant_id', true, v_path);
      if v_variant = any (v_seen) then
        perform private.invalid(v_path || 'variant_id', 'duplicate');
      end if;
      v_seen := v_seen || v_variant;
      if not exists (
        select 1 from app.variants v join app.products pr on pr.id = v.product_id
         where v.id = v_variant and v.shop_id = ctx.shop_id and pr.tracking = 'quantity') then
        perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', v_variant, 'field', v_path || 'variant_id'));
      end if;
      v_parts := v_parts || jsonb_build_array(jsonb_build_object(
        'variant_id', v_variant, 'qty', private.get_int(v_item, 'qty', true, 1, 10000, v_path)));
    end loop;
  end if;

  u := private.refurbishment_unit(ctx.shop_id, v_branch, private.get_uuid(p, 'unit_id', true));
  select * into r from app.refurbishments x where x.unit_id = u.id and x.status = 'open';
  if not found then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', 'finish_refurbishment', 'entity', 'unit', 'state', u.status));
  end if;

  -- Locks (1.11): the levels (the parts' and the device's), the averages.
  perform private.lock_levels(ctx.shop_id, (
    select jsonb_agg(z.pair)
      from (select jsonb_build_object('variant_id', e ->> 'variant_id', 'branch_id', v_branch) as pair
              from jsonb_array_elements(v_parts) e
            union all
            select jsonb_build_object('variant_id', u.variant_id, 'branch_id', v_branch)) z));
  v_costs := private.lock_costs(array(
    select (e ->> 'variant_id')::uuid from jsonb_array_elements(v_parts) e
    union
    select u.variant_id where u.condition = 'new'));

  -- The parts, at their average.
  v_parts := (
    select coalesce(jsonb_agg(e.value || jsonb_build_object(
             'unit_cost', coalesce((v_costs ->> (e.value ->> 'variant_id'))::bigint, 0)) order by e.ord), '[]'::jsonb)
      from jsonb_array_elements(v_parts) with ordinality as e(value, ord));
  for x in select e.value from jsonb_array_elements(v_parts) e loop
    v_cost := (x ->> 'unit_cost')::bigint;
    v_added := v_added + v_cost * (x ->> 'qty')::bigint;
    v_moves := v_moves || jsonb_build_array(jsonb_build_object(
      'branch_id', v_branch, 'variant_id', x ->> 'variant_id', 'bucket', 'on_hand', 'qty', -(x ->> 'qty')::int,
      'reason', 'refurbishment', 'unit_cost', v_cost));
  end loop;

  -- The device: its own cost now, with the parts'; a new one leaves the
  -- average at it.
  if u.condition = 'new' then
    v_base := coalesce((v_costs ->> u.variant_id::text)::bigint, 0);
    perform private.pool_adjust(u.variant_id, -1);
  else
    v_base := coalesce((select c.specific_cost from app.unit_costs c where c.unit_id = u.id), 0);
  end if;
  update app.unit_costs c set specific_cost = v_base + v_added where c.unit_id = u.id;
  v_moves := v_moves || private.unit_moves(u, 'in_stock', v_branch, 'refurbishment', v_base + v_added);
  perform private.post_moves(ctx.shop_id, 'refurbishment', r.id, v_moves);
  for x in select e.value from jsonb_array_elements(v_parts) e order by e.value ->> 'variant_id' loop
    perform private.pool_adjust((x ->> 'variant_id')::uuid, -(x ->> 'qty')::bigint);
  end loop;
  update app.device_units z
     set status = 'in_stock', condition = v_condition, grade = v_grade, price = v_price, version = z.version + 1,
         updated_at = v_now
   where z.id = u.id;
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id)
  values (ctx.shop_id, u.id, 'refurbished', 'in_repair', 'in_stock', v_branch, 'refurbishment', r.id, ctx.member_id);
  update app.refurbishments z
     set status = 'finished', parts = v_parts, cost_added = v_added, grade = v_grade, price = v_price,
         condition = v_condition, finished_by = ctx.member_id, finished_at = v_now
   where z.id = r.id;

  return private.finish_command(
    ctx,
    jsonb_build_object(
      'unit', private.units_json(ctx.shop_id, array[u.id], private.has_perm_in(ctx.shop_id, 'cost.view')) -> 0,
      'cost_added', case when private.has_perm_in(ctx.shop_id, 'cost.view') then v_added end),
    jsonb_build_object(
      'entity_type', 'unit', 'entity_id', u.id, 'summary', 'finish_refurbishment',
      'before', jsonb_build_object('status', 'in_repair', 'grade', u.grade, 'price', u.price),
      'after', jsonb_build_object('status', 'in_stock', 'grade', v_grade, 'price', v_price, 'condition', v_condition,
                                  'parts', jsonb_array_length(v_parts)))
  );
end
$$;

grant execute on function
  api.create_return(jsonb),
  api.issue_credit_note(jsonb),
  api.issue_debit_note(jsonb),
  api.reissue_invoice(jsonb),
  api.create_customer(jsonb),
  api.update_customer(jsonb),
  api.record_consent(jsonb),
  api.export_customer_data(jsonb),
  api.anonymize_customer(jsonb),
  api.set_trade_in_prices(jsonb),
  api.start_trade_in(jsonb),
  api.assess_trade_in(jsonb),
  api.accept_trade_in(jsonb),
  api.cancel_trade_in(jsonb),
  api.start_refurbishment(jsonb),
  api.finish_refurbishment(jsonb)
to authenticated;

grant execute on function
  private.fold_ar(text),
  private.phone_key(text)
to authenticated;
