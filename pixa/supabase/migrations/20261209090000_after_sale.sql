-- M3, after the sale: customers and their consents, store credit and
-- warranties, returns with credit and debit notes, and buying used devices
-- (trade-in) with their refurbishment (docs/contracts.md section 4, M3; 1.10,
-- 1.11, 1.12, 1.14, 3.1, 3.9). The endpoints are in the next two files.
--
-- Customers are the shop's (2.3): whoever holds customers.view reads them in
-- every branch, with their consents, store credit and warranties. A trade-in
-- and a refurbishment are documents of their branch, as a sale is. A credit
-- or debit note is issued by the branch that takes it, which may not be the
-- invoice's (D32: returns cross branches); its money and stock are that
-- branch's. A seller's ID number is stored, never an image of the ID
-- (invariant 15), and members read it only through private.trade_in_seller.

-- ---------------------------------------------------------------------------
-- Numbers: TI-000001 for trade-ins and PV-000001 for the purchase vouchers
-- that complete them (not tax documents), per shop, made the first time.
-- ---------------------------------------------------------------------------
alter table app.doc_counters drop constraint doc_counters_kind_check;
alter table app.doc_counters add constraint doc_counters_kind_check check (kind in (
  'purchase_order', 'transfer', 'repair_ticket', 'stocktake', 'goods_receipt', 'stock_adjustment', 'shift',
  'trade_in', 'purchase_voucher'));

-- ---------------------------------------------------------------------------
-- Customers (1.13). The phone is the first key, once per shop. Anonymizing
-- (PDPL) removes the person and keeps the row: documents keep pointing to
-- it, and their snapshots stay for six years (article 66).
-- ---------------------------------------------------------------------------
create table app.customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  name text check (char_length(name) between 1 and 120),
  phone text check (phone ~ '^\+9665[0-9]{8}$'),
  email text check (char_length(email) between 3 and 254),
  address jsonb check (jsonb_typeof(address) = 'object'),
  notes text check (char_length(notes) between 1 and 500),
  last_visit_at timestamptz,
  anonymized_at timestamptz,
  version int not null default 1 check (version >= 1),
  created_by uuid,
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (created_by, shop_id) references app.memberships (id, shop_id),
  check ((anonymized_at is null) = (name is not null and phone is not null)),
  check (anonymized_at is null or (email is null and address is null and notes is null))
);
create unique index customers_phone on app.customers (shop_id, phone) where phone is not null;
create index customers_shop_visit on app.customers (shop_id, last_visit_at desc);

-- The consents, a ledger (PDPL): a row for every grant or withdrawal, per
-- channel and purpose, with its evidence; the latest is the one in force.
-- Anonymizing clears the notes and keeps the rows.
create table app.customer_consents (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null,
  customer_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'sms', 'email')),
  purpose text not null check (purpose in ('marketing', 'service_updates')),
  granted boolean not null,
  evidence text not null check (evidence in ('in_person', 'signed_form', 'link', 'message_reply')),
  note text check (char_length(note) between 1 and 500),
  member_id uuid,
  at timestamptz not null default private.clock_now(),
  foreign key (customer_id, shop_id) references app.customers (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index customer_consents_customer on app.customer_consents (customer_id, channel, purpose, seq desc);
create index customer_consents_shop on app.customer_consents (shop_id);

-- ---------------------------------------------------------------------------
-- Buying used devices (trade-in). The price table: per model and storage
-- (the variant) and grade.
-- ---------------------------------------------------------------------------
create table app.trade_in_prices (
  variant_id uuid not null,
  grade text not null check (char_length(grade) between 1 and 20),
  shop_id uuid not null references app.shops (id),
  price bigint not null check (price between 0 and 10000000),
  updated_by uuid,
  updated_at timestamptz not null default private.clock_now(),
  primary key (variant_id, grade),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (updated_by, shop_id) references app.memberships (id, shop_id)
);
create index trade_in_prices_shop on app.trade_in_prices (shop_id);

-- A trade-in: draft, then assessed, then completed (accept_trade_in, or
-- complete_sale when it pays part of a sale); canceled from draft or
-- assessed. The seller is a customer, identified by the number of an ID,
-- in the format of its type; no image of it is kept anywhere (invariant 15).
-- A completed one has its purchase voucher number, its device and price.
create table app.trade_ins (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  trade_in_no text not null check (trade_in_no ~ '^TI-[0-9]{6,}$'),
  status text not null default 'draft' check (status in ('draft', 'assessed', 'completed', 'canceled')),
  seller_customer_id uuid not null,
  seller_id_type text not null check (seller_id_type in ('national_id', 'iqama', 'passport', 'gcc_id')),
  seller_id_number text not null,
  imei1 text check (imei1 ~ '^[0-9]{15}$'),
  imei2 text check (imei2 ~ '^[0-9]{15}$'),
  serial_no text check (serial_no ~ '^\S{1,64}$'),
  device_description text check (char_length(device_description) between 1 and 200),
  variant_id uuid,
  existing_unit_id uuid,
  grade text check (char_length(grade) between 1 and 20),
  battery_health_pct int check (battery_health_pct between 0 and 100),
  checks jsonb check (jsonb_typeof(checks) = 'object'),
  accessories jsonb check (jsonb_typeof(accessories) = 'array'),
  needs_refurbishment boolean,
  declarations jsonb check (jsonb_typeof(declarations) = 'object'),
  matrix_price bigint check (matrix_price between 0 and 10000000),
  offer bigint check (offer between 0 and 10000000),
  agreed_price bigint check (agreed_price between 0 and 10000000),
  payout_method text check (payout_method in ('cash', 'bank_transfer', 'store_credit', 'sale')),
  payout_reference text check (char_length(payout_reference) between 1 and 120),
  purchase_no text check (purchase_no ~ '^PV-[0-9]{6,}$'),
  unit_id uuid,
  sale_id uuid,
  shift_id uuid,
  cancel_reason text check (char_length(cancel_reason) between 1 and 500),
  version int not null default 1 check (version >= 1),
  created_by uuid not null,
  created_at timestamptz not null default private.clock_now(),
  assessed_by uuid,
  assessed_at timestamptz,
  completed_by uuid,
  completed_at timestamptz,
  canceled_by uuid,
  canceled_at timestamptz,
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  unique (shop_id, trade_in_no),
  unique (shop_id, purchase_no),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (seller_customer_id, shop_id) references app.customers (id, shop_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (existing_unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (sale_id, shop_id, branch_id) references app.sales (id, shop_id, branch_id),
  foreign key (shift_id, shop_id, branch_id) references app.shifts (id, shop_id, branch_id),
  foreign key (created_by, shop_id) references app.memberships (id, shop_id),
  foreign key (assessed_by, shop_id) references app.memberships (id, shop_id),
  foreign key (completed_by, shop_id) references app.memberships (id, shop_id),
  foreign key (canceled_by, shop_id) references app.memberships (id, shop_id),
  check (case seller_id_type
           when 'national_id' then seller_id_number ~ '^1[0-9]{9}$'
           when 'iqama' then seller_id_number ~ '^2[0-9]{9}$'
           else seller_id_number ~ '^[A-Z0-9]{5,20}$' end),
  check (imei1 is not null or serial_no is not null or device_description is not null),
  check (imei2 is null or imei1 is not null),
  check (status in ('draft', 'canceled') or (
           assessed_at is not null and assessed_by is not null and variant_id is not null and grade is not null
           and checks is not null and declarations is not null and needs_refurbishment is not null
           and offer is not null)),
  check ((status = 'completed') = (completed_at is not null)),
  check (status <> 'completed' or (completed_by is not null and agreed_price is not null and payout_method is not null
                                   and purchase_no is not null and unit_id is not null)),
  check (status = 'completed' or (agreed_price is null and payout_method is null and purchase_no is null
                                  and unit_id is null and sale_id is null and shift_id is null)),
  check ((payout_method = 'sale') = (sale_id is not null)),
  check (payout_method is distinct from 'cash' or shift_id is not null),
  check ((status = 'canceled') = (canceled_at is not null)),
  check (status <> 'canceled' or (canceled_by is not null and cancel_reason is not null))
);
create index trade_ins_shop_created on app.trade_ins (shop_id, created_at desc, id desc);
create index trade_ins_branch_status on app.trade_ins (branch_id, status);
create index trade_ins_seller on app.trade_ins (seller_customer_id);
create index trade_ins_imei on app.trade_ins (shop_id, imei1) where imei1 is not null;

-- A refurbishment: a used device (or a faulty one from a return) taken out
-- of stock to be repaired and graded. Open until finished; one at a time
-- per device. A trade-in that needs it opens one as it buys the device.
create table app.refurbishments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  unit_id uuid not null,
  status text not null default 'open' check (status in ('open', 'finished')),
  from_status text not null check (from_status in ('in_stock', 'faulty', 'trade_in')),
  trade_in_id uuid,
  note text check (char_length(note) between 1 and 500),
  parts jsonb check (jsonb_typeof(parts) = 'array'),
  cost_added bigint check (cost_added >= 0),
  grade text check (char_length(grade) between 1 and 20),
  price bigint check (price between 0 and 10000000),
  condition text check (condition in ('used', 'refurbished')),
  started_by uuid not null,
  started_at timestamptz not null default private.clock_now(),
  finished_by uuid,
  finished_at timestamptz,
  unique (id, shop_id),
  unique (id, shop_id, branch_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (trade_in_id, shop_id, branch_id) references app.trade_ins (id, shop_id, branch_id),
  foreign key (started_by, shop_id) references app.memberships (id, shop_id),
  foreign key (finished_by, shop_id) references app.memberships (id, shop_id),
  check ((from_status = 'trade_in') = (trade_in_id is not null)),
  check ((status = 'finished') = (finished_at is not null)),
  check (status = 'open' or (finished_by is not null and parts is not null and cost_added is not null
                             and grade is not null and price is not null and condition is not null))
);
create unique index refurbishments_open on app.refurbishments (unit_id) where status = 'open';
create index refurbishments_shop on app.refurbishments (shop_id);

-- ---------------------------------------------------------------------------
-- Documents and their money, for M3 (1.10, 1.12):
--   customer_id: the customer of an invoice or a note.
--   shift_id: the shift whose drawer took the money: a sale's (invariant 6),
--     or the shift a note's refunds or payments went through; none for a
--     note without one, nor for a reissued invoice.
--   invoice_id: what a note (381, 383) corrects, as billing_reference names.
--   replaces_document_id: the invoice a reissued one replaces (reissue_invoice).
-- None of them is in the content hash: they are links, not what was issued.
-- ---------------------------------------------------------------------------
alter table app.tax_documents
  add column customer_id uuid,
  add column shift_id uuid,
  add column invoice_id uuid,
  add column replaces_document_id uuid,
  add foreign key (customer_id, shop_id) references app.customers (id, shop_id),
  add foreign key (shift_id, shop_id, branch_id) references app.shifts (id, shop_id, branch_id),
  add foreign key (invoice_id, shop_id) references app.tax_documents (id, shop_id),
  add foreign key (replaces_document_id, shop_id) references app.tax_documents (id, shop_id),
  add check ((type_code in (381, 383)) = (invoice_id is not null)),
  add check (replaces_document_id is null or (type_code = 388 and subtype = 'standard'));
create unique index tax_documents_replaces on app.tax_documents (replaces_document_id) where replaces_document_id is not null;
create index tax_documents_invoice on app.tax_documents (invoice_id) where invoice_id is not null;
create index tax_documents_customer on app.tax_documents (customer_id, issued_at desc) where customer_id is not null;
create index tax_documents_shift on app.tax_documents (shift_id) where shift_id is not null;

-- A note's line names the invoice line it corrects (original_line_id). A
-- returned one says where the goods went (disposition); a price correction
-- has none. A debit note's added charge may name no line and no variant.
alter table app.tax_document_lines
  alter column variant_id drop not null,
  add column disposition text check (disposition in ('restock', 'restock_as_used', 'faulty')),
  add check (disposition is null or original_line_id is not null),
  add check (variant_id is not null or unit_id is null);
create index tax_document_lines_original on app.tax_document_lines (original_line_id) where original_line_id is not null;

-- document_transfer: the two internal payments by which reissue_invoice
-- moves what was paid from the credited invoice to its replacement. They
-- belong to no shift and are not shown (contracts M3).
alter table app.payments drop constraint payments_tender_check;
alter table app.payments
  add constraint payments_tender_check check (tender in (
    'cash', 'card', 'bank_transfer', 'store_credit', 'trade_in', 'online_card', 'cod', 'tabby', 'tamara',
    'document_transfer')),
  add check (tender <> 'document_transfer' or shift_id is null),
  add foreign key (trade_in_id, shop_id) references app.trade_ins (id, shop_id);
create index payments_trade_in on app.payments (trade_in_id) where trade_in_id is not null;

-- A trade-in paid from the drawer (accept_trade_in, or a sale's surplus).
alter table app.cash_movements drop constraint cash_movements_type_check;
alter table app.cash_movements
  add constraint cash_movements_type_check check (type in (
    'opening_float', 'paid_in', 'paid_out', 'drop_to_safe', 'bank_deposit', 'count_variance', 'trade_in_payout')),
  add column trade_in_id uuid,
  add foreign key (trade_in_id, shop_id) references app.trade_ins (id, shop_id),
  add check ((type = 'trade_in_payout') = (trade_in_id is not null)),
  add check (type <> 'trade_in_payout' or not at_close);

-- How a device's sale ended: returned (the credit note), bought back by the
-- shop (the trade-in), or moved to a reissued invoice (its credit note).
alter table app.unit_sales
  add column ended_by text check (ended_by in ('return', 'trade_in', 'reissue')),
  add column ended_document_id uuid,
  add column ended_trade_in_id uuid,
  add foreign key (ended_document_id, shop_id) references app.tax_documents (id, shop_id),
  add foreign key (ended_trade_in_id, shop_id) references app.trade_ins (id, shop_id),
  add check ((returned_at is null) = (ended_by is null)),
  add check (case ended_by
               when 'trade_in' then ended_trade_in_id is not null and ended_document_id is null
               when 'return' then ended_document_id is not null and ended_trade_in_id is null
               when 'reissue' then ended_document_id is not null and ended_trade_in_id is null
               else ended_document_id is null and ended_trade_in_id is null end);

-- A parked cart keeps its customer, and its invoice discount (a LineDiscount
-- as complete_sale reads it), to come back to the till as it left.
alter table app.parked_carts
  add column customer_id uuid,
  add column doc_discount jsonb check (jsonb_typeof(doc_discount) = 'object'),
  add foreign key (customer_id, shop_id) references app.customers (id, shop_id);

-- ---------------------------------------------------------------------------
-- Store credit, a ledger per customer: a payment by it (out of the credit),
-- a refund to it (create_return, issue_credit_note), a trade-in paid with it
-- (accept_trade_in), and a sale's trade-in surplus kept as credit. The
-- balance never goes below zero: spending reads it under the customer's
-- lock (1.11).
-- ---------------------------------------------------------------------------
create table app.store_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null,
  branch_id uuid not null,
  customer_id uuid not null,
  delta bigint not null check (delta <> 0),
  reason text not null check (reason in ('payment', 'refund', 'trade_in', 'trade_in_surplus')),
  payment_id uuid unique,
  trade_in_id uuid,
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  foreign key (customer_id, shop_id) references app.customers (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (payment_id, shop_id) references app.payments (id, shop_id),
  foreign key (trade_in_id, shop_id) references app.trade_ins (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check (case reason
           when 'payment' then payment_id is not null and trade_in_id is null and delta < 0
           when 'refund' then payment_id is not null and trade_in_id is null and delta > 0
           else payment_id is null and trade_in_id is not null and delta > 0 end)
);
create index store_credit_ledger_customer on app.store_credit_ledger (customer_id, seq);
create index store_credit_ledger_shop on app.store_credit_ledger (shop_id);

-- ---------------------------------------------------------------------------
-- Warranties: one per device line of an invoice, from its delivery (the
-- sale). The shop's months are the product's, else the settings' for new
-- or used devices; the supplier's date is the device's. Voided by its
-- return, by the shop buying the device back, or moved to a reissued
-- invoice. Shop-wide: a warranty is checked in any branch (D32).
-- ---------------------------------------------------------------------------
create table app.warranties (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  branch_id uuid not null,
  unit_id uuid not null,
  line_id uuid not null unique,
  document_id uuid not null,
  document_no text not null,
  customer_id uuid,
  delivered_at timestamptz not null,
  customer_until date,
  supplier_until date,
  voided_at timestamptz,
  void_reason text check (void_reason in ('return', 'trade_in', 'reissue')),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (line_id, shop_id, branch_id) references app.tax_document_lines (id, shop_id, branch_id),
  foreign key (document_id, shop_id, branch_id) references app.tax_documents (id, shop_id, branch_id),
  foreign key (customer_id, shop_id) references app.customers (id, shop_id),
  check ((voided_at is null) = (void_reason is null))
);
create unique index warranties_active on app.warranties (unit_id) where voided_at is null;
create index warranties_unit on app.warranties (unit_id, delivered_at desc);
create index warranties_customer on app.warranties (customer_id) where customer_id is not null;
create index warranties_shop on app.warranties (shop_id);

-- ---------------------------------------------------------------------------
-- Guards. The store credit ledger is append-only; the consents ledger too,
-- but anonymizing clears its notes. A warranty is voided once. A trade-in
-- and a refurbishment move along their states only, and end there. A
-- customer is never deleted, and once anonymized does not change again.
-- ---------------------------------------------------------------------------
select private.make_append_only('app.store_credit_ledger');

create function private.guard_customer() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.anonymized_at is not null
     or new.id <> old.id or new.shop_id <> old.shop_id or new.created_at <> old.created_at
     or new.created_by is distinct from old.created_by then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.customers', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;
create trigger guard_customer before update or delete on app.customers
  for each row execute function private.guard_customer();
create trigger forbid_truncate before truncate on app.customers
  for each statement execute function private.forbid_change();

create function private.guard_customer_consent() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or new.note is not null
     or (to_jsonb(new) - 'note') <> (to_jsonb(old) - 'note') then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.customer_consents', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;
create trigger guard_customer_consent before update or delete on app.customer_consents
  for each row execute function private.guard_customer_consent();
create trigger forbid_truncate before truncate on app.customer_consents
  for each statement execute function private.forbid_change();

create function private.guard_warranty() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.voided_at is not null or new.voided_at is null
     or (to_jsonb(new) - 'voided_at' - 'void_reason') <> (to_jsonb(old) - 'voided_at' - 'void_reason') then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.warranties', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;
create trigger guard_warranty before update or delete on app.warranties
  for each row execute function private.guard_warranty();
create trigger forbid_truncate before truncate on app.warranties
  for each statement execute function private.forbid_change();

create function private.guard_trade_in() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.status in ('completed', 'canceled')
     or new.id <> old.id or new.shop_id <> old.shop_id or new.branch_id <> old.branch_id
     or new.trade_in_no <> old.trade_in_no or new.seller_customer_id <> old.seller_customer_id
     or new.seller_id_type <> old.seller_id_type or new.seller_id_number <> old.seller_id_number
     or new.imei1 is distinct from old.imei1 or new.imei2 is distinct from old.imei2
     or new.serial_no is distinct from old.serial_no or new.created_by <> old.created_by
     or new.created_at <> old.created_at or new.version < old.version
     or not (new.status = old.status
             or (old.status, new.status) in (('draft', 'assessed'), ('assessed', 'completed'),
                                             ('draft', 'canceled'), ('assessed', 'canceled'))) then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.trade_ins', 'op', lower(tg_op), 'trade_in_id', old.id)::text;
  end if;
  return new;
end
$$;
create trigger guard_trade_in before update or delete on app.trade_ins
  for each row execute function private.guard_trade_in();
create trigger forbid_truncate before truncate on app.trade_ins
  for each statement execute function private.forbid_change();

create function private.guard_refurbishment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.status <> 'open' or new.status <> 'finished'
     or new.id <> old.id or new.shop_id <> old.shop_id or new.branch_id <> old.branch_id
     or new.unit_id <> old.unit_id or new.from_status <> old.from_status
     or new.trade_in_id is distinct from old.trade_in_id or new.started_by <> old.started_by
     or new.started_at <> old.started_at then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.refurbishments', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;
create trigger guard_refurbishment before update or delete on app.refurbishments
  for each row execute function private.guard_refurbishment();
create trigger forbid_truncate before truncate on app.refurbishments
  for each statement execute function private.forbid_change();

-- A device's sale link: how it ended may be recorded, once, with its
-- document; nothing else changes (M2's guard, with M3's endings).
create or replace function private.guard_unit_sale() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or old.returned_at is not null or new.returned_at is null
     or new.id <> old.id or new.shop_id <> old.shop_id or new.branch_id <> old.branch_id
     or new.unit_id <> old.unit_id or new.sale_id <> old.sale_id or new.line_id <> old.line_id
     or new.sold_at <> old.sold_at then
    raise exception using errcode = 'P0001', message = 'document_immutable',
      detail = jsonb_build_object('table', 'app.unit_sales', 'op', lower(tg_op))::text;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Row level security (2.3, D32). Customers, their consents and credit for
-- customers.view in the whole shop; warranties for every member of it (a
-- warranty is checked in any branch); the price table for trade_in.create;
-- trade-ins and refurbishments for the members of their branch. A seller's
-- ID number is not readable by the API roles: private.trade_in_seller
-- shows it whole to trade_in.accept, its last four digits to others.
-- ---------------------------------------------------------------------------
alter table app.customers enable row level security;
alter table app.customer_consents enable row level security;
alter table app.trade_in_prices enable row level security;
alter table app.trade_ins enable row level security;
alter table app.refurbishments enable row level security;
alter table app.store_credit_ledger enable row level security;
alter table app.warranties enable row level security;

create policy customers_read on app.customers for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('customers.view'))::uuid[]));
create policy customers_read on app.customer_consents for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('customers.view'))::uuid[]));
create policy customers_read on app.store_credit_ledger for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('customers.view'))::uuid[]));
create policy member_read on app.warranties for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy trade_in_read on app.trade_in_prices for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('trade_in.create'))::uuid[]));
create policy member_read on app.trade_ins for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.refurbishments for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));

grant select on
  app.customers, app.customer_consents, app.trade_in_prices, app.refurbishments, app.store_credit_ledger,
  app.warranties
to authenticated;
grant select (
  id, shop_id, branch_id, trade_in_no, status, seller_customer_id, seller_id_type, imei1, imei2, serial_no,
  device_description, variant_id, existing_unit_id, grade, battery_health_pct, checks, accessories,
  needs_refurbishment, declarations, matrix_price, offer, agreed_price, payout_method, payout_reference,
  purchase_no, unit_id, sale_id, shift_id, cancel_reason, version, created_by, created_at, assessed_by,
  assessed_at, completed_by, completed_at, canceled_by, canceled_at)
on app.trade_ins to authenticated;

-- ---------------------------------------------------------------------------
-- Shared helpers.
-- ---------------------------------------------------------------------------

-- TI-000001 and PV-000001 per shop, taken last (1.11).
create function private.next_m3_no(p_shop uuid, p_kind text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if p_kind not in ('trade_in', 'purchase_voucher') then
    raise exception using errcode = '22023', message = 'no M3 counter ' || p_kind;
  end if;
  insert into app.doc_counters (shop_id, kind, prefix)
  values (p_shop, p_kind, case p_kind when 'trade_in' then 'TI' else 'PV' end)
  on conflict (shop_id, kind) do nothing;
  return private.next_doc_counter(p_shop, p_kind);
end
$$;

-- A customer's store credit: the sum of its ledger.
create function private.store_credit_balance(p_customer uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select coalesce(sum(l.delta), 0)::bigint from app.store_credit_ledger l where l.customer_id = p_customer $$;

-- The consent in force for a channel and purpose: the latest row's; null
-- when none was ever recorded.
create function private.consent_in_force(p_customer uuid, p_channel text, p_purpose text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select c.granted from app.customer_consents c
   where c.customer_id = p_customer and c.channel = p_channel and c.purpose = p_purpose
   order by c.seq desc
   limit 1
$$;

-- A customer of the shop a command acts on or links: not_found, and
-- state_conflict once anonymized (a person no longer there). Locked when
-- p_lock (1.11: after the shift, before the day's numbers).
create function private.command_customer(p_shop uuid, p_id uuid, p_action text, p_lock boolean) returns app.customers
language plpgsql security definer set search_path = ''
as $$
declare
  c app.customers;
begin
  if p_lock then
    select * into c from app.customers x where x.id = p_id and x.shop_id = p_shop for no key update;
  else
    select * into c from app.customers x where x.id = p_id and x.shop_id = p_shop;
  end if;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'customer', 'id', p_id));
  end if;
  if c.anonymized_at is not null then
    perform private.raise('state_conflict', jsonb_build_object(
      'action', p_action, 'entity', 'customer', 'state', 'anonymized'));
  end if;
  return c;
end
$$;

-- The last day of the shop's warranty on a device delivered at p_at: the
-- product's months, else the settings' for a new (or open-box) or a used
-- device; none for zero months. The shop's calendar (1.8).
create function private.warranty_until(p_shop uuid, p_months int, p_condition text, p_at timestamptz) returns date
language sql stable set search_path = ''
as $$
  select case when x.m > 0 then ((p_at at time zone s.timezone)::date + make_interval(months => x.m))::date end
    from app.shops s
    cross join lateral (
      select coalesce(p_months, (private.shop_setting(
               p_shop, 'warranty', case when p_condition in ('new', 'open_box') then 'new_months' else 'used_months' end
             ))::int, 0) as m
    ) x
   where s.id = p_shop
$$;

-- Writes an issued document and its lines, hashed as written (invariant 4),
-- with its first ZATCA attempt when the shop is registered (3.1): signed now
-- by the demo's simulated unit, else queued for the signing service. p_lines
-- are rows of app.tax_document_lines as JSON. Returns the document.
create function private.issue_tax_document(d app.tax_documents, p_lines jsonb, p_unit app.issuing_units)
returns app.tax_documents
language plpgsql security definer set search_path = ''
as $$
begin
  d.content_hash := private.tax_document_hash(d, (
    select coalesce(jsonb_agg(private.tax_line_content(l) order by l.line_no), '[]'::jsonb)
      from jsonb_populate_recordset(null::app.tax_document_lines, p_lines) l));
  insert into app.tax_documents select (d).*;
  insert into app.tax_document_lines
  select * from jsonb_populate_recordset(null::app.tax_document_lines, p_lines);
  if d.vat_registered then
    insert into app.zatca_documents (shop_id, branch_id, document_id, attempt, uuid, icv, issuing_unit_id, status)
    values (d.shop_id, d.branch_id, d.id, 1, d.uuid, d.icv, p_unit.id, 'queued');
    if p_unit.egs_status = 'simulated' then
      perform private.zatca_simulate(d.id);
    else
      insert into app.outbox (shop_id, kind, payload)
      values (d.shop_id, 'zatca_sign', jsonb_build_object('document_id', d.id, 'issuing_unit_id', p_unit.id, 'icv', d.icv));
    end if;
  end if;
  return d;
end
$$;

-- The day's numbers (1.14), added to by the issuing command: sales count
-- invoices (388, a reissued one aside), and their amounts add debit notes;
-- returns count credit notes (a reissue's aside); by_tender is what each
-- tender took in less what it gave back.
create function private.add_daily_stats(
  p_shop uuid, p_branch uuid, p_day date, p_sales int, p_amount bigint, p_net bigint, p_vat bigint,
  p_discount bigint, p_returns int, p_returns_amount bigint, p_by_tender jsonb, p_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into app.daily_stats as ds (
    shop_id, branch_id, day, sales_count, sales_amount, net_total, vat_total, discount_total, returns_count,
    returns_amount, by_tender, updated_at)
  values (p_shop, p_branch, p_day, p_sales, p_amount, p_net, p_vat, p_discount, p_returns, p_returns_amount,
          coalesce(p_by_tender, '{}'::jsonb), p_at)
  on conflict (shop_id, branch_id, day) do update
     set sales_count = ds.sales_count + excluded.sales_count,
         sales_amount = ds.sales_amount + excluded.sales_amount,
         net_total = ds.net_total + excluded.net_total,
         vat_total = ds.vat_total + excluded.vat_total,
         discount_total = ds.discount_total + excluded.discount_total,
         returns_count = ds.returns_count + excluded.returns_count,
         returns_amount = ds.returns_amount + excluded.returns_amount,
         by_tender = private.add_tenders(ds.by_tender, excluded.by_tender),
         updated_at = excluded.updated_at;
end
$$;

-- { tender: amount } of payments as read, times p_sign (1 in, -1 out).
create function private.tender_totals(p_items jsonb, p_sign int) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_object_agg(t.tender, t.amount), '{}'::jsonb)
    from (select x ->> 'tender' as tender, p_sign * sum((x ->> 'amount')::bigint) as amount
            from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
           group by 1) t
$$;

-- What is left of an invoice's lines (388), from its notes: per line, what
-- was sold and returned (credit lines with a disposition), and what is left
-- of its money, net and with VAT, after every credit (returns and price
-- corrections) and debit on it. A device line is returnable while its sale
-- link is active: a trade-in that bought the device back ended it.
create function private.invoice_lines_left(p_invoice uuid)
returns table (
  line_id uuid, line_no int, variant_id uuid, unit_id uuid, tracking text, description text, sold_qty int,
  returned_qty int, unit_price bigint, vat_rate_bp int, tax_category text, net_left bigint, total_left bigint,
  returnable_qty int)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.line_no, l.variant_id, l.unit_id, coalesce(pr.tracking, 'none'), l.description, l.qty,
         x.returned::int, l.unit_price, l.vat_rate_bp, l.tax_category,
         (l.net + x.debit_net - x.credit_net)::bigint, (l.total + x.debit_total - x.credit_total)::bigint,
         case when l.unit_id is not null
                   and not exists (select 1 from app.unit_sales s where s.line_id = l.id and s.returned_at is null)
              then 0
              else l.qty - x.returned::int end
    from app.tax_document_lines l
    left join app.variants v on v.id = l.variant_id
    left join app.products pr on pr.id = v.product_id
    cross join lateral (
      select coalesce(sum(c.qty) filter (where n.type_code = 381 and c.disposition is not null), 0) as returned,
             coalesce(sum(c.net) filter (where n.type_code = 381), 0) as credit_net,
             coalesce(sum(c.total) filter (where n.type_code = 381), 0) as credit_total,
             coalesce(sum(c.net) filter (where n.type_code = 383), 0) as debit_net,
             coalesce(sum(c.total) filter (where n.type_code = 383), 0) as debit_total
        from app.tax_document_lines c
        join app.tax_documents n on n.id = c.document_id
       where c.original_line_id = l.id
    ) x
   where l.document_id = p_invoice
$$;

-- What each tender may still refund on an invoice (create_return,
-- issue_credit_note), over its sale's invoices (a reissued one with the one
-- it replaces) and their notes, internal transfers aside: card, bank
-- transfer and online card up to what each paid less what each refunded;
-- cash up to what cash and trade-in credit paid less what cash refunded (a
-- trade-in's part comes back in cash or store credit, contracts M3). Store
-- credit has no cap of its own: a return may always go to the customer's
-- credit (the exchange, contracts M3). { cash, card, bank_transfer, online_card }.
create function private.refund_caps(p_invoice uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with fam as (
    select d.id
      from app.tax_documents i
      join app.tax_documents d on d.sale_id = i.sale_id and d.type_code = 388
     where i.id = p_invoice
  ), docs as (
    select f.id from fam f
    union all
    select n.id from app.tax_documents n join fam f on n.invoice_id = f.id
  ), t as (
    select x.tender,
           coalesce(sum(x.amount) filter (where x.direction = 'in'), 0) as paid,
           coalesce(sum(x.amount) filter (where x.direction = 'out'), 0) as refunded
      from app.payments x
      join docs on docs.id = x.document_id
     where x.tender <> 'document_transfer'
     group by x.tender
  )
  select jsonb_build_object(
    'cash', greatest(coalesce((select t.paid from t where t.tender = 'cash'), 0)
                     + coalesce((select t.paid from t where t.tender = 'trade_in'), 0)
                     - coalesce((select t.refunded from t where t.tender = 'cash'), 0), 0),
    'card', greatest(coalesce((select t.paid - t.refunded from t where t.tender = 'card'), 0), 0),
    'bank_transfer', greatest(coalesce((select t.paid - t.refunded from t where t.tender = 'bank_transfer'), 0), 0),
    'online_card', greatest(coalesce((select t.paid - t.refunded from t where t.tender = 'online_card'), 0), 0))
$$;

-- The money a return of p_k of the p_left units left on a line credits, in
-- the invoice's terms: with VAT when its prices include it, else net. The
-- last units take all that is left; the others their share, rounded half
-- up (1.7). Net of VAT, each note rounds its own VAT, so a share's total is
-- held to what is left of the line's: never a halala more than was paid.
create function private.return_amount(
  p_incl boolean, p_rate int, p_left int, p_net_left bigint, p_total_left bigint, p_k int)
returns bigint
language plpgsql immutable set search_path = ''
as $$
declare
  v bigint;
begin
  if p_left <= 0 or p_k <= 0 or p_total_left <= 0 then
    return 0;
  end if;
  if p_incl then
    return case when p_k >= p_left then p_total_left
                else private.round_half_up(p_total_left::numeric * p_k, p_left) end;
  end if;
  v := case when p_k >= p_left then greatest(p_net_left, 0)
            else private.round_half_up(greatest(p_net_left, 0)::numeric * p_k, p_left) end;
  v := least(v, div(p_total_left::numeric * 10000, 10000 + p_rate)::bigint + 1);
  while v > 0 and v + private.round_half_up(v::numeric * p_rate, 10000) > p_total_left loop
    v := v - 1;
  end loop;
  return v;
end
$$;

-- The days since an invoice's sale and the shop's return window
-- (returns.return_window_days), in the shop's calendar (1.8): { days_since,
-- window_days, expired }.
create function private.return_window(p_shop uuid, p_sale uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('days_since', x.days, 'window_days', x.win, 'expired', x.days > x.win)
    from (select (private.clock_now() at time zone s.timezone)::date
                 - (sa.completed_at at time zone s.timezone)::date as days,
                 coalesce((private.shop_setting(p_shop, 'returns', 'return_window_days'))::int, 7) as win
            from app.shops s
            join app.sales sa on sa.id = p_sale and sa.shop_id = s.id
           where s.id = p_shop) x
$$;

-- refunds: [{ tender, amount, reference?, card_network? }] (create_return,
-- issue_credit_note), at most 10. A bank transfer names its reference; a
-- card may name its network (else the invoice's card's).
create function private.read_refunds(p jsonb, p_key text) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  v_out jsonb := '[]'::jsonb;
  v_item jsonb;
  v_path text;
  v_tender text;
  v_ref text;
  i int;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    perform private.invalid(p_key, 'required');
  end if;
  if jsonb_typeof(v) <> 'array' then
    perform private.invalid(p_key, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v) > 10 then
    perform private.invalid(p_key, 'max_items', to_jsonb(10));
  end if;
  for i in 0 .. jsonb_array_length(v) - 1 loop
    v_path := p_key || '[' || i || '].';
    v_item := private.require_object(v -> i, p_key || '[' || i || ']');
    perform private.check_fields(v_item, array['tender', 'amount', 'reference', 'card_network'], v_path);
    v_tender := private.get_enum(
      v_item, 'tender', true, array['cash', 'card', 'bank_transfer', 'store_credit', 'online_card'], v_path);
    v_ref := private.get_text(v_item, 'reference', false, 120, v_path);
    if v_tender = 'bank_transfer' and v_ref is null then
      perform private.invalid(v_path || 'reference', 'required');
    end if;
    if v_tender <> 'card' and coalesce(jsonb_typeof(v_item -> 'card_network'), 'null') <> 'null' then
      perform private.invalid(v_path || 'card_network', 'unexpected');
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'tender', v_tender,
      'amount', private.get_int(v_item, 'amount', true, 1, 1000000000, v_path),
      'reference', v_ref,
      'card_network', case when v_tender = 'card' then
        private.get_enum(v_item, 'card_network', false, array['mada', 'visa', 'mastercard', 'amex', 'other'], v_path) end,
      'path', v_path));
  end loop;
  return v_out;
end
$$;

-- Refunds against what each tender may still give back (private.refund_caps):
-- a tender with nothing to give back is tender_not_allowed, one over it is
-- validation_failed (max); together they are the note (payments_mismatch).
create function private.check_refunds(p_refunds jsonb, p_caps jsonb, p_total bigint) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  r record;
  v_sum bigint;
begin
  for r in
    select x ->> 'tender' as tender, sum((x ->> 'amount')::bigint) as amount, min(x ->> 'path') as path
      from jsonb_array_elements(p_refunds) x
     group by 1
     order by 3
  loop
    if r.tender <> 'store_credit' then
      if coalesce((p_caps ->> r.tender)::bigint, 0) = 0 then
        perform private.raise('tender_not_allowed', jsonb_build_object('tender', r.tender, 'field', r.path || 'tender'));
      end if;
      if r.amount > (p_caps ->> r.tender)::bigint then
        perform private.invalid(r.path || 'amount', 'max', to_jsonb((p_caps ->> r.tender)::bigint));
      end if;
    end if;
  end loop;
  select coalesce(sum((x ->> 'amount')::bigint), 0) into v_sum from jsonb_array_elements(p_refunds) x;
  if v_sum <> p_total then
    perform private.raise('payments_mismatch', jsonb_build_object('remaining', p_total - v_sum));
  end if;
end
$$;

-- The shift a note's money goes through: open, in the note's branch
-- (not_found otherwise), locked (1.11): FOR NO KEY UPDATE when cash leaves
-- its drawer, so two refunds or payouts read and take it one at a time, and
-- sales on the drawer (FOR SHARE) wait for it. Null when none is named.
create function private.note_shift(p_shop uuid, p_branch uuid, p_id uuid, p_exclusive boolean) returns app.shifts
language plpgsql security definer set search_path = ''
as $$
declare
  s app.shifts;
begin
  if p_id is null then
    return s;
  end if;
  if p_exclusive then
    select * into s from app.shifts x where x.id = p_id and x.shop_id = p_shop and x.branch_id = p_branch
       for no key update;
  else
    select * into s from app.shifts x where x.id = p_id and x.shop_id = p_shop and x.branch_id = p_branch
       for share;
  end if;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'shift', 'id', p_id));
  end if;
  if s.status = 'closed' then
    perform private.raise('shift_closed', jsonb_build_object('shift_id', s.id));
  end if;
  if s.status <> 'open' then
    perform private.raise('shift_counted', jsonb_build_object('shift_id', s.id));
  end if;
  return s;
end
$$;

-- Cash out of a drawer, within what it holds (cash_exceeds_drawer). Blind
-- (3.4, D38): what it holds is named only to shift.review.
create function private.check_drawer(p_shop uuid, p_shift uuid, p_amount bigint) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_cash bigint;
begin
  if p_amount <= 0 then
    return;
  end if;
  v_cash := private.shift_cash(p_shift);
  if p_amount > v_cash then
    perform private.raise('cash_exceeds_drawer', jsonb_build_object('amount', p_amount)
      || case when private.has_perm_in(p_shop, 'shift.review') then jsonb_build_object('cash', v_cash)
              else '{}'::jsonb end);
  end if;
end
$$;

-- A document's payments: in (an invoice, a debit note) or out (a credit
-- note), on p_shift when one is named (an internal transfer on none), with
-- the store credit they spend or give in the customer's ledger. p_items as
-- private.read_payment or private.read_refunds read them, with trade_in_id
-- for a trade-in's part. A card refund without its network takes p_network.
create function private.write_payments(
  d app.tax_documents, p_direction text, p_items jsonb, p_shift uuid, p_network text, p_member uuid,
  p_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  x jsonb;
  v_id uuid;
begin
  for x in select e.value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as e(value, ord)
            order by e.ord loop
    v_id := gen_random_uuid();
    insert into app.payments (
      id, shop_id, branch_id, document_id, shift_id, direction, tender, amount, tendered, change_given, reference,
      card_network, trade_in_id, member_id, at)
    values (
      v_id, d.shop_id, d.branch_id, d.id, case when x ->> 'tender' = 'document_transfer' then null else p_shift end,
      p_direction, x ->> 'tender', (x ->> 'amount')::bigint,
      case when p_direction = 'in' and x ->> 'tender' = 'cash' then (x ->> 'tendered')::bigint end,
      case when p_direction = 'in' and x ->> 'tender' = 'cash' then (x ->> 'change')::bigint end,
      x ->> 'reference',
      case when x ->> 'tender' = 'card' then coalesce(x ->> 'card_network', p_network, 'other') end,
      (x ->> 'trade_in_id')::uuid, p_member, p_at);
    if x ->> 'tender' = 'store_credit' then
      insert into app.store_credit_ledger (shop_id, branch_id, customer_id, delta, reason, payment_id, member_id, at)
      values (d.shop_id, d.branch_id, d.customer_id,
              case when p_direction = 'in' then -(x ->> 'amount')::bigint else (x ->> 'amount')::bigint end,
              case when p_direction = 'in' then 'payment' else 'refund' end, v_id, p_member, p_at);
    end if;
  end loop;
end
$$;

-- A note's lines priced by private.price_lines, the only place money is
-- computed (1.7): p_lines [{ unit_price, qty, line_discount, tax_category,
-- vat_rate_bp, ... }] in line order; each priced line keeps its other keys.
-- Returns { lines, totals, categories }.
create function private.price_note(p_lines jsonb, p_incl boolean) returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_priced jsonb;
begin
  v_priced := private.price_lines(
    (select jsonb_agg(jsonb_build_object(
              'unit_price', o.l -> 'unit_price', 'qty', o.l -> 'qty', 'line_discount', o.l -> 'line_discount',
              'tax_category', o.l -> 'tax_category', 'vat_rate_bp', o.l -> 'vat_rate_bp') order by o.n)
       from jsonb_array_elements(p_lines) with ordinality as o(l, n)),
    jsonb_build_object('prices_include_vat', p_incl, 'doc_discount', 0));
  return jsonb_build_object(
    'lines', (select jsonb_agg(o.l || pl order by o.n)
                from jsonb_array_elements(p_lines) with ordinality as o(l, n)
                join jsonb_array_elements(v_priced -> 'lines') pl on (pl ->> 'line_no')::bigint = o.n),
    'totals', v_priced -> 'totals',
    'categories', v_priced -> 'categories');
end
$$;

-- A document's totals from private.price_lines' totals.
create function private.set_totals(d app.tax_documents, p_totals jsonb, p_categories jsonb) returns app.tax_documents
language plpgsql immutable set search_path = ''
as $$
begin
  d.gross := (p_totals ->> 'gross')::bigint;
  d.discount_total := (p_totals ->> 'discount_total')::bigint;
  d.net_total := (p_totals ->> 'net_total')::bigint;
  d.vat_lines_total := (p_totals ->> 'vat_lines_total')::bigint;
  d.vat_total := (p_totals ->> 'vat_total')::bigint;
  d.vat_adjustment := (p_totals ->> 'vat_adjustment')::bigint;
  d.total_with_vat := (p_totals ->> 'total_with_vat')::bigint;
  d.payable_rounding := (p_totals ->> 'payable_rounding')::bigint;
  d.prepaid_amount := (p_totals ->> 'prepaid_amount')::bigint;
  d.amount_due := (p_totals ->> 'amount_due')::bigint;
  d.categories := p_categories;
  return d;
end
$$;

-- The rows of a note's lines, as app.tax_document_lines JSON, from priced
-- lines carrying line_id, variant_id, unit_id, description,
-- original_line_id and disposition.
create function private.note_line_rows(d app.tax_documents, p_priced jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l -> 'line_id', 'shop_id', d.shop_id, 'branch_id', d.branch_id, 'document_id', d.id,
           'line_no', l -> 'line_no', 'variant_id', l -> 'variant_id', 'unit_id', l -> 'unit_id',
           'description', l -> 'description', 'qty', l -> 'qty', 'unit_price', l -> 'unit_price',
           'gross', l -> 'gross', 'line_discount', l -> 'line_discount', 'doc_discount', l -> 'doc_discount',
           'discount', l -> 'discount', 'amount', l -> 'amount', 'net', l -> 'net', 'vat', l -> 'vat',
           'total', l -> 'total', 'vat_rate_bp', l -> 'vat_rate_bp', 'tax_category', l -> 'tax_category',
           'original_line_id', l -> 'original_line_id', 'disposition', l -> 'disposition')
         order by (l ->> 'line_no')::int), '[]'::jsonb)
    from jsonb_array_elements(p_priced) l
$$;

-- An invoice as a note names it (BillingReference, BG-3): its number, UUID
-- and issue date.
create function private.billing_reference(i app.tax_documents) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'document_no', i.document_no, 'uuid', i.uuid, 'issued_at', private.ts_utc(i.issued_at))
$$;

-- The device of the shop with any of these codes, if there is one.
create function private.unit_by_codes(p_shop uuid, p_imei1 text, p_imei2 text, p_serial text) returns app.device_units
language sql stable security definer set search_path = ''
as $$
  select u.*
    from app.device_units u
   where u.shop_id = p_shop
     and (u.id in (select i.unit_id from app.unit_imeis i where i.shop_id = p_shop and i.imei in (p_imei1, p_imei2))
          or (p_serial is not null and upper(u.serial_no) = upper(p_serial)))
   order by u.created_at, u.id
   limit 1
$$;

-- The suggested price of a trade-in (get_trade_in_quote, assess_trade_in):
-- the table's price for the variant and grade, less 10% for a battery below
-- 80% and 2% for each missing accessory, up to five. As the caller: the
-- query reads the table under row level security.
create function private.trade_in_quote(p_variant uuid, p_grade text, p_battery int, p_missing int) returns jsonb
language sql stable set search_path = ''
as $$
  with m as (
    select (select x.price from app.trade_in_prices x where x.variant_id = p_variant and x.grade = p_grade) as price
  ), d as (
    select 1 as ord, 'battery' as reason, private.percent_of(m.price, 1000) as amount
      from m where m.price is not null and p_battery < 80
    union all
    select 2, 'missing_accessories', private.percent_of(m.price, 200 * least(p_missing, 5))
      from m where m.price is not null and p_missing > 0
  )
  select jsonb_build_object(
    'matrix_price', m.price,
    'deductions', coalesce((select jsonb_agg(jsonb_build_object('reason', d.reason, 'amount', d.amount) order by d.ord)
                              from d), '[]'::jsonb),
    'suggested', case when m.price is not null
                      then greatest(m.price - coalesce((select sum(d.amount) from d), 0), 0)::bigint end)
    from m
$$;

-- Takes a trade-in's device into the shop (accept_trade_in, complete_sale):
-- the row of a device the shop sold before (3.9), else a new one; used, at
-- the agreed price as its own cost (no input VAT: bought from a person). In
-- stock, or straight into refurbishment when the assessment asked for it.
-- Ends the device's sale and voids its warranty. The caller holds the IMEI
-- lock, the device's row and its level (1.11).
create function private.trade_in_receive(t app.trade_ins, p_unit uuid, p_price bigint, p_member uuid, p_at timestamptz)
returns app.device_units
language plpgsql security definer set search_path = ''
as $$
declare
  u app.device_units;
  u0 app.device_units;
  v_to text := case when t.needs_refurbishment then 'in_repair' else 'in_stock' end;
begin
  if p_unit is not null then
    select * into u0 from app.device_units x where x.id = p_unit;
    update app.device_units x
       set status = v_to, branch_id = t.branch_id, condition = 'used', grade = t.grade,
           battery_health_pct = coalesce(t.battery_health_pct, x.battery_health_pct), price = null,
           acquisition = 'trade_in', version = x.version + 1, updated_at = p_at
     where x.id = p_unit
    returning * into u;
    update app.unit_costs c set specific_cost = p_price where c.unit_id = u.id;
    update app.unit_sales s set returned_at = p_at, ended_by = 'trade_in', ended_trade_in_id = t.id
     where s.unit_id = u.id and s.returned_at is null;
    update app.warranties w set voided_at = p_at, void_reason = 'trade_in'
     where w.unit_id = u.id and w.voided_at is null;
  else
    insert into app.device_units (
      shop_id, variant_id, imei1, imei2, serial_no, condition, grade, status, branch_id, battery_health_pct,
      acquisition, created_at, updated_at)
    values (t.shop_id, t.variant_id, t.imei1, t.imei2, t.serial_no, 'used', t.grade, v_to, t.branch_id,
            t.battery_health_pct, 'trade_in', p_at, p_at)
    returning * into u;
    insert into app.unit_costs (unit_id, shop_id, acquisition_cost, specific_cost)
    values (u.id, u.shop_id, p_price, p_price);
    u0 := u;
    u0.status := 'written_off';
  end if;
  perform private.post_moves(t.shop_id, 'trade_in', t.id, private.unit_moves(u0, v_to, t.branch_id, 'trade_in', p_price));
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id, at)
  values (t.shop_id, u.id, 'bought_from_customer', case when p_unit is not null then u0.status end, v_to, t.branch_id,
          'trade_in', t.id, p_member, p_at);
  if t.needs_refurbishment then
    insert into app.refurbishments (shop_id, branch_id, unit_id, from_status, trade_in_id, started_by, started_at)
    values (t.shop_id, t.branch_id, u.id, 'trade_in', t.id, p_member, p_at);
  end if;
  return u;
end
$$;

-- The device a trade-in brings: the shop's sold device with its codes (the
-- same row, 3.9), or none (a new one). A device the shop holds, or one
-- written off or returned to its supplier, is unit_not_available.
create function private.trade_in_unit(t app.trade_ins) returns app.device_units
language plpgsql stable security definer set search_path = ''
as $$
declare
  u app.device_units := private.unit_by_codes(t.shop_id, t.imei1, t.imei2, t.serial_no);
begin
  if u.id is not null and u.status <> 'sold' then
    perform private.raise('unit_not_available', jsonb_build_object('status', u.status, 'unit_id', u.id));
  end if;
  return u;
end
$$;

-- ---------------------------------------------------------------------------
-- Helpers the queries call as members: SECURITY DEFINER where a document of
-- another branch must be read (D32: returns and warranties cross branches).
-- ---------------------------------------------------------------------------

-- A document's links for get_document: the notes on an invoice and the
-- invoice of a note, the invoice a reissued one replaces and its
-- replacement ({ id, document_no, type_code }, whichever branch issued
-- them), and what its credit notes took of an invoice. Only in the
-- caller's shops.
create function private.document_links(p_doc uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'references', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'document_no', x.document_no, 'type_code', x.type_code)
                       order by x.issued_at, x.id)
        from app.tax_documents x
       where x.shop_id = d.shop_id
         and (x.id = d.invoice_id or x.id = d.replaces_document_id or x.invoice_id = d.id
              or x.replaces_document_id = d.id)), '[]'::jsonb),
    'credited', coalesce((select sum(n.amount_due) from app.tax_documents n
                           where n.invoice_id = d.id and n.type_code = 381), 0))
    from app.tax_documents d
   where d.id = p_doc and d.shop_id = any (private.my_shop_ids())
$$;

-- The channel of a document's sale; for a note, its invoice's.
create function private.document_channel(p_sale uuid, p_invoice uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select s.channel
    from app.sales s
   where s.id = coalesce(p_sale, (select i.sale_id from app.tax_documents i where i.id = p_invoice))
     and s.shop_id = any (private.my_shop_ids())
$$;

-- A trade-in's seller ID (invariant 15): whole for trade_in.accept, else its
-- last four characters; null outside the caller's branches.
create function private.trade_in_seller(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id_type', t.seller_id_type,
    'id_number', case when private.has_perm_in(t.shop_id, 'trade_in.accept') then t.seller_id_number
                      else repeat('*', greatest(char_length(t.seller_id_number) - 4, 0)) || right(t.seller_id_number, 4) end)
    from app.trade_ins t
   where t.id = p_id
     and t.shop_id = any (private.my_shop_ids())
     and t.branch_id = any (private.my_branch_ids())
     and private.has_perm_in(t.shop_id, 'trade_in.create')
$$;

-- What a device's event cost the shop, for cost.view only (invariant 12):
-- receiving it, buying it from a customer, the parts of its refurbishment.
create function private.event_cost(p_shop uuid, p_type text, p_doc_id uuid, p_unit uuid) returns bigint
language sql stable security definer set search_path = ''
as $$
  select case when private.has_perm_in(p_shop, 'cost.view') then
    case p_type
      when 'received' then (
        select c.acquisition_cost from app.unit_costs c where c.unit_id = p_unit and c.shop_id = p_shop)
      when 'bought_from_customer' then (
        select t.agreed_price from app.trade_ins t where t.id = p_doc_id and t.shop_id = p_shop)
      when 'refurbished' then (
        select r.cost_added from app.refurbishments r where r.id = p_doc_id and r.shop_id = p_shop)
    end end
$$;

-- get_returnable_lines: an invoice of the caller's shop, whichever branch
-- issued it (D32), for returns.create: each line's sold and returnable
-- quantity, its device, and what one unit gives back as create_return
-- computes it; what each tender may still refund; the return window.
create function private.returnable_lines(p_shop uuid, p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  d app.tax_documents;
  v_caps jsonb;
  v_replaced boolean;
begin
  if not (p_shop = any (private.my_shop_ids()) and private.has_perm_in(p_shop, 'returns.create')) then
    perform private.raise('permission_denied', jsonb_build_object('perm', 'returns.create'));
  end if;
  select * into d from app.tax_documents x where x.id = p_invoice and x.shop_id = p_shop and x.type_code = 388;
  if not found then
    perform private.raise('not_found', jsonb_build_object('entity', 'document', 'id', p_invoice));
  end if;
  v_caps := private.refund_caps(d.id);
  v_replaced := exists (select 1 from app.tax_documents r where r.replaces_document_id = d.id);
  return jsonb_build_object(
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'line_id', l.line_id, 'description', l.description, 'sold_qty', l.sold_qty,
               'returnable_qty', case when v_replaced then 0 else l.returnable_qty end,
               'unit_imei', (select u.imei1 from app.device_units u where u.id = l.unit_id),
               'amount_per_unit', case when v_replaced or l.returnable_qty = 0 then 0
                 else (private.price_note(jsonb_build_array(jsonb_build_object(
                         'unit_price', a.amt, 'qty', 1, 'line_discount', 0, 'tax_category', l.tax_category,
                         'vat_rate_bp', l.vat_rate_bp)), d.prices_include_vat) -> 'totals' ->> 'amount_due')::bigint end)
             order by l.line_no)
        from private.invoice_lines_left(d.id) l
        cross join lateral (
          select private.return_amount(d.prices_include_vat, l.vat_rate_bp, l.sold_qty - l.returned_qty, l.net_left,
                                       l.total_left, 1) as amt
        ) a), '[]'::jsonb),
    'refund_caps', (
      select coalesce(jsonb_agg(jsonb_build_object('tender', x.tender, 'max', x.max) order by x.ord), '[]'::jsonb)
        from (select 1 as ord, 'cash' as tender, (v_caps ->> 'cash')::bigint as max
              union all select 2, 'card', (v_caps ->> 'card')::bigint
              union all select 3, 'bank_transfer', (v_caps ->> 'bank_transfer')::bigint
              union all select 4, 'online_card', (v_caps ->> 'online_card')::bigint
              union all select 5, 'store_credit', greatest(
                d.amount_due
                + coalesce((select sum(n.amount_due) from app.tax_documents n
                             where n.invoice_id = d.id and n.type_code = 383), 0)
                - coalesce((select sum(n.amount_due) from app.tax_documents n
                             where n.invoice_id = d.id and n.type_code = 381), 0), 0)
               where private.ever_entitled(p_shop, 'customers')) x
       where x.max > 0 and not v_replaced),
    'window', private.return_window(p_shop, d.sale_id));
end
$$;

-- ---------------------------------------------------------------------------
-- M2's helpers, with M3's documents.
-- ---------------------------------------------------------------------------

-- A shift's totals per tender (M2): the tenders its count covers, cash with
-- its movements. Store credit, trade-in credit and internal transfers are
-- not in a drawer, so they are not counted.
create or replace function private.shift_totals(p_shift uuid) returns jsonb
language sql stable set search_path = ''
as $$
  with t as (
    select 'cash'::text as tender, m.direction, m.amount
      from app.cash_movements m
     where m.shift_id = p_shift and not m.at_close
    union all
    select p.tender, p.direction, p.amount
      from app.payments p
     where p.shift_id = p_shift and p.tender in ('cash', 'card', 'bank_transfer')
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

-- Documents named by the ledgers: a sale is its invoice's number (the
-- reissued one once there is one), a credit note its own, a trade-in its
-- purchase voucher's once completed. A refurbishment has no number.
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
       where d.sale_id = p_id and d.type_code = 388 and d.shop_id = any (private.my_shop_ids())
         and not exists (select 1 from app.tax_documents r where r.replaces_document_id = d.id))
    when 'credit_note' then (
      select d.document_no from app.tax_documents d where d.id = p_id and d.shop_id = any (private.my_shop_ids()))
    when 'trade_in' then (
      select coalesce(t.purchase_no, t.trade_in_no) from app.trade_ins t
       where t.id = p_id and t.shop_id = any (private.my_shop_ids()))
  end
$$;

-- Attachments of M3's entities: a trade-in's photos and the seller's
-- signature, and the photos of a return (its credit note).
create or replace function private.attachment_entity_exists(p_shop uuid, p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'shop' then p_id = p_shop
    when 'product' then exists (select 1 from app.products x where x.id = p_id and x.shop_id = p_shop)
    when 'unit' then exists (select 1 from app.device_units x where x.id = p_id and x.shop_id = p_shop)
    when 'stock_adjustment' then exists (select 1 from app.stock_adjustments x where x.id = p_id and x.shop_id = p_shop)
    when 'cash_movement' then exists (select 1 from app.cash_movements x where x.id = p_id and x.shop_id = p_shop)
    when 'trade_in' then exists (select 1 from app.trade_ins x where x.id = p_id and x.shop_id = p_shop)
    when 'credit_note' then exists (
      select 1 from app.tax_documents x where x.id = p_id and x.shop_id = p_shop and x.type_code = 381)
    else false
  end
$$;

create or replace function private.attachment_entity_branch(p_shop uuid, p_type text, p_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'stock_adjustment' then (select x.branch_id from app.stock_adjustments x where x.id = p_id and x.shop_id = p_shop)
    when 'cash_movement' then (select x.branch_id from app.cash_movements x where x.id = p_id and x.shop_id = p_shop)
    when 'trade_in' then (select x.branch_id from app.trade_ins x where x.id = p_id and x.shop_id = p_shop)
    when 'credit_note' then (
      select x.branch_id from app.tax_documents x where x.id = p_id and x.shop_id = p_shop and x.type_code = 381)
  end
$$;

-- A line in the hash: a returned line also says where its goods went. M2's
-- lines (no disposition) hash as they did.
create or replace function private.tax_line_content(l app.tax_document_lines) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', l.id, 'line_no', l.line_no, 'variant_id', l.variant_id, 'unit_id', l.unit_id, 'description', l.description,
    'qty', l.qty, 'unit_price', l.unit_price, 'gross', l.gross, 'line_discount', l.line_discount,
    'doc_discount', l.doc_discount, 'discount', l.discount, 'amount', l.amount, 'net', l.net, 'vat', l.vat,
    'total', l.total, 'vat_rate_bp', l.vat_rate_bp, 'tax_category', l.tax_category,
    'discount_reason', l.discount_reason, 'original_line_id', l.original_line_id)
    || case when l.disposition is not null then jsonb_build_object('disposition', l.disposition) else '{}'::jsonb end
$$;

-- The day's numbers rebuilt from what they count (1.14): invoices (388, a
-- reissued one aside) and debit notes as sales, credit notes (a reissue's
-- aside) as returns, by the day they were issued; per tender what came in
-- less what went back, internal transfers aside; closed shifts by the day
-- they closed.
create or replace function private.daily_stats_rebuild()
returns table (
  shop_id uuid, branch_id uuid, day date, sales_count int, sales_amount bigint, net_total bigint, vat_total bigint,
  discount_total bigint, returns_count int, returns_amount bigint, by_tender jsonb, shifts_closed int,
  shift_variance bigint)
language sql stable security definer set search_path = ''
as $$
  with docs as (
    select d.id, d.shop_id, d.branch_id, d.type_code, (d.issued_at at time zone s.timezone)::date as day,
           d.amount_due, d.net_total, d.vat_total, d.discount_total
      from app.tax_documents d
      join app.shops s on s.id = d.shop_id
     where (d.type_code = 388 and d.replaces_document_id is null)
        or d.type_code = 383
        or (d.type_code = 381 and d.reason_code is distinct from 'buyer_details_correction')
  ), sold as (
    select x.shop_id, x.branch_id, x.day,
           (count(*) filter (where x.type_code = 388))::int as n,
           coalesce(sum(x.amount_due) filter (where x.type_code <> 381), 0)::bigint as amount,
           coalesce(sum(x.net_total) filter (where x.type_code <> 381), 0)::bigint as net,
           coalesce(sum(x.vat_total) filter (where x.type_code <> 381), 0)::bigint as vat,
           coalesce(sum(x.discount_total) filter (where x.type_code <> 381), 0)::bigint as discount,
           (count(*) filter (where x.type_code = 381))::int as rn,
           coalesce(sum(x.amount_due) filter (where x.type_code = 381), 0)::bigint as ramount
      from docs x
     group by 1, 2, 3
  ), tenders as (
    select t.shop_id, t.branch_id, t.day, jsonb_object_agg(t.tender, t.amount) as by_tender
      from (select x.shop_id, x.branch_id, x.day, p.tender,
                   sum(case p.direction when 'in' then p.amount else -p.amount end) as amount
              from docs x
              join app.payments p on p.document_id = x.id
             where p.tender <> 'document_transfer'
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
         coalesce(a.vat, 0), coalesce(a.discount, 0), coalesce(a.rn, 0), coalesce(a.ramount, 0),
         coalesce(t.by_tender, '{}'::jsonb), coalesce(c.n, 0), coalesce(c.variance, 0)
    from k
    left join sold a on a.shop_id = k.shop_id and a.branch_id = k.branch_id and a.day = k.day
    left join tenders t on t.shop_id = k.shop_id and t.branch_id = k.branch_id and t.day = k.day
    left join closed c on c.shop_id = k.shop_id and c.branch_id = k.branch_id and c.day = k.day
$$;

-- Who sees a document without sales.view_all (contracts M2, now by the
-- document's own shift): pos.sell sees those of shifts not closed, the
-- invoices of the drawer and the notes whose money went through it. A
-- document with no shift (a note refunded by card alone, a reissued
-- invoice, an online sale) is in the full ledger only.
drop function private.document_visible(boolean, uuid);
create function private.document_visible(p_all boolean, p_shift uuid) returns boolean
language sql stable set search_path = ''
as $$
  select p_all or exists (select 1 from app.shifts sh where sh.id = p_shift and sh.status <> 'closed')
$$;

-- ---------------------------------------------------------------------------
-- M2's invariants with M3's documents: a reissued invoice has no movements
-- of its own (its sale moved the stock) and is not its sale's one invoice;
-- the internal transfers of a reissue belong to no shift. Names unchanged.
-- ---------------------------------------------------------------------------
create or replace function private.invariants_m2()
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
   where d.type_code = 388 and d.replaces_document_id is null
     and x.moved <> case when pr.tracking = 'none' then 0 else -l.qty end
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
   where d.type_code = 388 and p.tender <> 'document_transfer' and p.shift_id is distinct from s.shift_id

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

  -- 9. One sales ledger: every sale has exactly one invoice (388) of its
  -- own; a reissued one replaces it (reissue_invoice).
  union all
  select 'I9 sale without one invoice', jsonb_build_object('sale_id', s.id, 'invoices', x.n)
    from app.sales s
    cross join lateral (
      select count(*) as n from app.tax_documents d
       where d.sale_id = s.id and d.type_code = 388 and d.replaces_document_id is null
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
-- M3's invariants (contracts 1.15): one row per broken one, run by
-- private.invariant_violations() after every test.
-- ---------------------------------------------------------------------------
create function private.invariants_m3()
returns table (invariant text, detail jsonb)
language sql stable security definer set search_path = ''
as $$
  -- 1. A device's sale ends by its document: its return (the credit note's
  -- line), the shop buying it back (the completed trade-in), or its reissued
  -- invoice (the reissue's credit note). A returned device line ended its
  -- sale with this note.
  select 'I1 device sale ended without its document', jsonb_build_object('unit_sale_id', s.id, 'ended_by', s.ended_by)
    from app.unit_sales s
   where s.ended_by is not null
     and not case s.ended_by
       when 'return' then exists (
         select 1
           from app.tax_document_lines l
           join app.tax_documents n on n.id = l.document_id
          where n.id = s.ended_document_id and n.type_code = 381 and l.original_line_id = s.line_id
            and l.unit_id = s.unit_id and l.disposition is not null)
       when 'trade_in' then exists (
         select 1 from app.trade_ins t where t.id = s.ended_trade_in_id and t.status = 'completed' and t.unit_id = s.unit_id)
       when 'reissue' then exists (
         select 1
           from app.tax_documents c
           join app.tax_document_lines l on l.id = s.line_id
          where c.id = s.ended_document_id and c.type_code = 381 and c.reason_code = 'buyer_details_correction'
            and c.invoice_id = l.document_id)
       else false
     end
  union all
  select 'I1 device line of a note without its return', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents n on n.id = l.document_id
   where n.type_code = 381 and l.disposition is not null and l.unit_id is not null
     and not exists (select 1 from app.unit_sales s
                      where s.line_id = l.original_line_id and s.unit_id = l.unit_id and s.ended_by = 'return'
                        and s.ended_document_id = n.id)

  -- 2. Nothing is returned beyond what was sold. A return's goods come back
  -- by its own movements (the credit note's), one per line, where its
  -- disposition says; a service moves nothing. A trade-in brings its device
  -- in stock unless it goes straight to refurbishment; a refurbishment takes
  -- the device out and puts it back, and uses its parts.
  union all
  select 'I2 line returned more than it sold', jsonb_build_object('line_id', l.id, 'sold', l.qty, 'returned', x.returned)
    from app.tax_document_lines l
    cross join lateral (
      select coalesce(sum(c.qty), 0) as returned
        from app.tax_document_lines c
        join app.tax_documents n on n.id = c.document_id
       where c.original_line_id = l.id and n.type_code = 381 and c.disposition is not null
    ) x
   where x.returned > l.qty
  union all
  select 'I2 return line differs from its movements', jsonb_build_object('line_id', l.id, 'qty', l.qty, 'moved', x.moved)
    from app.tax_document_lines l
    join app.tax_documents n on n.id = l.document_id
    left join app.variants v on v.id = l.variant_id
    left join app.products pr on pr.id = v.product_id
    cross join lateral (
      select jsonb_build_array(coalesce(sum(m.qty) filter (where m.bucket = 'on_hand'), 0),
                               coalesce(sum(m.qty) filter (where m.bucket = 'faulty'), 0)) as moved
        from app.stock_movements m
       where m.doc_type = 'credit_note' and m.doc_id = n.id and m.doc_line_id = l.id
    ) x
   where n.type_code = 381 and l.disposition is not null
     and x.moved <> case when coalesce(pr.tracking, 'none') = 'none' then jsonb_build_array(0, 0)
                         when l.disposition = 'faulty' then jsonb_build_array(0, l.qty)
                         else jsonb_build_array(l.qty, 0) end
  union all
  select 'I2 credit note movement off its lines', jsonb_build_object('movement_id', m.id)
    from app.stock_movements m
   where m.doc_type = 'credit_note'
     and not exists (select 1 from app.tax_document_lines l
                      where l.id = m.doc_line_id and l.document_id = m.doc_id and l.disposition is not null
                        and l.variant_id = m.variant_id and l.unit_id is not distinct from m.unit_id)
  union all
  select 'I2 movement without its document', jsonb_build_object('movement_id', m.id, 'doc_type', m.doc_type)
    from app.stock_movements m
   where m.doc_type in ('credit_note', 'trade_in', 'refurbishment')
     and not case m.doc_type
       when 'credit_note' then exists (
         select 1 from app.tax_documents d
          where d.id = m.doc_id and d.type_code = 381 and d.shop_id = m.shop_id and d.branch_id = m.branch_id)
       when 'trade_in' then exists (
         select 1 from app.trade_ins t
          where t.id = m.doc_id and t.status = 'completed' and t.shop_id = m.shop_id and t.branch_id = m.branch_id)
       else exists (
         select 1 from app.refurbishments r
          where r.id = m.doc_id and r.shop_id = m.shop_id and r.branch_id = m.branch_id)
     end
  union all
  select 'I2 trade-in device differs from its movements', jsonb_build_object('trade_in_id', t.id, 'moved', x.moved)
    from app.trade_ins t
    cross join lateral (
      select coalesce(sum(m.qty), 0) as moved,
             count(*) filter (where m.unit_id is distinct from t.unit_id or m.variant_id is distinct from t.variant_id
                                 or m.bucket <> 'on_hand') as other
        from app.stock_movements m
       where m.doc_type = 'trade_in' and m.doc_id = t.id
    ) x
   where x.other > 0
      or x.moved <> case when t.status = 'completed' and not t.needs_refurbishment then 1 else 0 end
  union all
  select 'I2 refurbishment differs from its movements', jsonb_build_object('refurbishment_id', r.id)
    from app.refurbishments r
    cross join lateral (
      select coalesce(sum(m.qty) filter (where m.unit_id = r.unit_id and m.bucket = 'on_hand'), 0) as on_hand,
             coalesce(sum(m.qty) filter (where m.unit_id = r.unit_id and m.bucket = 'faulty'), 0) as faulty,
             coalesce(sum(m.qty) filter (where m.unit_id is null and m.bucket = 'on_hand'), 0) as parts,
             count(*) filter (where m.unit_id <> r.unit_id or m.bucket not in ('on_hand', 'faulty')
                                 or (m.unit_id is null and m.bucket <> 'on_hand')) as other
        from app.stock_movements m
       where m.doc_type = 'refurbishment' and m.doc_id = r.id
    ) x
   where x.other > 0
      or x.on_hand <> (case when r.status = 'finished' then 1 else 0 end)
                      - (case when r.from_status = 'in_stock' then 1 else 0 end)
      or x.faulty <> -(case when r.from_status = 'faulty' then 1 else 0 end)
      or x.parts <> -coalesce((select sum((e ->> 'qty')::int) from jsonb_array_elements(r.parts) e), 0)

  -- Costs (D9): a returned line comes back at the cost it was sold at, the
  -- one its movements carry; other notes' lines move no goods and have none.
  union all
  select 'note line cost differs from its invoice line', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents n on n.id = l.document_id
    left join app.line_costs c on c.line_id = l.id
    left join app.line_costs o on o.line_id = l.original_line_id
   where n.type_code in (381, 383)
     and case when l.disposition is not null then
            c.line_id is null or o.line_id is null or c.unit_cost <> o.unit_cost or c.cost <> c.unit_cost * l.qty
            or exists (select 1
                         from app.stock_movements m
                         left join app.stock_movement_costs mc on mc.movement_id = m.id
                        where m.doc_type = 'credit_note' and m.doc_id = n.id and m.doc_line_id = l.id
                          and mc.unit_cost is distinct from c.unit_cost)
          else c.line_id is not null end

  -- Money (1.12): a note never credits more than its invoice line and its
  -- invoice carry (with their debits), with VAT: the customer never gets
  -- back more than they paid. (Each note rounds its own VAT, so the credited
  -- nets of a line priced with VAT may pass its net by a halala; the money
  -- may not.) Each tender gives back at most what it took on the sale (cash
  -- also what trade-in credit paid); a note names an invoice (388) and lines
  -- of it, of the same tax.
  union all
  select 'credit exceeds its invoice line', jsonb_build_object('line_id', l.id)
    from app.tax_document_lines l
    join app.tax_documents d on d.id = l.document_id
    cross join lateral (
      select coalesce(sum(c.total) filter (where n.type_code = 381), 0) as credited,
             coalesce(sum(c.total) filter (where n.type_code = 383), 0) as debited
        from app.tax_document_lines c
        join app.tax_documents n on n.id = c.document_id
       where c.original_line_id = l.id
    ) x
   where d.type_code = 388 and x.credited > l.total + x.debited
  union all
  select 'credit exceeds its invoice', jsonb_build_object('document_id', d.id)
    from app.tax_documents d
    cross join lateral (
      select coalesce(sum(n.amount_due) filter (where n.type_code = 381), 0) as credited,
             coalesce(sum(n.amount_due) filter (where n.type_code = 383), 0) as debited
        from app.tax_documents n
       where n.invoice_id = d.id
    ) x
   where d.type_code = 388 and x.credited > d.amount_due + x.debited
  union all
  select 'refunds exceed what the tender paid', jsonb_build_object('sale_id', x.sale_id, 'tender', x.tender)
    from (
      select i.sale_id, case when p.tender = 'trade_in' then 'cash' else p.tender end as tender,
             coalesce(sum(p.amount) filter (where p.direction = 'in'), 0) as paid,
             coalesce(sum(p.amount) filter (where p.direction = 'out'), 0) as refunded
        from app.tax_documents i
        join app.tax_documents d on d.id = i.id or d.invoice_id = i.id
        join app.payments p on p.document_id = d.id
       where i.type_code = 388 and p.tender not in ('document_transfer', 'store_credit')
       group by 1, 2
    ) x
   where x.refunded > x.paid
  union all
  select 'note of a document that is not an invoice', jsonb_build_object('document_id', n.id)
    from app.tax_documents n
    left join app.tax_documents i on i.id = coalesce(n.invoice_id, n.replaces_document_id)
   where (n.invoice_id is not null or n.replaces_document_id is not null) and i.type_code is distinct from 388
  union all
  select 'note line differs from its invoice line', jsonb_build_object('line_id', c.id)
    from app.tax_document_lines c
    join app.tax_documents n on n.id = c.document_id
    left join app.tax_document_lines l on l.id = c.original_line_id
   where n.type_code in (381, 383)
     and ((n.type_code = 381 and c.original_line_id is null)
          or (c.original_line_id is not null
              and (l.document_id is distinct from n.invoice_id or l.tax_category <> c.tax_category
                   or l.vat_rate_bp <> c.vat_rate_bp or c.variant_id is distinct from l.variant_id))
          or (c.disposition is not null and c.unit_id is distinct from l.unit_id))

  -- 9. A reissued invoice (reissue_invoice) is the one it replaces, for the
  -- same sale, with a new buyer: the same lines and money, beside a credit
  -- note of all of it; the devices' sale moves to it.
  union all
  select 'I9 reissued invoice differs from the one it replaces', jsonb_build_object('document_id', r.id)
    from app.tax_documents r
    join app.tax_documents i on i.id = r.replaces_document_id
   where r.sale_id is distinct from i.sale_id or r.branch_id <> i.branch_id or r.amount_due <> i.amount_due
      or r.net_total <> i.net_total or r.vat_total <> i.vat_total
      or not exists (select 1 from app.tax_documents c
                      where c.invoice_id = i.id and c.type_code = 381 and c.reason_code = 'buyer_details_correction'
                        and c.amount_due = i.amount_due)
      or (select count(*) from app.tax_document_lines l where l.document_id = r.id)
         <> (select count(*) from app.tax_document_lines l where l.document_id = i.id)
      or exists ((select l.line_no, l.variant_id, l.unit_id, l.description, l.qty, l.unit_price, l.discount, l.net, l.vat,
                         l.total, l.tax_category
                    from app.tax_document_lines l where l.document_id = r.id)
                 except
                 (select l.line_no, l.variant_id, l.unit_id, l.description, l.qty, l.unit_price, l.discount, l.net, l.vat,
                         l.total, l.tax_category
                    from app.tax_document_lines l where l.document_id = i.id))
  union all
  select 'I9 reissue credit note without its invoice', jsonb_build_object('document_id', c.id)
    from app.tax_documents c
   where c.type_code = 381 and c.reason_code = 'buyer_details_correction'
     and not exists (select 1 from app.tax_documents r where r.replaces_document_id = c.invoice_id)
  union all
  select 'I9 replaced invoice''s device still sold on it', jsonb_build_object('unit_sale_id', s.id)
    from app.unit_sales s
    join app.tax_document_lines l on l.id = s.line_id
   where s.returned_at is null
     and exists (select 1 from app.tax_documents r where r.replaces_document_id = l.document_id)

  -- 6. An invoice is on its sale's shift (a reissued one on none); a note's
  -- payments are on the shift it names, the drawer its money went through.
  union all
  select 'I6 invoice on another shift than its sale''s', jsonb_build_object('document_id', d.id)
    from app.tax_documents d
    join app.sales s on s.id = d.sale_id
   where d.type_code = 388
     and d.shift_id is distinct from case when d.replaces_document_id is null then s.shift_id end
  union all
  select 'I6 note payments off its shift', jsonb_build_object('payment_id', p.id)
    from app.payments p
    join app.tax_documents n on n.id = p.document_id
   where n.type_code in (381, 383) and p.tender <> 'document_transfer' and p.shift_id is distinct from n.shift_id

  -- Store credit: one ledger row per store credit payment, its amount
  -- against the document's customer; a balance never below zero.
  union all
  select 'store credit ledger differs from its payments', jsonb_build_object('payment_id', p.id, 'ledger_id', l.id)
    from app.payments p
    full join app.store_credit_ledger l on l.payment_id = p.id
    left join app.tax_documents d on d.id = p.document_id
   where (p.tender = 'store_credit' or l.payment_id is not null)
     and (p.id is null or l.id is null or p.tender <> 'store_credit'
          or l.delta <> case p.direction when 'in' then -p.amount else p.amount end
          or l.customer_id is distinct from d.customer_id or l.branch_id <> p.branch_id)
  union all
  select 'store credit below zero', jsonb_build_object('customer_id', x.customer_id)
    from (select l.customer_id, sum(l.delta) over (partition by l.customer_id order by l.seq) as balance
            from app.store_credit_ledger l) x
   where x.balance < 0
   group by x.customer_id

  -- Trade-ins: a completed one is paid its agreed price exactly, the way
  -- it says (cash from its shift's drawer, store credit to its seller, a
  -- bank transfer outside, or a sale's tender with its surplus), and has
  -- its device, bought by it; one not completed is paid nothing.
  union all
  select 'trade-in money differs from its price', jsonb_build_object('trade_in_id', t.id)
    from app.trade_ins t
    cross join lateral (
      select coalesce((select sum(m.amount) from app.cash_movements m where m.trade_in_id = t.id), 0) as cash,
             coalesce((select sum(l.delta) from app.store_credit_ledger l where l.trade_in_id = t.id), 0) as credit,
             coalesce((select sum(p.amount) from app.payments p where p.trade_in_id = t.id), 0) as applied,
             exists (select 1 from app.cash_movements m
                      where m.trade_in_id = t.id
                        and (m.shift_id is distinct from t.shift_id or m.branch_id <> t.branch_id)) as off_shift,
             exists (select 1 from app.payments p
                       join app.tax_documents d on d.id = p.document_id
                      where p.trade_in_id = t.id
                        and (d.sale_id is distinct from t.sale_id or d.type_code <> 388 or p.direction <> 'in')) as off_sale,
             exists (select 1 from app.store_credit_ledger l
                      where l.trade_in_id = t.id
                        and (l.customer_id <> t.seller_customer_id
                             or l.reason <> case when t.payout_method = 'sale' then 'trade_in_surplus'
                                                 else 'trade_in' end)) as off_credit
    ) x
   where x.off_shift or x.off_sale or x.off_credit
      or case t.payout_method
           when 'cash' then x.cash <> t.agreed_price or x.credit <> 0 or x.applied <> 0
           when 'store_credit' then x.credit <> t.agreed_price or x.cash <> 0 or x.applied <> 0
           when 'bank_transfer' then x.cash <> 0 or x.credit <> 0 or x.applied <> 0
           when 'sale' then x.cash + x.credit + x.applied <> t.agreed_price or (x.cash > 0 and x.credit > 0)
           else x.cash <> 0 or x.credit <> 0 or x.applied <> 0
         end
  union all
  select 'completed trade-in without its device', jsonb_build_object('trade_in_id', t.id)
    from app.trade_ins t
    left join app.device_units u on u.id = t.unit_id
   where t.status = 'completed'
     and (u.id is null or u.variant_id <> t.variant_id
          or (t.imei1 is not null and t.imei1 is distinct from u.imei1 and t.imei1 is distinct from u.imei2)
          or not exists (select 1 from app.unit_events e
                          where e.unit_id = t.unit_id and e.type = 'bought_from_customer' and e.doc_type = 'trade_in'
                            and e.doc_id = t.id))

  -- 15. A seller is identified by the number of an ID, in its type's
  -- format; no file of a trade-in could be an image of one.
  union all
  select 'I15 trade-in seller''s ID number malformed', jsonb_build_object('trade_in_id', t.id)
    from app.trade_ins t
   where t.seller_id_number is null
      or not case t.seller_id_type
               when 'national_id' then t.seller_id_number ~ '^1[0-9]{9}$'
               when 'iqama' then t.seller_id_number ~ '^2[0-9]{9}$'
               else t.seller_id_number ~ '^[A-Z0-9]{5,20}$' end
  union all
  select 'I15 trade-in file that could be an ID image', jsonb_build_object('attachment_id', f.id)
    from app.attachments f
   where f.entity_type = 'trade_in' and f.kind not in ('photo', 'evidence', 'signature')

  -- 13. A trade-in's and a return's files carry their branch (2.3).
  union all
  select 'I13 attachment off its trade-in''s branch', jsonb_build_object('attachment_id', f.id)
    from app.attachments f
    join app.trade_ins t on t.id = f.entity_id
   where f.entity_type = 'trade_in' and f.branch_id is distinct from t.branch_id
  union all
  select 'I13 attachment off its credit note''s branch', jsonb_build_object('attachment_id', f.id)
    from app.attachments f
    join app.tax_documents n on n.id = f.entity_id
   where f.entity_type = 'credit_note' and f.branch_id is distinct from n.branch_id

  -- Warranties: one per device sold on an invoice, from its delivery, of
  -- the invoice's customer; void exactly when, and as, the sale ended.
  union all
  select 'warranty and the device''s sale disagree', jsonb_build_object('line_id', s.line_id)
    from app.unit_sales s
    join app.tax_document_lines l on l.id = s.line_id
    join app.tax_documents d on d.id = l.document_id
    left join app.warranties w on w.line_id = s.line_id
   where w.id is null or w.unit_id <> s.unit_id or w.document_id <> d.id or w.branch_id <> d.branch_id
      or w.document_no <> d.document_no or w.delivered_at <> s.sold_at or w.customer_id is distinct from d.customer_id
      or (w.voided_at is null) <> (s.returned_at is null) or w.void_reason is distinct from s.ended_by
  union all
  select 'warranty and the device''s sale disagree', jsonb_build_object('warranty_id', w.id)
    from app.warranties w
   where not exists (select 1 from app.unit_sales s where s.line_id = w.line_id)

  -- PDPL: an anonymized customer is no longer anyone: no name, phone,
  -- email, address or notes, no consent notes, no parked cart.
  union all
  select 'anonymized customer with personal data', jsonb_build_object('customer_id', c.id)
    from app.customers c
   where c.anonymized_at is not null
     and (c.name is not null or c.phone is not null or c.email is not null or c.address is not null
          or c.notes is not null
          or exists (select 1 from app.customer_consents k where k.customer_id = c.id and k.note is not null)
          or exists (select 1 from app.parked_carts pc where pc.customer_id = c.id))

  -- A refurbishment holds its device in repair, in its branch, while open;
  -- a finished one graded it; one a trade-in opened is that trade-in's.
  union all
  select 'refurbishment and its device disagree', jsonb_build_object('refurbishment_id', r.id)
    from app.refurbishments r
    join app.device_units u on u.id = r.unit_id
   where (r.status = 'open' and (u.status <> 'in_repair' or u.branch_id <> r.branch_id))
      or (r.status = 'finished' and not exists (
            select 1 from app.unit_events e
             where e.unit_id = r.unit_id and e.type = 'refurbished' and e.doc_type = 'refurbishment' and e.doc_id = r.id))
      or (r.trade_in_id is not null and not exists (
            select 1 from app.trade_ins t where t.id = r.trade_in_id and t.unit_id = r.unit_id and t.status = 'completed'))
$$;

-- ---------------------------------------------------------------------------
-- Grants: what the queries call as `authenticated`. document_visible was
-- dropped and made again above, so it is granted again.
-- ---------------------------------------------------------------------------
grant execute on function
  private.document_visible(boolean, uuid),
  private.document_links(uuid),
  private.document_channel(uuid, uuid),
  private.trade_in_seller(uuid),
  private.event_cost(uuid, text, uuid, uuid),
  private.returnable_lines(uuid, uuid),
  private.trade_in_quote(uuid, text, int, int)
to authenticated;
