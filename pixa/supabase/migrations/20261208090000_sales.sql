-- M2, selling: shifts and the drawer, sales and their tax documents, payments,
-- e-invoicing groundwork, receipts by message, and the day's numbers
-- (docs/contracts.md 1.7, 1.10, 1.12, 1.14, 1.15, 3.1, 3.2, 3.4 and section 4
-- M2). The endpoints are in the next two files.
--
-- As in M1, every row carries shop_id and its parents by (id, shop_id), and
-- every row of a document carries the document's branch_id, held equal to it
-- by composite foreign keys: members read a branch's sales, shifts and cash
-- in their own branches only (2.3, D32). Issued documents, their lines,
-- payments and the drawer's ledger are append-only (invariant 4); a closed
-- shift does not change again (invariant 7).

-- ---------------------------------------------------------------------------
-- Shift numbers SH-000001, per shop: the counter row is made the first time a
-- shop opens a shift (private.next_shift_no). A drawer's shifts point to it by
-- (id, shop_id, branch_id).
-- ---------------------------------------------------------------------------
alter table app.doc_counters drop constraint doc_counters_kind_check;
alter table app.doc_counters add constraint doc_counters_kind_check check (kind in (
  'purchase_order', 'transfer', 'repair_ticket', 'stocktake', 'goods_receipt', 'stock_adjustment', 'shift'));

alter table app.registers add constraint registers_id_shop_branch_key unique (id, shop_id, branch_id);

-- ---------------------------------------------------------------------------
-- Shifts (3.4). One shift not closed per drawer. The count is blind: the
-- expected amounts are kept with each count (shift_counts), and the cashier
-- sees them only after counting. A closed shift is final.
-- ---------------------------------------------------------------------------
create table app.shifts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  register_id uuid not null,
  shift_no text not null check (shift_no ~ '^SH-[0-9]{6,}$'),
  status text not null default 'open' check (status in ('open', 'counted', 'recount_requested', 'closed')),
  opened_by uuid not null,
  opened_at timestamptz not null default private.clock_now(),
  opening_counted bigint not null check (opening_counted >= 0),
  expected_opening bigint not null check (expected_opening >= 0),
  opening_note text check (char_length(opening_note) between 1 and 500),
  recount_no int not null default 0 check (recount_no >= 0),
  counted_at timestamptz,
  closed_by uuid,
  closed_at timestamptz,
  float_kept bigint check (float_kept >= 0),
  bank_deposit bigint check (bank_deposit >= 0),
  variance bigint,
  close_note text check (char_length(close_note) between 1 and 500),
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  unique (shop_id, shift_no),
  foreign key (register_id, shop_id, branch_id) references app.registers (id, shop_id, branch_id),
  foreign key (opened_by, shop_id) references app.memberships (id, shop_id),
  foreign key (closed_by, shop_id) references app.memberships (id, shop_id),
  check ((status = 'open') = (counted_at is null)),
  check (status <> 'closed' or (closed_at is not null and closed_by is not null and float_kept is not null
                                and bank_deposit is not null and variance is not null)),
  check (status = 'closed' or (closed_at is null and closed_by is null and float_kept is null and bank_deposit is null))
);
create unique index shifts_register_active on app.shifts (register_id) where status <> 'closed';
create index shifts_shop_opened on app.shifts (shop_id, opened_at desc, id desc);
create index shifts_branch_status on app.shifts (branch_id, status);

-- Each blind count, kept: what was counted per tender, the expected amounts
-- it was compared with, and the difference.
create table app.shift_counts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  shift_id uuid not null,
  count_no int not null check (count_no >= 1),
  counted jsonb not null check (jsonb_typeof(counted) = 'object'),
  expected jsonb not null check (jsonb_typeof(expected) = 'array'),
  variance bigint not null,
  within_tolerance boolean not null,
  note text check (char_length(note) between 1 and 500),
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  unique (shift_id, count_no),
  foreign key (shift_id, shop_id, branch_id) references app.shifts (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index shift_counts_shop on app.shift_counts (shop_id);

-- The drawer's ledger besides the payments: the opening float, cash in and
-- out with a reason, and at the close the count's difference, the bank
-- deposit and what goes to the safe, so a closed shift's cash is the float
-- it kept (invariant 7).
create table app.cash_movements (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null,
  branch_id uuid not null,
  shift_id uuid not null,
  type text not null check (type in (
    'opening_float', 'paid_in', 'paid_out', 'drop_to_safe', 'bank_deposit', 'count_variance')),
  direction text not null check (direction in ('in', 'out')),
  amount bigint not null check (amount > 0),
  reason text check (char_length(reason) between 1 and 500),
  at_close boolean not null default false,
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  foreign key (shift_id, shop_id, branch_id) references app.shifts (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check (case type when 'opening_float' then direction = 'in' and not at_close
                   when 'paid_in' then direction = 'in' and not at_close
                   when 'paid_out' then direction = 'out' and not at_close
                   when 'count_variance' then at_close
                   else direction = 'out' end),
  check (at_close or type = 'opening_float' or reason is not null)
);
create index cash_movements_shift on app.cash_movements (shift_id, seq);
create index cash_movements_shop on app.cash_movements (shop_id);

-- ---------------------------------------------------------------------------
-- Sales (3.2): one ledger for every channel (invariant 9). A sale is born
-- complete with its invoice in one command; a parked cart is not a sale.
-- ---------------------------------------------------------------------------
create table app.sales (
  id uuid primary key,
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  channel text not null check (channel in ('pos', 'online', 'repair')),
  register_id uuid,
  shift_id uuid,
  member_id uuid not null,
  parked_cart_id uuid,
  completed_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (register_id, shop_id, branch_id) references app.registers (id, shop_id, branch_id),
  foreign key (shift_id, shop_id, branch_id) references app.shifts (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  -- An in-store sale is on its drawer's shift, whatever the tender (invariant 6).
  check (channel <> 'pos' or (register_id is not null and shift_id is not null))
);
create index sales_shift on app.sales (shift_id) where shift_id is not null;
create index sales_shop_completed on app.sales (shop_id, completed_at desc);

-- A cart put aside (CartLineInput[] as sent). It holds no stock.
create table app.parked_carts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 200),
  label text check (char_length(label) between 1 and 120),
  note text check (char_length(note) between 1 and 500),
  member_id uuid not null,
  parked_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index parked_carts_branch on app.parked_carts (branch_id, parked_at desc);
create index parked_carts_shop on app.parked_carts (shop_id);

-- ---------------------------------------------------------------------------
-- Tax documents (1.10, 3.1): issued once, never changed (invariant 4). The
-- fields ZATCA's phase 2 needs are captured at issue; content_hash is the
-- SHA-256 of the document and its lines (private.tax_document_content), which
-- the invariants recompute. Numbers come from the branch's issuing unit,
-- gapless (invariant 5). Money as private.price_lines computed it (1.7).
-- ---------------------------------------------------------------------------
create table app.tax_documents (
  id uuid primary key,
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  sale_id uuid,
  type_code int not null check (type_code in (388, 381, 383, 386)),
  subtype text not null check (subtype in ('simplified', 'standard')),
  uuid uuid not null unique,
  issuing_unit_id uuid not null,
  document_no text not null,
  icv bigint not null check (icv >= 1),
  issued_at timestamptz not null,
  supply_date date,
  seller_snapshot jsonb not null check (jsonb_typeof(seller_snapshot) = 'object'),
  buyer_snapshot jsonb check (jsonb_typeof(buyer_snapshot) = 'object'),
  billing_reference jsonb check (jsonb_typeof(billing_reference) in ('object', 'array')),
  reason_code text check (char_length(reason_code) between 1 and 40),
  reason_text text check (char_length(reason_text) between 1 and 500),
  doc_discount_reason text check (char_length(doc_discount_reason) between 1 and 500),
  prices_include_vat boolean not null,
  vat_registered boolean not null,
  gross bigint not null check (gross >= 0),
  discount_total bigint not null check (discount_total >= 0),
  net_total bigint not null check (net_total >= 0),
  vat_lines_total bigint not null check (vat_lines_total >= 0),
  vat_total bigint not null check (vat_total >= 0),
  vat_adjustment bigint not null,
  total_with_vat bigint not null,
  payable_rounding bigint not null,
  prepaid_amount bigint not null check (prepaid_amount >= 0),
  amount_due bigint not null check (amount_due >= 0),
  categories jsonb not null check (jsonb_typeof(categories) = 'array'),
  payment_means text[] not null,
  content_hash bytea not null,
  member_id uuid not null,
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  unique (issuing_unit_id, document_no),
  unique (issuing_unit_id, icv),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (sale_id, shop_id, branch_id) references app.sales (id, shop_id, branch_id),
  foreign key (issuing_unit_id, shop_id) references app.issuing_units (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check (total_with_vat = net_total + vat_total),
  check (payable_rounding = -vat_adjustment),
  check (amount_due = total_with_vat - prepaid_amount + payable_rounding),
  check (type_code <> 388 or sale_id is not null),
  check (subtype = 'simplified' or buyer_snapshot is not null),
  check (type_code not in (381, 383) or (billing_reference is not null and reason_text is not null)),
  check (vat_registered or vat_total = 0)
);
create index tax_documents_shop_issued on app.tax_documents (shop_id, issued_at desc, id desc);
create index tax_documents_branch_issued on app.tax_documents (branch_id, issued_at desc);
create index tax_documents_sale on app.tax_documents (sale_id) where sale_id is not null;
create index tax_documents_no on app.tax_documents (shop_id, upper(document_no));

-- A line as private.price_lines priced it. A device's line names it, and its
-- description carries the IMEI or serial number (what the receipt prints).
create table app.tax_document_lines (
  id uuid primary key,
  shop_id uuid not null,
  branch_id uuid not null,
  document_id uuid not null,
  line_no int not null check (line_no >= 1),
  variant_id uuid not null,
  unit_id uuid,
  description text not null check (char_length(description) between 1 and 300),
  qty int not null check (qty >= 1),
  unit_price bigint not null check (unit_price >= 0),
  gross bigint not null,
  line_discount bigint not null check (line_discount >= 0),
  doc_discount bigint not null check (doc_discount >= 0),
  discount bigint not null,
  amount bigint not null check (amount >= 0),
  net bigint not null check (net >= 0),
  vat bigint not null check (vat >= 0),
  total bigint not null,
  vat_rate_bp int not null,
  tax_category text not null check (tax_category in ('S', 'Z', 'E', 'O')),
  discount_reason text check (char_length(discount_reason) between 1 and 500),
  original_line_id uuid,
  unique (document_id, line_no),
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  foreign key (document_id, shop_id, branch_id) references app.tax_documents (id, shop_id, branch_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (original_line_id, shop_id) references app.tax_document_lines (id, shop_id),
  check (gross = unit_price * qty),
  check (discount = line_discount + doc_discount),
  check (amount = gross - discount),
  check (total = net + vat),
  check ((tax_category = 'S') = (vat_rate_bp = 1500) and (tax_category = 'S' or vat_rate_bp = 0)),
  check (unit_id is null or qty = 1)
);
create index tax_document_lines_shop on app.tax_document_lines (shop_id);
create index tax_document_lines_unit on app.tax_document_lines (unit_id) where unit_id is not null;

-- What a line cost the shop when it was sold (1.11): readable with cost.view
-- only (invariant 12). unit_cost is per unit; cost = unit_cost * qty.
create table app.line_costs (
  line_id uuid primary key,
  shop_id uuid not null,
  branch_id uuid not null,
  unit_cost bigint not null check (unit_cost >= 0),
  cost bigint not null check (cost >= 0),
  foreign key (line_id, shop_id, branch_id) references app.tax_document_lines (id, shop_id, branch_id)
);
create index line_costs_shop on app.line_costs (shop_id);

-- Payments (1.12). No fee or surcharge on any of them (invariant 16). Cash
-- belongs to an open shift (invariant 6); so do the other tenders taken at a
-- drawer with a shift, which its count checks. The deferred trigger below
-- holds the sum to the document's amount due at commit.
create table app.payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null,
  branch_id uuid not null,
  document_id uuid not null,
  shift_id uuid,
  direction text not null check (direction in ('in', 'out')),
  tender text not null check (tender in (
    'cash', 'card', 'bank_transfer', 'store_credit', 'trade_in', 'online_card', 'cod', 'tabby', 'tamara')),
  amount bigint not null check (amount > 0),
  tendered bigint,
  change_given bigint,
  reference text check (char_length(reference) between 1 and 120),
  card_network text check (card_network in ('mada', 'visa', 'mastercard', 'amex', 'other')),
  trade_in_id uuid,
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  foreign key (document_id, shop_id, branch_id) references app.tax_documents (id, shop_id, branch_id),
  foreign key (shift_id, shop_id, branch_id) references app.shifts (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check (tender <> 'cash' or shift_id is not null),
  check ((tender = 'cash' and direction = 'in') = (tendered is not null)),
  check ((tendered is null) = (change_given is null)),
  check (tendered is null or (tendered >= amount and change_given = tendered - amount)),
  check ((tender = 'card') = (card_network is not null)),
  check (tender <> 'bank_transfer' or reference is not null),
  check ((tender = 'trade_in') = (trade_in_id is not null))
);
create index payments_document on app.payments (document_id);
create index payments_shift on app.payments (shift_id) where shift_id is not null;
create index payments_shop on app.payments (shop_id);

-- A device's active sale: at most one (contracts 1.11, the backstop of the
-- conditional update in complete_sale). A return sets returned_at (M3).
create table app.unit_sales (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  unit_id uuid not null,
  sale_id uuid not null,
  line_id uuid not null,
  sold_at timestamptz not null default private.clock_now(),
  returned_at timestamptz,
  unique (line_id),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (sale_id, shop_id, branch_id) references app.sales (id, shop_id, branch_id),
  foreign key (line_id, shop_id, branch_id) references app.tax_document_lines (id, shop_id, branch_id),
  check (returned_at is null or returned_at >= sold_at)
);
create unique index unit_sales_active on app.unit_sales (unit_id) where returned_at is null;
create index unit_sales_shop on app.unit_sales (shop_id);
create index unit_sales_sale on app.unit_sales (sale_id);

-- ZATCA's state per attempt (3.1, the second machine). The document does not
-- change; this does. Attempt 1 carries the document's UUID and ICV; a retry
-- after a technical rejection (phase 6) takes new ones, same number.
create table app.zatca_documents (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  document_id uuid not null,
  attempt int not null check (attempt >= 1),
  uuid uuid not null unique,
  icv bigint not null check (icv >= 1),
  issuing_unit_id uuid not null,
  pih text,
  invoice_hash text,
  qr_tlv text,
  xml_path text check (char_length(xml_path) <= 300),
  status text not null check (status in (
    'queued', 'signed', 'simulated', 'reported', 'reported_with_warnings', 'cleared', 'cleared_with_warnings',
    'reported_without_clearance', 'rejected')),
  simulated boolean not null default false,
  warnings jsonb check (jsonb_typeof(warnings) = 'array'),
  errors jsonb check (jsonb_typeof(errors) = 'array'),
  claimed_until timestamptz,
  submitted_at timestamptz,
  result_at timestamptz,
  created_at timestamptz not null default private.clock_now(),
  unique (document_id, attempt),
  unique (issuing_unit_id, icv),
  foreign key (document_id, shop_id, branch_id) references app.tax_documents (id, shop_id, branch_id),
  foreign key (issuing_unit_id, shop_id) references app.issuing_units (id, shop_id),
  check (simulated = (status = 'simulated')),
  check (status = 'queued' or invoice_hash is not null)
);
create index zatca_documents_unit on app.zatca_documents (issuing_unit_id, icv);
create index zatca_documents_shop on app.zatca_documents (shop_id, status);

-- Work for the server's services: ZATCA signing and messages. Service only:
-- row level security is on and no API role reads it.
create table app.outbox (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null references app.shops (id),
  kind text not null check (kind in ('zatca_sign', 'receipt_message')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  available_at timestamptz not null default private.clock_now(),
  claimed_until timestamptz,
  attempts int not null default 0 check (attempts >= 0),
  done_at timestamptz,
  created_at timestamptz not null default private.clock_now()
);
create index outbox_pending on app.outbox (kind, available_at) where done_at is null;
create index outbox_shop on app.outbox (shop_id);

-- Messages to customers (1.9): a receipt is a service message, one credit.
-- A message about a document is the document's branch's, so its members
-- alone read it (2.3); one with no branch (a campaign's, M10) names no
-- document.
create table app.messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid,
  channel text not null check (channel in ('whatsapp', 'sms')),
  kind text not null check (kind in ('utility', 'marketing')),
  template text not null check (template ~ '^[a-z_]{1,40}$'),
  to_phone text not null check (to_phone ~ '^\+9665[0-9]{8}$'),
  params jsonb not null check (jsonb_typeof(params) = 'object'),
  document_id uuid,
  status text not null check (status in ('queued', 'claimed', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  member_id uuid,
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (document_id, shop_id, branch_id) references app.tax_documents (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check (document_id is null or branch_id is not null)
);
create index messages_shop on app.messages (shop_id, created_at desc);

-- The day's numbers per branch («اليوم», 1.14): a projection the commands
-- keep in the same transaction, rebuilt from the documents and shifts by the
-- invariants. The day is the shop's (1.8). Costs are not here: profit is read
-- from line_costs, under cost.view.
create table app.daily_stats (
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  day date not null,
  sales_count int not null default 0 check (sales_count >= 0),
  sales_amount bigint not null default 0 check (sales_amount >= 0),
  net_total bigint not null default 0 check (net_total >= 0),
  vat_total bigint not null default 0 check (vat_total >= 0),
  discount_total bigint not null default 0 check (discount_total >= 0),
  returns_count int not null default 0 check (returns_count >= 0),
  returns_amount bigint not null default 0 check (returns_amount >= 0),
  by_tender jsonb not null default '{}'::jsonb check (jsonb_typeof(by_tender) = 'object'),
  shifts_closed int not null default 0 check (shifts_closed >= 0),
  shift_variance bigint not null default 0,
  updated_at timestamptz not null default private.clock_now(),
  primary key (shop_id, branch_id, day),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id)
);
create index daily_stats_branch on app.daily_stats (branch_id, day);

-- ---------------------------------------------------------------------------
-- Guards. Ledgers and issued documents are append-only (1.10, invariant 4).
-- ---------------------------------------------------------------------------
select private.make_append_only('app.shift_counts');
select private.make_append_only('app.cash_movements');
select private.make_append_only('app.sales');
select private.make_append_only('app.tax_documents');
select private.make_append_only('app.tax_document_lines');
select private.make_append_only('app.line_costs');
select private.make_append_only('app.payments');

-- A shift moves only along 3.4, and a closed one never again (invariant 7).
create function private.guard_shift() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.shifts', 'op', 'delete')::text;
  end if;
  if old.status = 'closed' then
    raise exception using errcode = 'P0001', message = 'shift_closed',
      detail = jsonb_build_object('shift_id', old.id)::text;
  end if;
  if new.id <> old.id or new.shop_id <> old.shop_id or new.branch_id <> old.branch_id
     or new.register_id <> old.register_id or new.shift_no <> old.shift_no or new.opened_by <> old.opened_by
     or new.opened_at <> old.opened_at or new.opening_counted <> old.opening_counted
     or new.expected_opening <> old.expected_opening or new.recount_no < old.recount_no
     or not (new.status = old.status
             or (old.status, new.status) in (('open', 'counted'), ('counted', 'recount_requested'),
                                             ('recount_requested', 'counted'), ('counted', 'closed'))) then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.shifts', 'op', 'update', 'shift_id', old.id)::text;
  end if;
  return new;
end
$$;
create trigger guard_shift before update or delete on app.shifts
  for each row execute function private.guard_shift();
create trigger forbid_truncate before truncate on app.shifts
  for each statement execute function private.forbid_change();

-- Nothing lands on a closed shift (invariant 7), and only the close's own
-- movements on a counted one: a payment or a movement needs it open.
create function private.guard_shift_activity() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
begin
  if new.shift_id is null then
    return new;
  end if;
  select s.status into v_status from app.shifts s where s.id = new.shift_id;
  if v_status = 'closed' then
    raise exception using errcode = 'P0001', message = 'shift_closed',
      detail = jsonb_build_object('shift_id', new.shift_id)::text;
  end if;
  if tg_table_name <> 'shift_counts' and v_status <> 'open'
     and not coalesce((to_jsonb(new) ->> 'at_close')::boolean, false) then
    raise exception using errcode = 'P0001', message = 'shift_counted',
      detail = jsonb_build_object('shift_id', new.shift_id)::text;
  end if;
  return new;
end
$$;
create trigger guard_shift_activity before insert on app.payments
  for each row execute function private.guard_shift_activity();
create trigger guard_shift_activity before insert on app.cash_movements
  for each row execute function private.guard_shift_activity();
create trigger guard_shift_activity before insert on app.shift_counts
  for each row execute function private.guard_shift_activity();

-- The payments of a document equal its amount due, at commit (1.12,
-- invariant 6): in for 388, 383 and 386, out for 381.
create function private.check_document_payments() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc uuid := case tg_table_name when 'tax_documents' then (to_jsonb(new) ->> 'id')::uuid
                                   else (to_jsonb(new) ->> 'document_id')::uuid end;
  d app.tax_documents;
  v_in bigint;
  v_out bigint;
begin
  select * into d from app.tax_documents x where x.id = v_doc;
  if not found then
    return null;
  end if;
  select coalesce(sum(p.amount) filter (where p.direction = 'in'), 0),
         coalesce(sum(p.amount) filter (where p.direction = 'out'), 0)
    into v_in, v_out
    from app.payments p
   where p.document_id = v_doc;
  if (d.type_code = 381 and (v_out <> d.amount_due or v_in <> 0))
     or (d.type_code <> 381 and (v_in <> d.amount_due or v_out <> 0)) then
    raise exception using errcode = 'P0001', message = 'payments_mismatch',
      detail = jsonb_build_object(
        'document_id', d.id,
        'remaining', d.amount_due - case when d.type_code = 381 then v_out else v_in end)::text;
  end if;
  return null;
end
$$;
create constraint trigger check_payments after insert on app.tax_documents
  deferrable initially deferred for each row execute function private.check_document_payments();
create constraint trigger check_payments after insert on app.payments
  deferrable initially deferred for each row execute function private.check_document_payments();

-- A device's sale link: only its return may be recorded, once.
create function private.guard_unit_sale() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.returned_at is not null
     or new.id <> old.id or new.shop_id <> old.shop_id or new.branch_id <> old.branch_id
     or new.unit_id <> old.unit_id or new.sale_id <> old.sale_id or new.line_id <> old.line_id
     or new.sold_at <> old.sold_at then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.unit_sales', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;
create trigger guard_unit_sale before update or delete on app.unit_sales
  for each row execute function private.guard_unit_sale();
create trigger forbid_truncate before truncate on app.unit_sales
  for each statement execute function private.forbid_change();

-- An attempt keeps its identity, and its hash once set.
create function private.guard_zatca_document() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE'
     or new.id <> old.id or new.shop_id <> old.shop_id or new.branch_id <> old.branch_id
     or new.document_id <> old.document_id or new.attempt <> old.attempt or new.uuid <> old.uuid
     or new.icv <> old.icv or new.issuing_unit_id <> old.issuing_unit_id or new.created_at <> old.created_at
     or (old.pih is not null and new.pih is distinct from old.pih)
     or (old.invoice_hash is not null and new.invoice_hash is distinct from old.invoice_hash) then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.zatca_documents', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;
create trigger guard_zatca_document before update or delete on app.zatca_documents
  for each row execute function private.guard_zatca_document();
create trigger forbid_truncate before truncate on app.zatca_documents
  for each statement execute function private.forbid_change();

-- ---------------------------------------------------------------------------
-- Row level security (2.3, D32): a branch's sales, shifts and cash for the
-- members of that branch; line costs with cost.view as well (invariant 12).
-- The outbox is the services': no policy, no grant.
-- ---------------------------------------------------------------------------
alter table app.shifts enable row level security;
alter table app.shift_counts enable row level security;
alter table app.cash_movements enable row level security;
alter table app.sales enable row level security;
alter table app.parked_carts enable row level security;
alter table app.tax_documents enable row level security;
alter table app.tax_document_lines enable row level security;
alter table app.line_costs enable row level security;
alter table app.payments enable row level security;
alter table app.unit_sales enable row level security;
alter table app.zatca_documents enable row level security;
alter table app.outbox enable row level security;
alter table app.messages enable row level security;
alter table app.daily_stats enable row level security;

create policy member_read on app.shifts for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.shift_counts for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.cash_movements for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.sales for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.parked_carts for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.tax_documents for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.tax_document_lines for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy cost_read on app.line_costs for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('cost.view'))::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.payments for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.unit_sales for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.zatca_documents for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
-- A message of no branch (a campaign, M10) is the shop's.
create policy member_read on app.messages for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and (branch_id is null or branch_id = any ((select private.my_branch_ids())::uuid[])));
create policy member_read on app.daily_stats for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));

grant select on
  app.shifts, app.shift_counts, app.cash_movements, app.sales, app.parked_carts, app.tax_documents,
  app.tax_document_lines, app.line_costs, app.payments, app.unit_sales, app.zatca_documents, app.messages,
  app.daily_stats
to authenticated;

-- ---------------------------------------------------------------------------
-- Shared helpers: numbering, the shift's ledger, and the cart, which
-- price_cart (as the member, under row level security) and complete_sale
-- (as the definer) read the same way.
-- ---------------------------------------------------------------------------

-- SH-000001 per shop, taken last (1.11).
create function private.next_shift_no(p_shop uuid) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.doc_counters (shop_id, kind, prefix)
  values (p_shop, 'shift', 'SH')
  on conflict (shop_id, kind) do nothing;
  return private.next_doc_counter(p_shop, 'shift');
end
$$;

-- A shift of the shop, locked, in a branch the caller may use (2.3).
create function private.lock_shift(p_shop uuid, p_id uuid) returns app.shifts
language plpgsql security definer set search_path = ''
as $$
declare
  s app.shifts;
begin
  select * into s from app.shifts x where x.id = p_id and x.shop_id = p_shop for no key update;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'shift', 'id', p_id));
  end if;
  perform private.require_branch_access(p_shop, s.branch_id);
  return s;
end
$$;

-- The cash a shift's drawer should hold: its movements and its cash payments.
create function private.shift_cash(p_shift uuid) returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce((select sum(case m.direction when 'in' then m.amount else -m.amount end)
                     from app.cash_movements m where m.shift_id = p_shift), 0)
       + coalesce((select sum(case p.direction when 'in' then p.amount else -p.amount end)
                     from app.payments p where p.shift_id = p_shift and p.tender = 'cash'), 0)
$$;

-- Per tender, what came in and went out of a shift before its count: cash
-- with its movements, always first; the other tenders taken on it. [{
-- tender, in, out, expected }]. The close's own movements are not in it. As
-- the caller: get_shift reads it under row level security.
create function private.shift_totals(p_shift uuid) returns jsonb
language sql stable set search_path = ''
as $$
  with t as (
    select 'cash'::text as tender, m.direction, m.amount
      from app.cash_movements m
     where m.shift_id = p_shift and not m.at_close
    union all
    select p.tender, p.direction, p.amount from app.payments p where p.shift_id = p_shift
  ), g as (
    select k.tender,
           coalesce(sum(t.amount) filter (where t.direction = 'in'), 0) as amt_in,
           coalesce(sum(t.amount) filter (where t.direction = 'out'), 0) as amt_out
      from (select 'cash'::text as tender union select t2.tender from t t2) k
      left join t on t.tender = k.tender
     group by k.tender
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'tender', g.tender, 'in', g.amt_in, 'out', g.amt_out, 'expected', g.amt_in - g.amt_out)
           order by coalesce(array_position(array['cash', 'card', 'bank_transfer'], g.tender), 9), g.tender), '[]'::jsonb)
    from g
$$;

-- A shift its cashier may not close alone (3.4): recounted, or with any
-- count outside the tolerance, even one a later count matched. Every count
-- stays in the shift's history. As the caller: get_today reads it under row
-- level security.
create function private.shift_needs_review(p_shift uuid) returns boolean
language sql stable set search_path = ''
as $$
  select s.recount_no > 0
         or exists (select 1 from app.shift_counts c where c.shift_id = s.id and not c.within_tolerance)
    from app.shifts s
   where s.id = p_shift
$$;

-- A shop setting (update_settings, M0), else its default.
create function private.shop_setting(p_shop uuid, p_section text, p_key text) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(
    (select x.config -> p_key from app.shop_settings x where x.shop_id = p_shop and x.section = p_section),
    private.settings_defaults() -> p_section -> p_key)
$$;

-- LineDiscount = { kind: 'amount'|'percent', value, reason? } (1.13): value
-- is money or basis points.
create function private.read_line_discount(p jsonb, p_key text, p_path text default '') returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  v_path text := p_path || p_key || '.';
  v_kind text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return null;
  end if;
  perform private.check_fields(v, array['kind', 'value', 'reason'], v_path);
  v_kind := private.get_enum(v, 'kind', true, array['amount', 'percent'], v_path);
  return jsonb_build_object(
    'kind', v_kind,
    'value', private.get_int(v, 'value', true, 0, case when v_kind = 'percent' then 10000 end, v_path),
    'reason', private.get_text(v, 'reason', false, 500, v_path));
end
$$;

-- CartLineInput[] (1.13), checked for shape: [{ line_no, variant_id,
-- unit_id, qty, discount, price_override }]. A device's line is one device.
create function private.cart_parse(p_lines jsonb) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_line jsonb;
  v_path text;
  v_variant uuid;
  v_unit uuid;
  v_qty bigint;
  v_override bigint;
  v_units uuid[] := '{}';
  v_out jsonb := '[]'::jsonb;
  i int;
begin
  if p_lines is null or jsonb_typeof(p_lines) = 'null' then
    perform private.invalid('lines', 'required');
  end if;
  if jsonb_typeof(p_lines) <> 'array' then
    perform private.invalid('lines', 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(p_lines) = 0 then
    perform private.raise('cart_empty');
  end if;
  if jsonb_array_length(p_lines) > 200 then
    perform private.invalid('lines', 'max_items', to_jsonb(200));
  end if;
  for i in 0 .. jsonb_array_length(p_lines) - 1 loop
    v_path := 'lines[' || i || '].';
    v_line := private.require_object(p_lines -> i, 'lines[' || i || ']');
    perform private.check_fields(v_line, array['variant_id', 'unit_id', 'qty', 'discount', 'price_override'], v_path);
    v_variant := private.get_uuid(v_line, 'variant_id', false, v_path);
    v_unit := private.get_uuid(v_line, 'unit_id', false, v_path);
    if v_variant is null and v_unit is null then
      perform private.invalid(v_path || 'variant_id', 'required');
    end if;
    v_qty := private.get_int(v_line, 'qty', true, 1, 100000, v_path);
    if v_unit is not null and v_qty <> 1 then
      perform private.invalid(v_path || 'qty', 'max', to_jsonb(1));
    end if;
    if v_unit = any (v_units) then
      perform private.invalid(v_path || 'unit_id', 'duplicate');
    end if;
    if v_unit is not null then
      v_units := v_units || v_unit;
    end if;
    v_override := private.get_int(v_line, 'price_override', false, 0, null, v_path);
    if v_override > 10000000 then
      perform private.raise('amount_out_of_range', jsonb_build_object('field', v_path || 'price_override', 'max', 10000000));
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'line_no', i + 1, 'variant_id', v_variant, 'unit_id', v_unit, 'qty', v_qty,
      'discount', private.read_line_discount(v_line, 'discount', v_path), 'price_override', v_override));
  end loop;
  return v_out;
end
$$;

-- The parsed cart against the catalog and the branch's stock. Each line:
-- { line_no, variant_id, unit_id, pick, tracking, condition, grade, label,
-- description, qty, shelf_price, unit_price, overridden, line_discount,
-- line_bp, discount_reason, tax_category, vat_rate_bp }. A new device sold by variant
-- has pick = true and no unit yet (complete_sale picks it). What is not the
-- shop's raises; what is not available here raises when p_strict, and is
-- returned in errors [{ line_no, key, details }] otherwise (price_cart).
-- p_vat is the shop's registration as the caller read it: complete_sale
-- reads it once, from the shop's row it holds (1.11), so the invoice and
-- its lines agree on it. As the caller: price_cart reads under row level
-- security.
create function private.cart_resolve(p_shop uuid, p_branch uuid, p_lines jsonb, p_strict boolean, p_vat boolean)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  r record;
  u app.device_units;
  v app.variants;
  x app.products;
  v_path text;
  v_used jsonb := '{}'::jsonb;
  v_avail bigint;
  v_shelf bigint;
  v_price bigint;
  v_gross bigint;
  v_ldisc bigint;
  v_cat text;
  v_label text;
  v_err text;
  v_details jsonb;
  v_errors jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_named uuid[];
  v_bp int;
begin
  -- The devices the cart names are not there for its other lines to pick.
  select coalesce(array_agg((e.value ->> 'unit_id')::uuid), '{}') into v_named
    from jsonb_array_elements(p_lines) e
   where e.value ->> 'unit_id' is not null;
  for r in
    select (e.value ->> 'line_no')::int as line_no, (e.value ->> 'variant_id')::uuid as variant_id,
           (e.value ->> 'unit_id')::uuid as unit_id, (e.value ->> 'qty')::int as qty, e.value -> 'discount' as discount,
           (e.value ->> 'price_override')::bigint as price_override
      from jsonb_array_elements(p_lines) e
     order by (e.value ->> 'line_no')::int
  loop
    v_path := 'lines[' || (r.line_no - 1) || '].';
    v_err := null;
    v_details := null;
    u := null;
    if r.unit_id is not null then
      select * into u from app.device_units d where d.id = r.unit_id and d.shop_id = p_shop;
      if not found then
        perform private.raise('not_found', jsonb_build_object('entity', 'unit', 'id', r.unit_id, 'field', v_path || 'unit_id'));
      end if;
      if r.variant_id is not null and r.variant_id <> u.variant_id then
        perform private.invalid(v_path || 'variant_id', 'unit_variant');
      end if;
    end if;
    select * into v from app.variants w where w.id = coalesce(u.variant_id, r.variant_id) and w.shop_id = p_shop;
    if not found then
      perform private.raise('not_found', jsonb_build_object('entity', 'variant', 'id', r.variant_id, 'field', v_path || 'variant_id'));
    end if;
    select * into x from app.products y where y.id = v.product_id;
    if v.archived_at is not null or x.archived_at is not null then
      perform private.raise('state_conflict', jsonb_build_object(
        'action', 'sell', 'entity', 'variant', 'state', 'archived', 'field', v_path || 'variant_id'));
    end if;

    if x.tracking = 'serialized' and u.id is not null then
      if u.status <> 'in_stock' then
        v_err := 'unit_not_available';
        v_details := jsonb_build_object('status', u.status, 'unit_id', u.id, 'line_no', r.line_no);
      elsif u.branch_id <> p_branch then
        v_err := 'unit_wrong_branch';
        v_details := jsonb_build_object(
          'branch', (select b.code from app.branches b where b.id = u.branch_id), 'unit_id', u.id, 'line_no', r.line_no);
      end if;
    elsif x.tracking = 'serialized' then
      -- A new sealed device, picked by variant when the sale completes.
      if r.qty <> 1 then
        perform private.invalid(v_path || 'qty', 'max', to_jsonb(1));
      end if;
      v_avail := (select count(*) from app.device_units d
                   where d.variant_id = v.id and d.branch_id = p_branch and d.status = 'in_stock' and d.condition = 'new'
                     and d.id <> all (v_named))
               - coalesce((v_used ->> v.id::text)::bigint, 0);
      if v_avail < 1 then
        v_err := 'insufficient_stock';
        v_details := jsonb_build_object('available', greatest(v_avail, 0), 'variant_id', v.id, 'line_no', r.line_no);
      end if;
    elsif x.tracking = 'quantity' then
      v_avail := coalesce((select l.on_hand - l.reserved from app.stock_levels l
                            where l.variant_id = v.id and l.branch_id = p_branch), 0)
               - coalesce((v_used ->> v.id::text)::bigint, 0);
      if r.qty > v_avail then
        v_err := 'insufficient_stock';
        v_details := jsonb_build_object('available', greatest(v_avail, 0), 'variant_id', v.id, 'line_no', r.line_no);
      end if;
    end if;
    if x.tracking <> 'none' and u.id is null then
      v_used := v_used || jsonb_build_object(v.id::text, coalesce((v_used ->> v.id::text)::bigint, 0) + r.qty);
    end if;
    if v_err is not null then
      if p_strict then
        perform private.raise(v_err, v_details);
      end if;
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('line_no', r.line_no, 'key', v_err, 'details', v_details));
    end if;

    v_shelf := coalesce(u.price, v.price);
    v_price := coalesce(r.price_override, v_shelf);
    v_gross := v_price * r.qty;
    v_ldisc := case r.discount ->> 'kind'
                 when 'amount' then (r.discount ->> 'value')::bigint
                 when 'percent' then private.percent_of(v_gross, (r.discount ->> 'value')::int)
                 else 0 end;
    if v_ldisc > v_gross then
      perform private.raise('discount_invalid', jsonb_build_object('line', r.line_no, 'field', v_path || 'discount'));
    end if;
    -- The share of the line given away, as asked: pos.discount's limit.
    v_bp := case when r.discount ->> 'kind' = 'percent' then (r.discount ->> 'value')::int
                 when v_ldisc > 0 then div(v_ldisc::numeric * 10000 + v_gross - 1, v_gross)::int
                 else 0 end;
    v_cat := case when p_vat then v.tax_category else 'O' end;
    v_label := private.variant_label(x.name, v.storage, v.color, v.region);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'line_no', r.line_no, 'variant_id', v.id, 'unit_id', u.id, 'pick', x.tracking = 'serialized' and u.id is null,
      'tracking', x.tracking, 'condition', coalesce(u.condition, case when x.tracking = 'serialized' then 'new' end),
      'grade', u.grade, 'label', v_label,
      'description', v_label || case when u.id is null then ''
                                     when u.imei1 is not null then ' · IMEI ' || u.imei1
                                     else ' · S/N ' || u.serial_no end,
      'qty', r.qty, 'shelf_price', v_shelf, 'unit_price', v_price,
      'overridden', r.price_override is not null and r.price_override <> v_shelf,
      'line_discount', v_ldisc, 'line_bp', v_bp, 'discount_reason', r.discount ->> 'reason',
      'tax_category', v_cat, 'vat_rate_bp', case when v_cat = 'S' then 1500 else 0 end));
  end loop;
  return jsonb_build_object('lines', v_out, 'errors', v_errors);
end
$$;

-- The resolved cart through private.price_lines, the only place money is
-- computed (1.7, invariant 8). The document discount is an amount, or a
-- percent of the lines after their own discounts. Returns { lines:
-- PricedLine[] (with line_discount, doc_discount and discount_reason for the
-- document's lines), totals, categories, doc_discount, discount_bp,
-- overrides }.
--
-- discount_bp is what pos.discount's limit is checked against: the largest
-- share of one line's price given away, from what was asked (a line's
-- percent, or its amount over its gross; the same for the document's), with
-- both discounts on a line compounded: 5% on the line and 5% on the
-- document is 975. Asked, not allocated: the halala the largest remainder
-- gives a line does not tip a 5% discount over a 5% limit.
create function private.cart_price(p_lines jsonb, p_doc_discount jsonb, p_incl boolean) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_base bigint;
  v_doc bigint;
  v_doc_bp int;
  v_priced jsonb;
begin
  select coalesce(sum((l ->> 'unit_price')::bigint * (l ->> 'qty')::bigint - (l ->> 'line_discount')::bigint), 0)
    into v_base
    from jsonb_array_elements(p_lines) l;
  v_doc := case p_doc_discount ->> 'kind'
             when 'amount' then (p_doc_discount ->> 'value')::bigint
             when 'percent' then private.percent_of(v_base, (p_doc_discount ->> 'value')::int)
             else 0 end;
  -- Over the lines it discounts, before its share is taken: a share is at
  -- most 10,000 basis points, and an amount of 10^15 would not fit an int.
  if v_doc > v_base then
    perform private.raise('discount_invalid', jsonb_build_object('field', 'doc_discount'));
  end if;
  v_doc_bp := case when p_doc_discount ->> 'kind' = 'percent' then (p_doc_discount ->> 'value')::int
                   when v_doc > 0 and v_base > 0 then div(v_doc::numeric * 10000 + v_base - 1, v_base)::int
                   else 0 end;
  v_priced := private.price_lines(
    (select jsonb_agg(jsonb_build_object(
              'unit_price', l -> 'unit_price', 'qty', l -> 'qty', 'line_discount', l -> 'line_discount',
              'tax_category', l -> 'tax_category', 'vat_rate_bp', l -> 'vat_rate_bp')
            order by (l ->> 'line_no')::int)
       from jsonb_array_elements(p_lines) l),
    jsonb_build_object('prices_include_vat', p_incl, 'doc_discount', v_doc));
  return jsonb_build_object(
    'lines', (
      select jsonb_agg(jsonb_build_object(
               'line_no', (l ->> 'line_no')::int, 'variant_id', l -> 'variant_id', 'unit_id', l -> 'unit_id',
               'description', l -> 'description', 'qty', pl -> 'qty', 'unit_price', pl -> 'unit_price',
               'gross', pl -> 'gross', 'line_discount', pl -> 'line_discount', 'doc_discount', pl -> 'doc_discount',
               'discount', pl -> 'discount', 'amount', pl -> 'amount', 'net', pl -> 'net', 'vat', pl -> 'vat',
               'total', pl -> 'total', 'vat_rate_bp', pl -> 'vat_rate_bp', 'tax_category', pl -> 'tax_category',
               'discount_reason', l -> 'discount_reason', 'promotion_ids', '[]'::jsonb, 'warnings', '[]'::jsonb)
             order by (l ->> 'line_no')::int)
        from jsonb_array_elements(p_lines) l
        join jsonb_array_elements(v_priced -> 'lines') pl on (pl ->> 'line_no')::int = (l ->> 'line_no')::int),
    'totals', v_priced -> 'totals',
    'categories', v_priced -> 'categories',
    'doc_discount', v_doc,
    'discount_bp', coalesce((
      select max(div(x.lb * 10000 + x.db * 10000 - x.lb * x.db + 9999, 10000))
        from (select (l ->> 'line_bp')::numeric as lb,
                     case when (l ->> 'unit_price')::bigint * (l ->> 'qty')::bigint > (l ->> 'line_discount')::bigint
                          then v_doc_bp else 0 end::numeric as db
                from jsonb_array_elements(p_lines) l
               where (l ->> 'unit_price')::bigint * (l ->> 'qty')::bigint > 0) x), 0),
    'overrides', (select count(*) from jsonb_array_elements(p_lines) l where (l ->> 'overridden')::boolean));
end
$$;

-- What the caller's grant does not cover in this cart and an approval would
-- (price_cart): [{ perm, limit, requested }]. Without the permission at all,
-- complete_sale refuses (permission_denied); that is not listed.
create function private.approvals_needed(p_shop uuid, p_discount_bp int, p_overrides int) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('perm', x.perm, 'limit', x.lim, 'requested', x.req) order by x.perm), '[]'::jsonb)
    from (
      select rp.perm_key as perm, rp.limit_value as lim,
             case when rp.perm_key = 'pos.discount' then p_discount_bp end as req
        from app.memberships m
        join app.role_permissions rp on rp.role_id = m.role_id
       where m.shop_id = p_shop and m.user_id = private.uid() and m.active and not m.is_owner
         and ((rp.perm_key = 'pos.discount' and p_discount_bp > 0
               and (rp.mode = 'approval' or p_discount_bp > coalesce(rp.limit_value, p_discount_bp)))
              or (rp.perm_key = 'pos.price_override' and p_overrides > 0 and rp.mode = 'approval'))
    ) x
$$;

-- The caller's limits at the till (get_pos_context): for discount_bp,
-- cash_move and trade_in_accept, null when there is no limit (the owner, or
-- 'allow' without one), the limit in its unit, or 0 when every use needs an
-- approval or the role does not have it; price_override is 'allow',
-- 'approval' or null.
create function private.pos_limits(p_shop uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'discount_bp', case when m.is_owner then null else nullif(coalesce((
      select case when rp.mode = 'allow' then coalesce(rp.limit_value, -1) else 0 end
        from app.role_permissions rp where rp.role_id = m.role_id and rp.perm_key = 'pos.discount'), 0), -1) end,
    'price_override', case when m.is_owner then 'allow' else (
      select rp.mode from app.role_permissions rp where rp.role_id = m.role_id and rp.perm_key = 'pos.price_override') end,
    'cash_move', case when m.is_owner then null else nullif(coalesce((
      select case when rp.mode = 'allow' then coalesce(rp.limit_value, -1) else 0 end
        from app.role_permissions rp where rp.role_id = m.role_id and rp.perm_key = 'shift.cash_move'), 0), -1) end,
    'trade_in_accept', case when m.is_owner then null else nullif(coalesce((
      select case when rp.mode = 'allow' then coalesce(rp.limit_value, -1) else 0 end
        from app.role_permissions rp where rp.role_id = m.role_id and rp.perm_key = 'trade_in.accept'), 0), -1) end)
    from app.memberships m
   where m.shop_id = p_shop and m.user_id = private.uid() and m.active
$$;

-- Buyer (1.13), for a standard invoice: a name, an identity (the VAT
-- number, else the CR number or another id) and the national address
-- (BR-KSA-63, BR-KSA-81). What is missing is buyer_details_required.
create function private.read_buyer(p jsonb, p_path text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_path text := p_path || '.';
  v_name text;
  v_vat text;
  v_cr text;
  v_other jsonb;
begin
  perform private.require_object(p, p_path);
  perform private.check_fields(p, array['name', 'vat_number', 'cr_number', 'other_id', 'address'], v_path);
  v_name := private.get_text(p, 'name', false, 120, v_path);
  if v_name is null then
    perform private.raise('buyer_details_required', jsonb_build_object('field', v_path || 'name'));
  end if;
  v_vat := private.validate_vat_number(private.get_text(p, 'vat_number', false, 40, v_path), v_path || 'vat_number');
  v_cr := private.validate_cr_number(private.get_text(p, 'cr_number', false, 40, v_path), v_path || 'cr_number');
  if coalesce(jsonb_typeof(p -> 'other_id'), 'null') <> 'null' then
    perform private.check_fields(p -> 'other_id', array['scheme', 'value'], v_path || 'other_id.');
    v_other := jsonb_build_object(
      'scheme', private.get_enum(p -> 'other_id', 'scheme', true,
                                 array['NAT', 'IQA', 'PAS', 'GCC', 'MOM', 'MLS', 'SAG', '700', 'OTH'], v_path || 'other_id.'),
      'value', private.get_text(p -> 'other_id', 'value', true, 40, v_path || 'other_id.'));
  end if;
  if v_vat is null and v_cr is null and v_other is null then
    perform private.raise('buyer_details_required', jsonb_build_object('field', v_path || 'cr_number'));
  end if;
  if coalesce(jsonb_typeof(p -> 'address'), 'null') = 'null' then
    perform private.raise('buyer_details_required', jsonb_build_object('field', v_path || 'address'));
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'name', v_name, 'vat_number', v_vat, 'cr_number', v_cr, 'other_id', v_other,
    'address', private.read_address(p -> 'address', v_path || 'address')));
end
$$;

-- The seller as the document captures it at issue (BG-4): the legal name,
-- the registration numbers, and the branch's national address (else the
-- shop's). From the shop's row as the sale holds it (1.11).
create function private.seller_snapshot(s app.shops, p_branch uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'name', coalesce(s.legal_name, s.trade_name), 'trade_name', s.trade_name, 'vat_number', s.vat_number,
    'cr_number', s.cr_number, 'phone', s.phone, 'address', coalesce(b.address, s.address),
    'branch', jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name))
    from app.branches b
   where b.id = p_branch and b.shop_id = s.id
$$;

-- BT-81 from the tenders: cash 10, card 48, bank transfer 42, others 1.
create function private.payment_means(p_tenders text[]) returns text[]
language sql immutable set search_path = ''
as $$
  select coalesce(array_agg(x.code order by x.code), '{}')
    from (select distinct case t when 'cash' then '10' when 'card' then '48' when 'bank_transfer' then '42' else '1' end as code
            from unnest(p_tenders) as t) x
$$;

-- { tender: amount } + { tender: amount }.
create function private.add_tenders(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.key, x.total), '{}'::jsonb)
    from (select e.key, sum(e.value::bigint) as total
            from (select * from jsonb_each_text(coalesce(a, '{}'::jsonb))
                  union all
                  select * from jsonb_each_text(coalesce(b, '{}'::jsonb))) e
           group by e.key) x
$$;

-- ---------------------------------------------------------------------------
-- The issued document's hash (invariant 4): the document and its lines in
-- one canonical JSON, times in UTC text. complete_sale hashes the rows it is
-- about to insert; the invariants hash the rows in the tables.
-- ---------------------------------------------------------------------------
create function private.tax_line_content(l app.tax_document_lines) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', l.id, 'line_no', l.line_no, 'variant_id', l.variant_id, 'unit_id', l.unit_id, 'description', l.description,
    'qty', l.qty, 'unit_price', l.unit_price, 'gross', l.gross, 'line_discount', l.line_discount,
    'doc_discount', l.doc_discount, 'discount', l.discount, 'amount', l.amount, 'net', l.net, 'vat', l.vat,
    'total', l.total, 'vat_rate_bp', l.vat_rate_bp, 'tax_category', l.tax_category,
    'discount_reason', l.discount_reason, 'original_line_id', l.original_line_id)
$$;

create function private.tax_document_content(d app.tax_documents, p_lines jsonb) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', d.id, 'shop_id', d.shop_id, 'branch_id', d.branch_id, 'sale_id', d.sale_id, 'type_code', d.type_code,
    'subtype', d.subtype, 'uuid', d.uuid, 'issuing_unit_id', d.issuing_unit_id, 'document_no', d.document_no,
    'icv', d.icv, 'issued_at', private.ts_utc(d.issued_at), 'supply_date', d.supply_date,
    'seller', d.seller_snapshot, 'buyer', d.buyer_snapshot, 'billing_reference', d.billing_reference,
    'reason_code', d.reason_code, 'reason_text', d.reason_text, 'doc_discount_reason', d.doc_discount_reason,
    'prices_include_vat', d.prices_include_vat, 'vat_registered', d.vat_registered,
    'totals', jsonb_build_object(
      'gross', d.gross, 'discount_total', d.discount_total, 'net_total', d.net_total,
      'vat_lines_total', d.vat_lines_total, 'vat_total', d.vat_total, 'vat_adjustment', d.vat_adjustment,
      'total_with_vat', d.total_with_vat, 'payable_rounding', d.payable_rounding,
      'prepaid_amount', d.prepaid_amount, 'amount_due', d.amount_due),
    'categories', d.categories, 'payment_means', d.payment_means, 'member_id', d.member_id,
    'lines', p_lines)
$$;

-- p_lines: private.tax_line_content of each line, in line order.
create function private.tax_document_hash(d app.tax_documents, p_lines jsonb) returns bytea
language sql stable set search_path = ''
as $$ select sha256(convert_to(private.tax_document_content(d, p_lines)::text, 'UTF8')) $$;

-- ---------------------------------------------------------------------------
-- ZATCA in the demo (1.10, 3.1): private.zatca_simulate stands in for the
-- signing service inside the issuing command, for units marked 'simulated'.
-- The chain is the real one's: each document's previous invoice hash is the
-- hash before it in the unit, by ICV, starting from ZATCA's initial PIH. The
-- hash itself is a stand-in (not the signed XML's), marked simulated. The QR
-- has the phase-1 tags 1 to 5 and the hash as tag 6.
-- ---------------------------------------------------------------------------
create function private.initial_pih() returns text
language sql immutable set search_path = ''
as $$ select 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==' $$;

create function private.simulated_hash(p_pih text, p_content bytea) returns text
language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(p_pih || ':' || encode(p_content, 'hex'), 'UTF8')), 'base64') $$;

create function private.zatca_simulate(p_document uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d app.tax_documents;
  z app.zatca_documents;
  v_pih text;
  v_hash text;
begin
  select * into d from app.tax_documents x where x.id = p_document;
  select * into z from app.zatca_documents x where x.document_id = p_document order by x.attempt desc limit 1;
  v_pih := coalesce((
    select p.invoice_hash from app.zatca_documents p
     where p.issuing_unit_id = z.issuing_unit_id and p.icv < z.icv and p.invoice_hash is not null
     order by p.icv desc limit 1), private.initial_pih());
  v_hash := private.simulated_hash(v_pih, d.content_hash);
  update app.zatca_documents x
     set pih = v_pih,
         invoice_hash = v_hash,
         qr_tlv = replace(encode(
           decode(private.zatca_qr_tlv(d.seller_snapshot ->> 'name', d.seller_snapshot ->> 'vat_number', d.issued_at,
                                       d.total_with_vat, d.vat_total), 'base64')
           || private.tlv(6, v_hash), 'base64'), E'\n', ''),
         status = 'simulated',
         simulated = true,
         result_at = private.clock_now()
   where x.id = z.id;
end
$$;

-- DocumentSummary (1.13). printable: a simplified invoice once stamped, a
-- standard one once cleared (1.10); simulated ones are both; a shop not
-- registered for VAT has no ZATCA ('not_applicable'). As the caller.
create function private.document_summary(d app.tax_documents) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', d.id, 'type_code', d.type_code, 'subtype', d.subtype, 'document_no', d.document_no,
    'issuing_unit_id', d.issuing_unit_id, 'icv', d.icv, 'uuid', d.uuid, 'issued_at', d.issued_at,
    'totals', jsonb_build_object(
      'gross', d.gross, 'discount_total', d.discount_total, 'net_total', d.net_total,
      'vat_lines_total', d.vat_lines_total, 'vat_total', d.vat_total, 'vat_adjustment', d.vat_adjustment,
      'total_with_vat', d.total_with_vat, 'payable_rounding', d.payable_rounding,
      'prepaid_amount', d.prepaid_amount, 'amount_due', d.amount_due),
    'zatca_status', coalesce(z.status, 'not_applicable'),
    'printable', case
      when z.status is null then true
      when d.subtype = 'simplified' then z.status in ('signed', 'simulated', 'reported', 'reported_with_warnings')
      else z.status in ('simulated', 'cleared', 'cleared_with_warnings', 'reported_without_clearance') end)
    from (select 1) one
    left join lateral (
      select x.status from app.zatca_documents x where x.document_id = d.id order by x.attempt desc limit 1
    ) z on true
$$;

-- ---------------------------------------------------------------------------
-- Documents named by the ledgers: a sale is its invoice's number.
-- ---------------------------------------------------------------------------
create or replace function private.document_no(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'goods_receipt' then (
      select r.receipt_no from app.goods_receipts r where r.id = p_id and r.shop_id = any (private.my_shop_ids()))
    when 'stock_adjustment' then (
      select a.adjustment_no from app.stock_adjustments a where a.id = p_id and a.shop_id = any (private.my_shop_ids()))
    when 'sale' then (
      select d.document_no from app.tax_documents d
       where d.sale_id = p_id and d.type_code = 388 and d.shop_id = any (private.my_shop_ids()))
  end
$$;

-- Attachments of M2's entities: a cash movement's receipt.
create or replace function private.attachment_entity_exists(p_shop uuid, p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'shop' then p_id = p_shop
    when 'product' then exists (select 1 from app.products x where x.id = p_id and x.shop_id = p_shop)
    when 'unit' then exists (select 1 from app.device_units x where x.id = p_id and x.shop_id = p_shop)
    when 'stock_adjustment' then exists (select 1 from app.stock_adjustments x where x.id = p_id and x.shop_id = p_shop)
    when 'cash_movement' then exists (select 1 from app.cash_movements x where x.id = p_id and x.shop_id = p_shop)
    else false
  end
$$;

-- The branch of M2's branch documents too: a cash movement's.
create or replace function private.attachment_entity_branch(p_shop uuid, p_type text, p_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'stock_adjustment' then (select x.branch_id from app.stock_adjustments x where x.id = p_id and x.shop_id = p_shop)
    when 'cash_movement' then (select x.branch_id from app.cash_movements x where x.id = p_id and x.shop_id = p_shop)
  end
$$;

-- ---------------------------------------------------------------------------
-- The day's numbers rebuilt from what they count: invoices (388) by the day
-- they were issued, payments by tender, closed shifts by the day they closed.
-- ---------------------------------------------------------------------------
create function private.daily_stats_rebuild()
returns table (
  shop_id uuid, branch_id uuid, day date, sales_count int, sales_amount bigint, net_total bigint, vat_total bigint,
  discount_total bigint, returns_count int, returns_amount bigint, by_tender jsonb, shifts_closed int,
  shift_variance bigint)
language sql stable security definer set search_path = ''
as $$
  with docs as (
    select d.id, d.shop_id, d.branch_id, (d.issued_at at time zone s.timezone)::date as day,
           d.amount_due, d.net_total, d.vat_total, d.discount_total
      from app.tax_documents d
      join app.shops s on s.id = d.shop_id
     where d.type_code = 388
  ), sold as (
    select x.shop_id, x.branch_id, x.day, count(*)::int as n, sum(x.amount_due)::bigint as amount,
           sum(x.net_total)::bigint as net, sum(x.vat_total)::bigint as vat, sum(x.discount_total)::bigint as discount
      from docs x
     group by 1, 2, 3
  ), tenders as (
    select t.shop_id, t.branch_id, t.day, jsonb_object_agg(t.tender, t.amount) as by_tender
      from (select x.shop_id, x.branch_id, x.day, p.tender, sum(p.amount) as amount
              from docs x
              join app.payments p on p.document_id = x.id and p.direction = 'in'
             group by 1, 2, 3, 4) t
     group by 1, 2, 3
  ), closed as (
    select sh.shop_id, sh.branch_id, (sh.closed_at at time zone s.timezone)::date as day,
           count(*)::int as n, sum(sh.variance)::bigint as variance
      from app.shifts sh
      join app.shops s on s.id = sh.shop_id
     where sh.status = 'closed'
     group by 1, 2, 3
  ), k as (
    select a.shop_id, a.branch_id, a.day from sold a
    union
    select b.shop_id, b.branch_id, b.day from closed b
  )
  select k.shop_id, k.branch_id, k.day, coalesce(a.n, 0), coalesce(a.amount, 0), coalesce(a.net, 0),
         coalesce(a.vat, 0), coalesce(a.discount, 0), 0, 0::bigint, coalesce(t.by_tender, '{}'::jsonb),
         coalesce(c.n, 0), coalesce(c.variance, 0)
    from k
    left join sold a on a.shop_id = k.shop_id and a.branch_id = k.branch_id and a.day = k.day
    left join tenders t on t.shop_id = k.shop_id and t.branch_id = k.branch_id and t.day = k.day
    left join closed c on c.shop_id = k.shop_id and c.branch_id = k.branch_id and c.day = k.day
$$;

-- ---------------------------------------------------------------------------
-- Invariants of M2 (contracts 1.15): 1, 2, 4, 5, 6, 7, 8, 9 and 16, the
-- ZATCA chain and the day's numbers.
-- ---------------------------------------------------------------------------
create function private.invariants_m2()
returns table (invariant text, detail jsonb)
language sql stable security definer set search_path = ''
as $$
  -- 1. A device is sold once: a sold device has one active sale, and an
  -- active sale is of a sold device; the link matches its line.
  select 'I1 sold device and its active sale disagree', jsonb_build_object('unit_id', u.id, 'status', u.status)
    from app.device_units u
   where (u.status = 'sold') <> exists (select 1 from app.unit_sales s where s.unit_id = u.id and s.returned_at is null)
  union all
  select 'I1 device sold twice', jsonb_build_object('unit_id', s.unit_id)
    from app.unit_sales s
   where s.returned_at is null
   group by s.unit_id
  having count(*) > 1
  union all
  select 'I1 sale link differs from its line', jsonb_build_object('unit_sale_id', s.id)
    from app.unit_sales s
    left join app.tax_document_lines l on l.id = s.line_id
    left join app.tax_documents d on d.id = l.document_id
   where l.unit_id is distinct from s.unit_id or d.sale_id is distinct from s.sale_id or d.type_code <> 388
  union all
  select 'I1 device line without its sale link', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents d on d.id = l.document_id
   where d.type_code = 388 and l.unit_id is not null
     and not exists (select 1 from app.unit_sales s where s.line_id = l.id)
  union all
  select 'I1 device line of another variant', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.device_units u on u.id = l.unit_id
   where u.variant_id <> l.variant_id

  -- 2. A sale's movements belong to it, each to a line of its invoice, of
  -- the line's variant and device, and equal its lines.
  union all
  select 'I2 movement without its document', jsonb_build_object('movement_id', m.id, 'doc_type', m.doc_type)
    from app.stock_movements m
   where m.doc_type = 'sale'
     and not exists (select 1 from app.sales s where s.id = m.doc_id and s.shop_id = m.shop_id and s.branch_id = m.branch_id)
  union all
  select 'I2 sale line differs from its movements', jsonb_build_object('line_id', l.id, 'qty', l.qty, 'moved', x.moved)
    from app.tax_documents d
    join app.tax_document_lines l on l.document_id = d.id
    join app.variants v on v.id = l.variant_id
    join app.products pr on pr.id = v.product_id
    cross join lateral (
      select coalesce(sum(m.qty), 0) as moved
        from app.stock_movements m
       where m.doc_type = 'sale' and m.doc_id = d.sale_id and m.doc_line_id = l.id and m.bucket = 'on_hand'
    ) x
   where d.type_code = 388 and x.moved <> case when pr.tracking = 'none' then 0 else -l.qty end
  union all
  select 'I2 sale movement off its invoice''s lines', jsonb_build_object('movement_id', m.id)
    from app.stock_movements m
   where m.doc_type = 'sale'
     and not exists (select 1
                       from app.tax_document_lines l
                       join app.tax_documents d on d.id = l.document_id
                      where l.id = m.doc_line_id and d.sale_id = m.doc_id and d.type_code = 388
                        and l.variant_id = m.variant_id and l.unit_id is not distinct from m.unit_id)

  -- 4. An issued document still has the hash it was issued with.
  union all
  select 'I4 issued document changed', jsonb_build_object('document_id', d.id, 'document_no', d.document_no)
    from app.tax_documents d
   where d.content_hash is distinct from private.tax_document_hash(d, (
           select coalesce(jsonb_agg(private.tax_line_content(l) order by l.line_no), '[]'::jsonb)
             from app.tax_document_lines l
            where l.document_id = d.id))

  -- 5. Per issuing unit with documents: numbers 1..k in its code, the
  -- counter right after; ICVs, of documents and their attempts, 1..n with
  -- the counter right after.
  union all
  select 'I5 document numbers of an issuing unit', jsonb_build_object(
           'issuing_unit_id', u.id, 'documents', x.n, 'distinct', x.d, 'max', x.max_no, 'bad_format', x.bad,
           'next_document_no', u.next_document_no)
    from app.issuing_units u
    cross join lateral (
      select count(*) as n, count(distinct d.document_no) as d,
             coalesce(max(substring(d.document_no from '-([0-9]+)$')::bigint), 0) as max_no,
             count(*) filter (where d.document_no is distinct from
                              private.format_doc_no(u.code, substring(d.document_no from '-([0-9]+)$')::bigint)) as bad
        from app.tax_documents d
       where d.issuing_unit_id = u.id
    ) x
   where x.n > 0 and (x.d <> x.n or x.max_no <> x.n or x.bad > 0 or u.next_document_no <> x.n + 1)
  union all
  select 'I5 ICVs of an issuing unit', jsonb_build_object(
           'issuing_unit_id', u.id, 'icvs', x.n, 'max', x.max_icv, 'next_icv', u.next_icv)
    from app.issuing_units u
    cross join lateral (
      select count(distinct i.icv) as n, coalesce(max(i.icv), 0) as max_icv
        from (select d.icv from app.tax_documents d where d.issuing_unit_id = u.id
              union all
              select z.icv from app.zatca_documents z where z.issuing_unit_id = u.id) i
    ) x
   where x.n > 0 and (x.max_icv <> x.n or u.next_icv <> x.n + 1)

  -- 6. Payments equal the amount due. Every in-store sale is on a shift of
  -- its drawer, whatever the tender; cash is paid into a shift of its
  -- branch, and a sale's payments are taken on its shift.
  union all
  select 'I6 payments differ from the amount due', jsonb_build_object(
           'document_id', d.id, 'in', x.p_in, 'out', x.p_out, 'amount_due', d.amount_due)
    from app.tax_documents d
    cross join lateral (
      select coalesce(sum(p.amount) filter (where p.direction = 'in'), 0) as p_in,
             coalesce(sum(p.amount) filter (where p.direction = 'out'), 0) as p_out
        from app.payments p
       where p.document_id = d.id
    ) x
   where case when d.type_code = 381 then x.p_out <> d.amount_due or x.p_in <> 0
              else x.p_in <> d.amount_due or x.p_out <> 0 end
  union all
  select 'I6 cash outside a shift', jsonb_build_object('payment_id', p.id)
    from app.payments p
    left join app.shifts s on s.id = p.shift_id
   where p.tender = 'cash' and (s.id is null or s.branch_id <> p.branch_id)
  union all
  select 'I6 in-store sale outside a shift of its drawer', jsonb_build_object('sale_id', s.id)
    from app.sales s
    left join app.shifts sh on sh.id = s.shift_id
   where s.channel = 'pos' and (sh.id is null or sh.register_id is distinct from s.register_id)
  union all
  select 'I6 payment on another shift than its sale''s', jsonb_build_object('payment_id', p.id)
    from app.payments p
    join app.tax_documents d on d.id = p.document_id
    join app.sales s on s.id = d.sale_id
   where d.type_code = 388 and p.shift_id is distinct from s.shift_id

  -- 7. Nothing lands on a shift after its count, so nothing after its close:
  -- every count's snapshot of the expected amounts is still the shift's
  -- totals, and only the close writes movements after it (at_close, at the
  -- close's own time). A closed shift's cash is the float it kept. Counts
  -- and status agree: open has none; counted and closed have one more than
  -- the recounts asked; recount_requested as many as asked. Structural, not
  -- by time: a command's clock is its transaction's start.
  union all
  select 'I7 activity after the shift was counted', jsonb_build_object('shift_id', c.shift_id, 'count_no', c.count_no)
    from app.shift_counts c
   where c.expected <> private.shift_totals(c.shift_id)
  union all
  select 'I7 close movement outside the close', jsonb_build_object('movement_id', m.id)
    from app.cash_movements m
    join app.shifts s on s.id = m.shift_id
   where m.at_close and (s.status <> 'closed' or m.at <> s.closed_at)
  union all
  select 'I7 closed shift cash differs from its float', jsonb_build_object(
           'shift_id', s.id, 'cash', private.shift_cash(s.id), 'float_kept', s.float_kept)
    from app.shifts s
   where s.status = 'closed' and private.shift_cash(s.id) <> s.float_kept
  union all
  select 'I7 shift status and counts disagree', jsonb_build_object('shift_id', s.id, 'status', s.status, 'counts', c.n)
    from app.shifts s
    cross join lateral (
      select count(*) as n, coalesce(max(x.count_no), 0) as last_no from app.shift_counts x where x.shift_id = s.id
    ) c
   where c.last_no <> c.n
      or case s.status when 'open' then c.n <> 0 or s.recount_no <> 0
                       when 'recount_requested' then c.n <> s.recount_no
                       else c.n <> s.recount_no + 1 end
  union all
  select 'I7 closed shift variance differs from its last count', jsonb_build_object('shift_id', s.id)
    from app.shifts s
    join app.shift_counts c on c.shift_id = s.id and c.count_no = s.recount_no + 1
   where s.status = 'closed' and s.variance <> c.variance
  union all
  select 'I7 drawer with two shifts not closed', jsonb_build_object('register_id', s.register_id)
    from app.shifts s
   where s.status <> 'closed'
   group by s.register_id
  having count(*) > 1

  -- 8. Each line adds up and is net + vat by its rounding; the categories
  -- round once (BR-CO-17); the document is the sum of its lines.
  union all
  select 'I8 line arithmetic', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents d on d.id = l.document_id
   where l.total <> l.net + l.vat
      or (d.prices_include_vat and (l.amount <> l.total
          or l.net <> private.round_half_up(l.amount::numeric * 10000, 10000 + l.vat_rate_bp)))
      or (not d.prices_include_vat and (l.amount <> l.net
          or l.vat <> private.round_half_up(l.net::numeric * l.vat_rate_bp, 10000)))
  union all
  select 'I8 document arithmetic', jsonb_build_object('document_id', d.id)
    from app.tax_documents d
    cross join lateral (
      select coalesce(sum(l.net), 0) as net, coalesce(sum(l.vat), 0) as vat, coalesce(sum(l.total), 0) as total,
             coalesce(sum(l.gross), 0) as gross, coalesce(sum(l.discount), 0) as discount
        from app.tax_document_lines l
       where l.document_id = d.id
    ) s
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object(
                 'tax_category', c.cat, 'vat_rate_bp', c.rate, 'taxable', c.taxable,
                 'vat', private.round_half_up(c.taxable * c.rate, 10000))
               order by c.cat, c.rate), '[]'::jsonb) as cats,
             coalesce(sum(private.round_half_up(c.taxable * c.rate, 10000)), 0) as vat_total
        from (select l.tax_category as cat, l.vat_rate_bp as rate, sum(l.net) as taxable
                from app.tax_document_lines l
               where l.document_id = d.id
               group by 1, 2) c
    ) k
   where d.categories <> k.cats or d.net_total <> s.net or d.vat_lines_total <> s.vat or d.vat_total <> k.vat_total
      or d.gross <> s.gross or d.discount_total <> s.discount or d.payable_rounding <> s.total - d.total_with_vat
      or d.vat_adjustment <> d.vat_total - d.vat_lines_total

  -- 9. One sales ledger: every sale has exactly one invoice (388).
  union all
  select 'I9 sale without one invoice', jsonb_build_object('sale_id', s.id, 'invoices', x.n)
    from app.sales s
    cross join lateral (
      select count(*) as n from app.tax_documents d where d.sale_id = s.id and d.type_code = 388
    ) x
   where x.n <> 1

  -- Costs (D9): every line of an invoice has the cost it was sold at, the
  -- one its sale movements carry; a device valued by itself (not new) its
  -- own cost, while this line's sale is still the device's.
  union all
  select 'invoice line without its cost', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents d on d.id = l.document_id
    left join app.line_costs c on c.line_id = l.id
   where d.type_code = 388 and (c.line_id is null or c.cost <> c.unit_cost * l.qty)
  union all
  select 'invoice line cost differs from its stock', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents d on d.id = l.document_id
    join app.line_costs c on c.line_id = l.id
   where d.type_code = 388
     and (exists (select 1
                    from app.stock_movements m
                    left join app.stock_movement_costs mc on mc.movement_id = m.id
                   where m.doc_type = 'sale' and m.doc_id = d.sale_id and m.doc_line_id = l.id
                     and mc.unit_cost is distinct from c.unit_cost)
          or exists (select 1
                       from app.unit_sales s
                       join app.device_units u on u.id = s.unit_id
                       left join app.unit_costs uc on uc.unit_id = u.id
                      where s.line_id = l.id and s.returned_at is null and u.condition <> 'new'
                        and uc.specific_cost is distinct from c.unit_cost))

  -- 16. No fee on a payment: no column for one.
  union all
  select 'I16 fee column on payments', jsonb_build_object('column', c.column_name)
    from information_schema.columns c
   where c.table_schema = 'app' and c.table_name = 'payments'
     and c.column_name ~ '(fee|surcharge|commission|charge)'

  -- E-invoicing: a VAT-registered shop's documents have their attempts, the
  -- first with the document's UUID and ICV; others none. The simulated chain
  -- holds.
  union all
  select 'ZATCA attempts and VAT registration disagree', jsonb_build_object('document_id', d.id)
    from app.tax_documents d
   where d.vat_registered <> exists (select 1 from app.zatca_documents z where z.document_id = d.id)
  union all
  select 'ZATCA first attempt differs from its document', jsonb_build_object('document_id', d.id)
    from app.tax_documents d
    join app.zatca_documents z on z.document_id = d.id and z.attempt = 1
   where z.uuid <> d.uuid or z.icv <> d.icv or z.issuing_unit_id <> d.issuing_unit_id or z.branch_id <> d.branch_id
  union all
  select 'ZATCA simulated chain broken', jsonb_build_object('document_id', z.document_id, 'icv', z.icv)
    from app.zatca_documents z
    join app.tax_documents d on d.id = z.document_id
   where z.status = 'simulated'
     and (z.pih is distinct from coalesce((
            select p.invoice_hash from app.zatca_documents p
             where p.issuing_unit_id = z.issuing_unit_id and p.icv < z.icv and p.invoice_hash is not null
             order by p.icv desc limit 1), private.initial_pih())
          or z.invoice_hash is distinct from private.simulated_hash(z.pih, d.content_hash))

  -- The day's numbers are their documents' and shifts' (1.14).
  union all
  select 'daily stats differ from the documents', to_jsonb(x)
    from (
      (select ds.shop_id, ds.branch_id, ds.day, ds.sales_count, ds.sales_amount, ds.net_total, ds.vat_total,
              ds.discount_total, ds.returns_count, ds.returns_amount, ds.by_tender, ds.shifts_closed, ds.shift_variance
         from app.daily_stats ds
       except
       select * from private.daily_stats_rebuild())
      union all
      (select * from private.daily_stats_rebuild()
       except
       select ds.shop_id, ds.branch_id, ds.day, ds.sales_count, ds.sales_amount, ds.net_total, ds.vat_total,
              ds.discount_total, ds.returns_count, ds.returns_amount, ds.by_tender, ds.shifts_closed, ds.shift_variance
         from app.daily_stats ds)
    ) x

  -- 13. A cash movement's files carry its branch (2.3).
  union all
  select 'I13 attachment off its cash movement''s branch', jsonb_build_object('attachment_id', f.id)
    from app.attachments f
    join app.cash_movements m on m.id = f.entity_id
   where f.entity_type = 'cash_movement' and f.branch_id is distinct from m.branch_id
$$;

-- ---------------------------------------------------------------------------
-- Grants: the helpers the queries call as `authenticated`.
-- ---------------------------------------------------------------------------
grant execute on function
  private.settings_defaults(),
  private.shop_setting(uuid, text, text),
  private.shift_totals(uuid),
  private.shift_needs_review(uuid),
  private.read_line_discount(jsonb, text, text),
  private.cart_parse(jsonb),
  private.cart_resolve(uuid, uuid, jsonb, boolean, boolean),
  private.cart_price(jsonb, jsonb, boolean),
  private.approvals_needed(uuid, int, int),
  private.pos_limits(uuid),
  private.document_summary(app.tax_documents)
to authenticated;
