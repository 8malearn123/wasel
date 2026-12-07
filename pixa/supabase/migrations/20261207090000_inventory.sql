-- M1, the catalog and inventory: tables, row level security, the helpers the
-- endpoints share, and the module's invariants (docs/contracts.md 1.11, 1.14,
-- 1.15, 3.8, 3.9 and section 4 M1). The endpoints are in the next files.
--
-- Every row carries shop_id and points to its parents by (id, shop_id), so
-- no row can reach into another shop (invariant 13). A document's rows also
-- carry its branch_id, read by the branch's members only (2.3). Costs live in
-- their own tables, readable with cost.view only (invariant 12). The ledgers
-- (stock_movements, unit_events) are append-only; stock_levels and
-- variant_costs are projections that the commands keep in step with them.

-- ---------------------------------------------------------------------------
-- Document numbers: goods receipts GR-000001 and stock adjustments
-- ADJ-000001, per shop (contracts 1.10). The counter row is made the first
-- time a shop numbers one (private.next_inventory_no).
-- ---------------------------------------------------------------------------
alter table app.doc_counters drop constraint doc_counters_kind_check;
alter table app.doc_counters add constraint doc_counters_kind_check check (kind in (
  'purchase_order', 'transfer', 'repair_ticket', 'stocktake', 'goods_receipt', 'stock_adjustment'));

-- ---------------------------------------------------------------------------
-- The catalog: categories, products, variants (contracts 1.11).
-- ---------------------------------------------------------------------------
create table app.categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  name text not null check (char_length(name) between 1 and 120),
  parent_id uuid,
  archived_at timestamptz,
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (parent_id, shop_id) references app.categories (id, shop_id),
  check (parent_id <> id)
);
create index categories_shop on app.categories (shop_id);
create index categories_parent on app.categories (parent_id, shop_id);

-- A device is serialized and a service is not stocked; accessories and parts
-- are counted by quantity or by serial number.
create table app.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  kind text not null check (kind in ('device', 'accessory', 'part', 'service')),
  name text not null check (char_length(name) between 1 and 120),
  brand text check (char_length(brand) between 1 and 120),
  model text check (char_length(model) between 1 and 120),
  category_id uuid,
  tracking text not null check (tracking in ('serialized', 'quantity', 'none')),
  warranty_months int check (warranty_months between 0 and 120),
  archived_at timestamptz,
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (category_id, shop_id) references app.categories (id, shop_id),
  check ((kind = 'service') = (tracking = 'none')),
  check (kind <> 'device' or tracking = 'serialized')
);
create index products_shop_name on app.products (shop_id, name);
create index products_category on app.products (category_id, shop_id);

-- Type allocation codes (the first 8 digits of an IMEI) that point a scan to
-- its model (check_imei).
create table app.product_tac_codes (
  product_id uuid not null,
  shop_id uuid not null,
  tac text not null check (tac ~ '^[0-9]{8}$'),
  primary key (product_id, tac),
  foreign key (product_id, shop_id) references app.products (id, shop_id)
);
create index product_tac_codes_tac on app.product_tac_codes (shop_id, tac);

-- A variant's price includes VAT when the shop's prices do (1.7). Its label
-- is computed: product name, storage, color, region (private.variant_label).
-- SKUs and barcodes are one namespace per shop, case-insensitive, and stay
-- taken while the variant is archived.
create table app.variants (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  product_id uuid not null,
  color text check (char_length(color) between 1 and 60),
  storage text check (char_length(storage) between 1 and 60),
  region text check (char_length(region) between 1 and 60),
  sku text check (sku ~ '^\S{1,64}$'),
  barcode text check (barcode ~ '^[!-~]{1,64}$'),
  identity text not null check (identity in ('imei', 'imei_dual', 'serial', 'none')),
  price bigint not null check (price between 0 and 10000000),
  tax_category text not null default 'S' check (tax_category in ('S', 'Z', 'E', 'O')),
  reorder_point int check (reorder_point >= 0),
  archived_at timestamptz,
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (product_id, shop_id) references app.products (id, shop_id)
);
create unique index variants_sku on app.variants (shop_id, upper(sku)) where sku is not null;
create unique index variants_barcode on app.variants (shop_id, upper(barcode)) where barcode is not null;
create unique index variants_attributes on app.variants (
  product_id, lower(coalesce(storage, '')), lower(coalesce(color, '')), lower(coalesce(region, '')));

-- The weighted average of a variant across the shop (D9, 1.11): new devices,
-- accessories and parts. qty_basis is the pooled quantity the shop owns.
create table app.variant_costs (
  variant_id uuid primary key,
  shop_id uuid not null,
  avg_cost bigint not null default 0 check (avg_cost >= 0),
  qty_basis bigint not null default 0 check (qty_basis >= 0),
  updated_at timestamptz not null default private.clock_now(),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id)
);
create index variant_costs_shop on app.variant_costs (shop_id);

create table app.price_history (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  variant_id uuid not null,
  price bigint not null check (price between 0 and 10000000),
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index price_history_variant on app.price_history (variant_id, at desc);

-- ---------------------------------------------------------------------------
-- Devices (contracts 1.11, 3.9). One row per device, for its whole life: a
-- device the shop sold and buys back returns to the same row (invariant 1).
-- A new device sells at its variant's price; used, refurbished and open-box
-- ones may carry their own.
-- ---------------------------------------------------------------------------
create table app.device_units (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  variant_id uuid not null,
  imei1 text check (imei1 ~ '^[0-9]{15}$'),
  imei2 text check (imei2 ~ '^[0-9]{15}$'),
  serial_no text check (serial_no ~ '^\S{1,64}$'),
  condition text not null check (condition in ('new', 'open_box', 'used', 'refurbished')),
  grade text check (char_length(grade) between 1 and 20),
  status text not null check (status in (
    'in_stock', 'reserved', 'sold', 'in_repair', 'in_transfer', 'faulty', 'returned_to_supplier', 'written_off')),
  branch_id uuid not null,
  price bigint check (price between 0 and 10000000),
  battery_health_pct int check (battery_health_pct between 0 and 100),
  supplier_warranty_until date,
  notes text check (char_length(notes) <= 500),
  acquisition text not null check (acquisition in ('purchase', 'opening_balance', 'trade_in')),
  supplier_id uuid,
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default private.clock_now(),
  updated_at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  check (imei1 <> imei2),
  check (imei2 is null or imei1 is not null),
  check (imei1 is not null or serial_no is not null),
  check (condition <> 'new' or price is null)
);
create unique index device_units_imei1 on app.device_units (shop_id, imei1) where imei1 is not null;
create unique index device_units_imei2 on app.device_units (shop_id, imei2) where imei2 is not null;
create unique index device_units_serial on app.device_units (shop_id, upper(serial_no)) where serial_no is not null;
create index device_units_stock on app.device_units (variant_id, branch_id, status);
create index device_units_shop on app.device_units (shop_id, created_at desc);

-- Every IMEI of the shop, of either slot, once (contracts 1.11): the two
-- unique indexes above cannot see unit A's imei1 equal to unit B's imei2.
-- Kept by a trigger, so no path that writes device_units can miss it.
create table app.unit_imeis (
  shop_id uuid not null,
  imei text not null check (imei ~ '^[0-9]{15}$'),
  unit_id uuid not null,
  slot smallint not null check (slot in (1, 2)),
  primary key (shop_id, imei),
  unique (unit_id, slot),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id)
);

create function private.sync_unit_imeis() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.imei1 is not distinct from old.imei1 and new.imei2 is not distinct from old.imei2 then
      return null;
    end if;
    delete from app.unit_imeis i where i.unit_id = old.id;
  end if;
  insert into app.unit_imeis (shop_id, imei, unit_id, slot)
  select new.shop_id, x.imei, new.id, x.slot
    from (values (new.imei1, 1::smallint), (new.imei2, 2::smallint)) as x(imei, slot)
   where x.imei is not null;
  return null;
end
$$;
create trigger sync_unit_imeis after insert or update of imei1, imei2 on app.device_units
  for each row execute function private.sync_unit_imeis();

-- What the device cost the shop (D9): the acquisition cost always, and the
-- device's own cost when it is valued by itself (used, refurbished, open
-- box). Null for new devices: they are valued at their variant's average.
create table app.unit_costs (
  unit_id uuid primary key,
  shop_id uuid not null,
  acquisition_cost bigint not null check (acquisition_cost between 0 and 10000000),
  specific_cost bigint check (specific_cost >= 0),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id)
);
create index unit_costs_shop on app.unit_costs (shop_id);

-- The device's life (3.9): one row per transition or change, the source of
-- its history page. seq orders rows of one transaction.
create table app.unit_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null,
  unit_id uuid not null,
  type text not null check (type ~ '^[a-z_]{1,40}$'),
  from_status text,
  to_status text not null,
  branch_id uuid not null,
  doc_type text check (doc_type ~ '^[a-z_]{1,40}$'),
  doc_id uuid,
  details jsonb check (details is null or jsonb_typeof(details) = 'object'),
  member_id uuid,
  at timestamptz not null default private.clock_now(),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check ((doc_type is null) = (doc_id is null))
);
create index unit_events_unit on app.unit_events (unit_id, seq);
create index unit_events_shop on app.unit_events (shop_id);

-- ---------------------------------------------------------------------------
-- Stock (contracts 1.11, invariant 2): every change is a movement of a
-- document, and the levels are their sum. Serialized stock moves one unit
-- per row.
-- ---------------------------------------------------------------------------
create table app.stock_movements (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  shop_id uuid not null,
  branch_id uuid not null,
  variant_id uuid not null,
  unit_id uuid,
  bucket text not null check (bucket in ('on_hand', 'reserved', 'in_transit', 'faulty')),
  qty int not null check (qty <> 0),
  doc_type text not null check (doc_type ~ '^[a-z_]{1,40}$'),
  doc_id uuid not null,
  doc_line_id uuid,
  reason text check (reason ~ '^[a-z_]{1,40}$'),
  member_id uuid,
  at timestamptz not null default private.clock_now(),
  unique (id, shop_id, branch_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index stock_movements_level on app.stock_movements (variant_id, branch_id, bucket);
create index stock_movements_shop_at on app.stock_movements (shop_id, at desc, seq desc);
create index stock_movements_doc on app.stock_movements (doc_id);
create index stock_movements_unit on app.stock_movements (unit_id) where unit_id is not null;

-- The cost of each unit a movement carries: what was paid for receipts, the
-- average or the device's own cost for everything else.
create table app.stock_movement_costs (
  movement_id uuid primary key,
  shop_id uuid not null,
  branch_id uuid not null,
  unit_cost bigint not null check (unit_cost >= 0),
  foreign key (movement_id, shop_id, branch_id) references app.stock_movements (id, shop_id, branch_id)
);
create index stock_movement_costs_shop on app.stock_movement_costs (shop_id);

-- available = on_hand - reserved. Written only by private.post_moves.
create table app.stock_levels (
  variant_id uuid not null,
  branch_id uuid not null,
  shop_id uuid not null,
  on_hand int not null default 0 check (on_hand >= 0),
  reserved int not null default 0 check (reserved >= 0),
  in_transit int not null default 0 check (in_transit >= 0),
  faulty int not null default 0 check (faulty >= 0),
  updated_at timestamptz not null default private.clock_now(),
  primary key (variant_id, branch_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  check (reserved <= on_hand)
);
create index stock_levels_shop on app.stock_levels (shop_id, branch_id);

-- ---------------------------------------------------------------------------
-- Documents: goods receipts, stock adjustments, stocktakes, imports. The
-- commands write a document's movements before its row: its number is taken
-- last (1.11), so its id is made first and the movements point to it.
-- A document's lines carry its branch_id, which the foreign keys hold equal
-- to the document's: row level security shows them to the branch's members
-- (2.3), as it does the stock movements.
-- ---------------------------------------------------------------------------
create table app.goods_receipts (
  id uuid primary key,
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  receipt_no text not null,
  kind text not null check (kind in ('purchase', 'opening_balance', 'rma_return')),
  supplier_id uuid,
  purchase_order_id uuid,
  rma_return_id uuid,
  supplier_ref text check (char_length(supplier_ref) between 1 and 120),
  note text check (char_length(note) <= 500),
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  unique (id, shop_id, branch_id),
  unique (shop_id, receipt_no),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index goods_receipts_shop_at on app.goods_receipts (shop_id, at desc);

-- A line's cost is on its movements (stock_movement_costs), out of reach
-- without cost.view.
create table app.goods_receipt_lines (
  id uuid primary key,
  receipt_id uuid not null,
  shop_id uuid not null,
  branch_id uuid not null,
  line_no int not null check (line_no >= 1),
  variant_id uuid not null,
  qty int not null check (qty >= 1),
  po_line_id uuid,
  unique (receipt_id, line_no),
  foreign key (receipt_id, shop_id, branch_id) references app.goods_receipts (id, shop_id, branch_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id)
);
create index goods_receipt_lines_shop on app.goods_receipt_lines (shop_id);

create table app.stocktakes (
  id uuid primary key,
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  stocktake_no text not null,
  status text not null default 'counting' check (status in ('counting', 'submitted', 'applied', 'canceled')),
  scope jsonb not null check (jsonb_typeof(scope) = 'object'),
  blind boolean not null default true,
  note text check (char_length(note) <= 500),
  started_by uuid not null,
  started_at timestamptz not null default private.clock_now(),
  submitted_at timestamptz,
  applied_at timestamptz,
  canceled_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) between 1 and 500),
  unique (id, shop_id, branch_id),
  unique (shop_id, stocktake_no),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (started_by, shop_id) references app.memberships (id, shop_id),
  check ((status = 'canceled') = (canceled_at is not null)),
  check ((status = 'applied') = (applied_at is not null))
);
create index stocktakes_shop on app.stocktakes (shop_id, started_at desc);
create index stocktakes_open on app.stocktakes (branch_id) where status in ('counting', 'submitted');

-- One line per variant in scope. snapshot_expected is on_hand when the
-- stocktake started; submit_stocktake sets expected (the snapshot plus the
-- movements since: on_hand then), counted and variance, and for serialized
-- lines the devices missing and the written-off devices found.
create table app.stocktake_lines (
  id uuid primary key default gen_random_uuid(),
  stocktake_id uuid not null,
  shop_id uuid not null,
  branch_id uuid not null,
  variant_id uuid not null,
  snapshot_expected int not null check (snapshot_expected >= 0),
  expected int check (expected >= 0),
  counted int check (counted >= 0),
  variance int,
  missing_unit_ids uuid[] not null default '{}',
  found_unit_ids uuid[] not null default '{}',
  unique (stocktake_id, variant_id),
  unique (id, shop_id, branch_id),
  foreign key (stocktake_id, shop_id, branch_id) references app.stocktakes (id, shop_id, branch_id),
  foreign key (variant_id, shop_id) references app.variants (id, shop_id),
  check ((expected is null) = (counted is null) and (counted is null) = (variance is null)),
  check (variance is null or variance = counted - expected)
);
create index stocktake_lines_shop on app.stocktake_lines (shop_id);

-- Quantity counts, one per counter: a new count from the same member
-- replaces theirs; the line's count is the sum.
create table app.stocktake_counts (
  line_id uuid not null,
  member_id uuid not null,
  shop_id uuid not null,
  branch_id uuid not null,
  qty int not null check (qty between 0 and 1000000),
  at timestamptz not null default private.clock_now(),
  primary key (line_id, member_id),
  foreign key (line_id, shop_id, branch_id) references app.stocktake_lines (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id)
);
create index stocktake_counts_shop on app.stocktake_counts (shop_id);

-- Devices scanned, by IMEI or (serial-only devices) serial number. unit_id
-- is null for a code no device of the shop has.
create table app.stocktake_scans (
  id uuid primary key default gen_random_uuid(),
  stocktake_id uuid not null,
  shop_id uuid not null,
  branch_id uuid not null,
  imei text check (imei ~ '^[0-9]{15}$'),
  serial_no text check (serial_no ~ '^\S{1,64}$'),
  unit_id uuid,
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  foreign key (stocktake_id, shop_id, branch_id) references app.stocktakes (id, shop_id, branch_id),
  foreign key (unit_id, shop_id) references app.device_units (id, shop_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check ((imei is null) <> (serial_no is null))
);
create unique index stocktake_scans_imei on app.stocktake_scans (stocktake_id, imei) where imei is not null;
create unique index stocktake_scans_serial on app.stocktake_scans (stocktake_id, upper(serial_no)) where serial_no is not null;
create index stocktake_scans_shop on app.stocktake_scans (shop_id);
create index stocktake_scans_unit on app.stocktake_scans (stocktake_id, unit_id);

-- reason 'stocktake': the document apply_stocktake writes; each movement
-- carries the reason its line was resolved with.
create table app.stock_adjustments (
  id uuid primary key,
  shop_id uuid not null references app.shops (id),
  branch_id uuid not null,
  adjustment_no text not null,
  reason text not null check (reason in (
    'damaged', 'lost', 'stolen', 'found', 'correction', 'internal_use', 'mark_faulty', 'cleared', 'stocktake')),
  stocktake_id uuid,
  note text check (char_length(note) <= 500),
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  unique (id, shop_id),
  unique (shop_id, adjustment_no),
  unique (stocktake_id),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (stocktake_id, shop_id, branch_id) references app.stocktakes (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check ((reason = 'stocktake') = (stocktake_id is not null))
);
create index stock_adjustments_shop on app.stock_adjustments (shop_id, at desc);

-- import_batch in commit mode: what one file made. branch_id: the branch of
-- an opening stock import (and its receipt's); none for the catalog's.
create table app.import_batches (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references app.shops (id),
  branch_id uuid,
  kind text not null check (kind in ('products', 'opening_stock', 'customers', 'suppliers')),
  rows int not null check (rows between 1 and 2000),
  created jsonb not null check (jsonb_typeof(created) = 'object'),
  receipt_id uuid,
  member_id uuid not null,
  at timestamptz not null default private.clock_now(),
  foreign key (branch_id, shop_id) references app.branches (id, shop_id),
  foreign key (receipt_id, shop_id, branch_id) references app.goods_receipts (id, shop_id, branch_id),
  foreign key (member_id, shop_id) references app.memberships (id, shop_id),
  check ((branch_id is not null) = (kind = 'opening_stock')),
  check (receipt_id is null or branch_id is not null)
);
create index import_batches_shop on app.import_batches (shop_id, at desc);

-- Ledgers and issued documents (contracts 1.10, 1.14).
select private.make_append_only('app.price_history');
select private.make_append_only('app.unit_events');
select private.make_append_only('app.stock_movements');
select private.make_append_only('app.stock_movement_costs');
select private.make_append_only('app.goods_receipts');
select private.make_append_only('app.goods_receipt_lines');
select private.make_append_only('app.stock_adjustments');
select private.make_append_only('app.import_batches');

-- ---------------------------------------------------------------------------
-- Row level security. Members read their shop's catalog, stock levels and
-- devices with their history in every branch; its documents (receipts,
-- adjustments, stocktakes, stock movements, imports) only in their own
-- branches (2.3). Costs need cost.view (invariant 12), so they come back null
-- to everyone else. The SECURITY INVOKER queries read under these rules.
-- ---------------------------------------------------------------------------
alter table app.categories enable row level security;
alter table app.products enable row level security;
alter table app.product_tac_codes enable row level security;
alter table app.variants enable row level security;
alter table app.variant_costs enable row level security;
alter table app.price_history enable row level security;
alter table app.device_units enable row level security;
alter table app.unit_imeis enable row level security;
alter table app.unit_costs enable row level security;
alter table app.unit_events enable row level security;
alter table app.stock_movements enable row level security;
alter table app.stock_movement_costs enable row level security;
alter table app.stock_levels enable row level security;
alter table app.goods_receipts enable row level security;
alter table app.goods_receipt_lines enable row level security;
alter table app.stocktakes enable row level security;
alter table app.stocktake_lines enable row level security;
alter table app.stocktake_counts enable row level security;
alter table app.stocktake_scans enable row level security;
alter table app.stock_adjustments enable row level security;
alter table app.import_batches enable row level security;

create policy member_read on app.categories for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.products for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.product_tac_codes for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.variants for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.price_history for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.device_units for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.unit_imeis for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.unit_events for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy member_read on app.stock_levels for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[]));
create policy cost_read on app.variant_costs for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('cost.view'))::uuid[]));
create policy cost_read on app.unit_costs for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('cost.view'))::uuid[]));

-- The documents: in the member's branches.
create policy member_read on app.stock_movements for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy cost_read on app.stock_movement_costs for select to authenticated
  using (shop_id = any ((select private.shops_with_perm('cost.view'))::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.goods_receipts for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.goods_receipt_lines for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.stocktakes for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.stocktake_lines for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.stocktake_counts for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.stocktake_scans for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
create policy member_read on app.stock_adjustments for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and branch_id = any ((select private.my_branch_ids())::uuid[]));
-- A catalog import has no branch: the shop's.
create policy member_read on app.import_batches for select to authenticated
  using (shop_id = any ((select private.my_shop_ids())::uuid[])
         and (branch_id is null or branch_id = any ((select private.my_branch_ids())::uuid[])));

grant select on
  app.categories, app.products, app.product_tac_codes, app.variants, app.variant_costs, app.price_history,
  app.device_units, app.unit_imeis, app.unit_costs, app.unit_events, app.stock_movements,
  app.stock_movement_costs, app.stock_levels, app.goods_receipts, app.goods_receipt_lines, app.stocktakes,
  app.stocktake_lines, app.stocktake_counts, app.stocktake_scans, app.stock_adjustments, app.import_batches
to authenticated;

-- ---------------------------------------------------------------------------
-- Errors (contracts 2.4).
-- ---------------------------------------------------------------------------
insert into private.error_catalog (key, message_ar, hint_ar, message_en, hint_en, source) values
  ('serial_duplicate', 'الرقم التسلسلي {serial_no} مسجل لجهاز آخر في محلك.', 'افتح سيرة الجهاز للتحقق، ولا تكرر الاستلام.',
   'Serial number {serial_no} is registered to another device in your shop.',
   'Open the device history to check, and do not receive it twice.', 'db');

-- ---------------------------------------------------------------------------
-- Readers and shapes the queries share (granted to authenticated below).
-- ---------------------------------------------------------------------------

-- A date, YYYY-MM-DD (contracts 1.13).
create function private.get_date(p jsonb, p_key text, p_required boolean, p_path text default '')
returns date
language plpgsql stable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  t := p ->> p_key;
  if jsonb_typeof(v) <> 'string' or t !~ '^\d{4}-\d{2}-\d{2}$' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('date'::text));
  end if;
  begin
    return t::date;
  exception when others then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('date'::text));
  end;
  return null;
end
$$;

-- An array of uuids, at most p_max, none repeated.
create function private.get_uuids(p jsonb, p_key text, p_required boolean, p_max int, p_path text default '')
returns uuid[]
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p -> p_key;
  out uuid[] := '{}';
  i int;
  t text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform private.invalid(p_path || p_key, 'required'); end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'array' then
    perform private.invalid(p_path || p_key, 'type', to_jsonb('array'::text));
  end if;
  if jsonb_array_length(v) > p_max then
    perform private.invalid(p_path || p_key, 'max_items', to_jsonb(p_max));
  end if;
  for i in 0 .. jsonb_array_length(v) - 1 loop
    t := v ->> i;
    if jsonb_typeof(v -> i) <> 'string'
       or t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform private.invalid(p_path || p_key || '[' || i || ']', 'type', to_jsonb('uuid'::text));
    end if;
    if t::uuid = any (out) then
      perform private.invalid(p_path || p_key || '[' || i || ']', 'duplicate');
    end if;
    out := out || t::uuid;
  end loop;
  return out;
end
$$;

-- Page = { limit?: 1..200 (default 50), cursor?: string } (contracts 1.2).
-- The cursor is opaque to the app: base64 of the last row's sort key, a JSON
-- array whose elements have the types p_types ('text', 'uuid', 'ts', 'int').
-- Returns { limit, after? }: after is the decoded key, absent on the first
-- page (so `p -> 'after'` is SQL null).
create function private.read_page(p jsonb, p_types text[]) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_page jsonb := p -> 'page';
  v_limit int := 50;
  v_cursor text;
  v_after jsonb;
  v_el jsonb;
  i int;
begin
  if v_page is null or jsonb_typeof(v_page) = 'null' then
    return jsonb_build_object('limit', v_limit);
  end if;
  perform private.check_fields(v_page, array['limit', 'cursor'], 'page.');
  v_limit := coalesce(private.get_int(v_page, 'limit', false, 1, 200, 'page.'), 50);
  v_cursor := private.get_text(v_page, 'cursor', false, 2000, 'page.');
  if v_cursor is not null then
    begin
      v_after := convert_from(decode(v_cursor, 'base64'), 'UTF8')::jsonb;
    exception when others then
      v_after := null;
    end;
    if v_after is null or jsonb_typeof(v_after) <> 'array' or jsonb_array_length(v_after) <> cardinality(p_types) then
      perform private.invalid('page.cursor', 'format');
    end if;
    for i in 1 .. cardinality(p_types) loop
      v_el := v_after -> (i - 1);
      if not coalesce(case p_types[i]
          when 'text' then jsonb_typeof(v_el) = 'string'
          when 'uuid' then jsonb_typeof(v_el) = 'string'
            and (v_el #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          when 'ts' then jsonb_typeof(v_el) = 'string'
            and (v_el #>> '{}') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:\d{2})?|Z)$'
          when 'int' then jsonb_typeof(v_el) = 'number' and (v_el #>> '{}') ~ '^-?[0-9]{1,18}$'
        end, false) then
        perform private.invalid('page.cursor', 'format');
      end if;
    end loop;
  end if;
  return jsonb_build_object('limit', v_limit)
      || case when v_after is not null then jsonb_build_object('after', v_after) else '{}'::jsonb end;
end
$$;

-- Paged<T> (contracts 1.2) from up to limit + 1 rows [{ item, key }], in
-- order: the first `limit` items, and a cursor after the last of them when
-- there are more.
create function private.paged(p_rows jsonb, p_limit int) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(r.value -> 'item' order by r.ord)
        from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as r(value, ord)
       where r.ord <= p_limit), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > p_limit then
      replace(encode(convert_to((p_rows -> (p_limit - 1) -> 'key')::text, 'UTF8'), 'base64'), E'\n', '') end
  )
$$;

-- A variant's label (contracts 1.13): the product's name, then storage,
-- color and region, each when present.
create function private.variant_label(p_name text, p_storage text, p_color text, p_region text) returns text
language sql immutable set search_path = ''
as $$ select concat_ws(' · ', p_name, p_storage, p_color, p_region) $$;

-- UnitSummary (contracts 1.13). price: the device's own, else its variant's.
-- p_cost is null for whoever lacks cost.view: the queries read it under row
-- level security, the commands check the permission.
create function private.unit_json(u app.device_units, p_variant_price bigint, p_cost bigint) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'id', u.id, 'imei1', u.imei1, 'imei2', u.imei2, 'serial_no', u.serial_no, 'variant_id', u.variant_id,
    'condition', u.condition, 'grade', u.grade, 'status', u.status, 'branch_id', u.branch_id,
    'price', coalesce(u.price, p_variant_price), 'cost', p_cost)
$$;

-- A document's number, for the ledgers that point to documents by type and
-- id (stock_movements, unit_events). Each module adds its documents here.
-- SECURITY DEFINER: a device's history is shop-wide (2.3), so it names
-- documents of branches the caller cannot open; it gets their number, only
-- in the caller's shops.
create function private.document_no(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'goods_receipt' then (
      select r.receipt_no from app.goods_receipts r where r.id = p_id and r.shop_id = any (private.my_shop_ids()))
    when 'stock_adjustment' then (
      select a.adjustment_no from app.stock_adjustments a where a.id = p_id and a.shop_id = any (private.my_shop_ids()))
  end
$$;

-- ---------------------------------------------------------------------------
-- Locks (contracts 1.11). Before units, a command that gives or changes
-- IMEIs and serial numbers takes the shop's IMEI lock, so two receipts of
-- one device run one after the other and the second sees the first. Catalog
-- writes that check codes or the category tree take the shop's catalog lock.
-- ---------------------------------------------------------------------------
create function private.lock_imeis(p_shop uuid) returns void
language plpgsql set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pixa.imei:' || p_shop::text, 0));
end
$$;

create function private.lock_catalog(p_shop uuid) returns void
language plpgsql set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pixa.catalog:' || p_shop::text, 0));
end
$$;

-- The stock_levels rows of the pairs [{ variant_id, branch_id }], made when
-- missing and locked, in (variant_id, branch_id) order.
create function private.lock_levels(p_shop uuid, p_pairs jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select distinct x.variant_id, x.branch_id
      from jsonb_to_recordset(coalesce(p_pairs, '[]'::jsonb)) as x(variant_id uuid, branch_id uuid)
     order by x.variant_id, x.branch_id
  loop
    insert into app.stock_levels (variant_id, branch_id, shop_id)
    values (r.variant_id, r.branch_id, p_shop)
    on conflict (variant_id, branch_id) do nothing;
    perform 1 from app.stock_levels l
     where l.variant_id = r.variant_id and l.branch_id = r.branch_id
       for no key update;
  end loop;
end
$$;

-- The variant_costs rows, locked in variant_id order after the levels.
-- Returns { variant_id: avg_cost }.
create function private.lock_costs(p_variants uuid[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_out jsonb := '{}'::jsonb;
begin
  for r in
    select c.variant_id, c.avg_cost
      from app.variant_costs c
     where c.variant_id = any (p_variants)
     order by c.variant_id
       for no key update
  loop
    v_out := v_out || jsonb_build_object(r.variant_id::text, r.avg_cost);
  end loop;
  return v_out;
end
$$;

-- ---------------------------------------------------------------------------
-- The stock ledger (invariant 2). private.post_moves is the only writer of
-- stock_levels: each level changes by the sum of the document's movements,
-- and never below zero (insufficient_stock) nor reserved above on_hand.
-- p_moves: [{ branch_id, variant_id, unit_id?, bucket, qty, doc_line_id?,
-- reason?, unit_cost? }].
-- ---------------------------------------------------------------------------
create function private.post_moves(p_shop uuid, p_doc_type text, p_doc_id uuid, p_moves jsonb) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  v_level app.stock_levels;
  v_moves jsonb;
begin
  if p_moves is null or jsonb_array_length(p_moves) = 0 then
    return 0;
  end if;
  perform private.lock_levels(p_shop, p_moves);
  for r in
    select x.variant_id, x.branch_id,
           coalesce(sum(x.qty) filter (where x.bucket = 'on_hand'), 0) as d_on_hand,
           coalesce(sum(x.qty) filter (where x.bucket = 'reserved'), 0) as d_reserved,
           coalesce(sum(x.qty) filter (where x.bucket = 'in_transit'), 0) as d_in_transit,
           coalesce(sum(x.qty) filter (where x.bucket = 'faulty'), 0) as d_faulty
      from jsonb_to_recordset(p_moves) as x(variant_id uuid, branch_id uuid, bucket text, qty int)
     group by x.variant_id, x.branch_id
     order by x.variant_id, x.branch_id
  loop
    select * into v_level from app.stock_levels l where l.variant_id = r.variant_id and l.branch_id = r.branch_id;
    if v_level.on_hand + r.d_on_hand < v_level.reserved + r.d_reserved
       or v_level.on_hand + r.d_on_hand < 0 then
      perform private.raise('insufficient_stock', jsonb_build_object(
        'available', greatest(v_level.on_hand - v_level.reserved, 0), 'variant_id', r.variant_id));
    end if;
    if v_level.faulty + r.d_faulty < 0 then
      perform private.raise('insufficient_stock', jsonb_build_object(
        'available', v_level.faulty, 'variant_id', r.variant_id, 'bucket', 'faulty'));
    end if;
    if v_level.in_transit + r.d_in_transit < 0 or v_level.reserved + r.d_reserved < 0 then
      perform private.raise('insufficient_stock', jsonb_build_object(
        'available', 0, 'variant_id', r.variant_id));
    end if;
    update app.stock_levels l
       set on_hand = l.on_hand + r.d_on_hand,
           reserved = l.reserved + r.d_reserved,
           in_transit = l.in_transit + r.d_in_transit,
           faulty = l.faulty + r.d_faulty,
           updated_at = private.clock_now()
     where l.variant_id = r.variant_id and l.branch_id = r.branch_id;
  end loop;

  select jsonb_agg(m.value || jsonb_build_object('id', gen_random_uuid()) order by m.ord)
    into v_moves
    from jsonb_array_elements(p_moves) with ordinality as m(value, ord);
  insert into app.stock_movements (
    id, shop_id, branch_id, variant_id, unit_id, bucket, qty, doc_type, doc_id, doc_line_id, reason, member_id)
  select x.id, p_shop, x.branch_id, x.variant_id, x.unit_id, x.bucket, x.qty, p_doc_type, p_doc_id, x.doc_line_id,
         x.reason, private.ctx_member()
    from jsonb_array_elements(v_moves) with ordinality as m(value, ord)
    cross join lateral jsonb_to_record(m.value) as x(
           id uuid, branch_id uuid, variant_id uuid, unit_id uuid, bucket text, qty int, doc_line_id uuid, reason text)
   order by m.ord;
  insert into app.stock_movement_costs (movement_id, shop_id, branch_id, unit_cost)
  select x.id, p_shop, x.branch_id, x.unit_cost
    from jsonb_to_recordset(v_moves) as x(id uuid, branch_id uuid, unit_cost bigint)
   where x.unit_cost is not null;
  return jsonb_array_length(p_moves);
end
$$;

-- The buckets a device in this status counts in (1.11): in_stock and
-- reserved are on hand, in_transfer in transit, faulty quarantined.
create function private.unit_buckets(p_status text) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'on_hand', case when p_status in ('in_stock', 'reserved') then 1 else 0 end,
    'reserved', case when p_status = 'reserved' then 1 else 0 end,
    'in_transit', case when p_status = 'in_transfer' then 1 else 0 end,
    'faulty', case when p_status = 'faulty' then 1 else 0 end)
$$;

-- The movements of a device going from its status and branch to another.
create function private.unit_moves(
  u app.device_units, p_to_status text, p_to_branch uuid, p_reason text, p_unit_cost bigint, p_line uuid default null
) returns jsonb
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_agg(m.move order by m.ord), '[]'::jsonb)
    from (
      select k.ord, x.branch_id, jsonb_build_object(
               'branch_id', x.branch_id, 'variant_id', u.variant_id, 'unit_id', u.id, 'bucket', k.bucket,
               'qty', x.qty, 'reason', p_reason, 'unit_cost', p_unit_cost, 'doc_line_id', p_line) as move
        from (values (1, 'on_hand'), (2, 'reserved'), (3, 'in_transit'), (4, 'faulty')) as k(ord, bucket)
        cross join lateral (
          select u.branch_id, -((private.unit_buckets(u.status) ->> k.bucket)::int) as qty
           where u.branch_id <> p_to_branch
          union all
          select p_to_branch, (private.unit_buckets(p_to_status) ->> k.bucket)::int
           where u.branch_id <> p_to_branch
          union all
          select p_to_branch, (private.unit_buckets(p_to_status) ->> k.bucket)::int
                              - (private.unit_buckets(u.status) ->> k.bucket)::int
           where u.branch_id = p_to_branch
        ) x
       where x.qty <> 0
    ) m
$$;

-- A device the shop owns (D9's pool counts the new ones among them).
create function private.unit_owned(p_status text) returns boolean
language sql immutable set search_path = ''
as $$ select p_status in ('in_stock', 'reserved', 'in_transfer', 'faulty', 'in_repair') $$;

-- ---------------------------------------------------------------------------
-- The weighted average (D9, 1.11), locked after the levels:
--   new_avg = round_half_up((avg * qty_basis + received_cost) / (qty_basis + received_qty))
-- A receipt updates each variant once, with all its pooled quantity at its
-- costs; anything else moves qty_basis and leaves the average.
-- ---------------------------------------------------------------------------
create function private.pool_receive(p_variant uuid, p_qty bigint, p_total_cost numeric) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c app.variant_costs;
begin
  if p_qty <= 0 then
    return;
  end if;
  select * into c from app.variant_costs v where v.variant_id = p_variant for no key update;
  update app.variant_costs v
     set avg_cost = private.round_half_up(c.avg_cost::numeric * c.qty_basis + p_total_cost, c.qty_basis + p_qty),
         qty_basis = c.qty_basis + p_qty,
         updated_at = private.clock_now()
   where v.variant_id = p_variant;
end
$$;

create function private.pool_adjust(p_variant uuid, p_delta bigint) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_delta = 0 then
    return;
  end if;
  update app.variant_costs v
     set qty_basis = v.qty_basis + p_delta,
         updated_at = private.clock_now()
   where v.variant_id = p_variant;
end
$$;

-- ---------------------------------------------------------------------------
-- Gapless numbers of M1's documents, per shop (1.10). Taken last (1.11).
-- ---------------------------------------------------------------------------
create function private.next_inventory_no(p_shop uuid, p_kind text) returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if p_kind not in ('goods_receipt', 'stock_adjustment') then
    raise exception using errcode = '22023', message = 'no inventory counter ' || p_kind;
  end if;
  insert into app.doc_counters (shop_id, kind, prefix)
  values (p_shop, p_kind, case p_kind when 'goods_receipt' then 'GR' else 'ADJ' end)
  on conflict (shop_id, kind) do nothing;
  return private.next_doc_counter(p_shop, p_kind);
end
$$;

-- ---------------------------------------------------------------------------
-- IMEIs and serial numbers that no other device of the shop has (invariant
-- 1): imei_duplicate or serial_duplicate. p_units: [{ imei1?, imei2?,
-- serial_no? }]; p_except: the device being corrected.
-- ---------------------------------------------------------------------------
create function private.check_new_codes(p_shop uuid, p_units jsonb, p_except uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_dup text;
begin
  select x.code into v_dup
    from jsonb_to_recordset(p_units) as u(imei1 text, imei2 text)
    cross join lateral (values (u.imei1), (u.imei2)) as x(code)
    join app.unit_imeis i on i.shop_id = p_shop and i.imei = x.code
   where i.unit_id is distinct from p_except
   limit 1;
  if v_dup is not null then
    perform private.raise('imei_duplicate', jsonb_build_object('imei', v_dup));
  end if;
  select u.serial_no into v_dup
    from jsonb_to_recordset(p_units) as u(serial_no text)
    join app.device_units d on d.shop_id = p_shop and upper(d.serial_no) = upper(u.serial_no)
   where d.id is distinct from p_except
   limit 1;
  if v_dup is not null then
    perform private.raise('serial_duplicate', jsonb_build_object('serial_no', v_dup));
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Receiving (receive_goods and import_batch's opening stock): writes a goods
-- receipt from lines its caller has validated.
--   p_lines: [{ line_id, line_no, variant_id, qty, unit_cost, pooled, units:
--     [{ id, imei1, imei2, serial_no, condition, grade, price,
--        supplier_warranty_until }] }]
-- pooled: the line's quantity items join the variant's average (quantity
-- lines); for units, their condition decides. Locks: the IMEI lock, the
-- levels, the averages, then the receipt number (1.11).
-- ---------------------------------------------------------------------------
create function private.post_receipt(
  p_shop uuid, p_branch uuid, p_kind text, p_lines jsonb, p_supplier_ref text, p_note text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_receipt uuid := gen_random_uuid();
  v_units jsonb;
  v_moves jsonb;
  v_no text;
  r record;
begin
  -- Devices: a flat list, each with its line's variant and cost.
  select coalesce(jsonb_agg(un.value || jsonb_build_object(
             'variant_id', l.value ->> 'variant_id', 'line_id', l.value ->> 'line_id',
             'unit_cost', (l.value ->> 'unit_cost')::bigint)
           order by l.ord, un.ord), '[]'::jsonb)
    into v_units
    from jsonb_array_elements(p_lines) with ordinality as l(value, ord)
    cross join lateral jsonb_array_elements(coalesce(l.value -> 'units', '[]'::jsonb)) with ordinality as un(value, ord);

  if jsonb_array_length(v_units) > 0 then
    perform private.lock_imeis(p_shop);
    perform private.check_new_codes(p_shop, v_units);
  end if;

  -- Levels, then averages, in order.
  perform private.lock_levels(p_shop, (
    select jsonb_agg(jsonb_build_object('variant_id', l.value ->> 'variant_id', 'branch_id', p_branch))
      from jsonb_array_elements(p_lines) l));
  perform private.lock_costs(array(select distinct (l.value ->> 'variant_id')::uuid from jsonb_array_elements(p_lines) l));

  -- The registry and the unique indexes back the check above: a device
  -- another command registered without the IMEI lock still cannot pass.
  begin
    insert into app.device_units (
      id, shop_id, variant_id, imei1, imei2, serial_no, condition, grade, status, branch_id, price,
      supplier_warranty_until, acquisition)
    select u.id, p_shop, u.variant_id, u.imei1, u.imei2, u.serial_no, u.condition, u.grade, 'in_stock', p_branch,
           u.price, u.supplier_warranty_until,
           case when p_kind = 'opening_balance' then 'opening_balance' else 'purchase' end
      from jsonb_array_elements(v_units) with ordinality as e(value, ord)
      cross join lateral jsonb_to_record(e.value) as u(
             id uuid, variant_id uuid, imei1 text, imei2 text, serial_no text, condition text, grade text, price bigint,
             supplier_warranty_until date)
     order by e.ord;
  exception when unique_violation then
    perform private.check_new_codes(p_shop, v_units);
    raise;
  end;
  insert into app.unit_costs (unit_id, shop_id, acquisition_cost, specific_cost)
  select u.id, p_shop, u.unit_cost, case when u.condition = 'new' then null else u.unit_cost end
    from jsonb_to_recordset(v_units) as u(id uuid, condition text, unit_cost bigint);
  insert into app.unit_events (shop_id, unit_id, type, from_status, to_status, branch_id, doc_type, doc_id, member_id)
  select p_shop, (e.value ->> 'id')::uuid, 'received', null, 'in_stock', p_branch, 'goods_receipt', v_receipt,
         private.ctx_member()
    from jsonb_array_elements(v_units) with ordinality as e(value, ord)
   order by e.ord;

  -- One movement per device, one per quantity line, at what was paid.
  select coalesce(jsonb_agg(m.move order by m.o1, m.o2), '[]'::jsonb)
    into v_moves
    from (
      select l.ord as o1, 0::bigint as o2, jsonb_build_object(
               'branch_id', p_branch, 'variant_id', l.value ->> 'variant_id', 'bucket', 'on_hand',
               'qty', (l.value ->> 'qty')::int, 'doc_line_id', l.value ->> 'line_id',
               'unit_cost', (l.value ->> 'unit_cost')::bigint) as move
        from jsonb_array_elements(p_lines) with ordinality as l(value, ord)
       where jsonb_array_length(coalesce(l.value -> 'units', '[]'::jsonb)) = 0
      union all
      select l.ord, un.ord, jsonb_build_object(
               'branch_id', p_branch, 'variant_id', l.value ->> 'variant_id', 'unit_id', un.value ->> 'id',
               'bucket', 'on_hand', 'qty', 1, 'doc_line_id', l.value ->> 'line_id',
               'unit_cost', (l.value ->> 'unit_cost')::bigint)
        from jsonb_array_elements(p_lines) with ordinality as l(value, ord)
        cross join lateral jsonb_array_elements(coalesce(l.value -> 'units', '[]'::jsonb)) with ordinality as un(value, ord)
    ) m;
  perform private.post_moves(p_shop, 'goods_receipt', v_receipt, v_moves);

  -- The averages: new devices and quantity items, once per variant.
  for r in
    select x.variant_id, sum(x.qty)::bigint as qty, sum(x.qty::numeric * x.unit_cost) as total
      from (
        select (l.value ->> 'variant_id')::uuid as variant_id, (l.value ->> 'qty')::bigint as qty,
               (l.value ->> 'unit_cost')::bigint as unit_cost
          from jsonb_array_elements(p_lines) l
         where (l.value ->> 'pooled')::boolean
        union all
        select (u.value ->> 'variant_id')::uuid, 1, (u.value ->> 'unit_cost')::bigint
          from jsonb_array_elements(v_units) u
         where u.value ->> 'condition' = 'new'
      ) x
     group by x.variant_id
     order by x.variant_id
  loop
    perform private.pool_receive(r.variant_id, r.qty, r.total);
  end loop;

  v_no := private.next_inventory_no(p_shop, 'goods_receipt');
  insert into app.goods_receipts (id, shop_id, branch_id, receipt_no, kind, supplier_ref, note, member_id)
  values (v_receipt, p_shop, p_branch, v_no, p_kind, p_supplier_ref, p_note, private.ctx_member());
  insert into app.goods_receipt_lines (id, receipt_id, shop_id, branch_id, line_no, variant_id, qty)
  select (l.value ->> 'line_id')::uuid, v_receipt, p_shop, p_branch, (l.value ->> 'line_no')::int,
         (l.value ->> 'variant_id')::uuid, (l.value ->> 'qty')::int
    from jsonb_array_elements(p_lines) l;

  return jsonb_build_object(
    'receipt_id', v_receipt, 'receipt_no', v_no,
    'unit_ids', coalesce((select jsonb_agg(u.value -> 'id' order by u.ord)
                            from jsonb_array_elements(v_units) with ordinality as u(value, ord)), '[]'::jsonb));
end
$$;

-- ---------------------------------------------------------------------------
-- Attachments of M1's entities (create_attachment in M0 asks this).
-- ---------------------------------------------------------------------------
create or replace function private.attachment_entity_exists(p_shop uuid, p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'shop' then p_id = p_shop
    when 'product' then exists (select 1 from app.products x where x.id = p_id and x.shop_id = p_shop)
    when 'unit' then exists (select 1 from app.device_units x where x.id = p_id and x.shop_id = p_shop)
    when 'stock_adjustment' then exists (select 1 from app.stock_adjustments x where x.id = p_id and x.shop_id = p_shop)
    else false
  end
$$;

-- The branch of M1's branch documents: an adjustment's.
create or replace function private.attachment_entity_branch(p_shop uuid, p_type text, p_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select case p_type
    when 'stock_adjustment' then (select x.branch_id from app.stock_adjustments x where x.id = p_id and x.shop_id = p_shop)
  end
$$;

-- ---------------------------------------------------------------------------
-- Invariants of M1 (contracts 1.15): 1, 2 and 3, and the shape of the
-- catalog, the devices and the averages.
-- ---------------------------------------------------------------------------
create function private.invariants_m1()
returns table (invariant text, detail jsonb)
language sql stable security definer set search_path = ''
as $$
  -- 2. Every level is the sum of its movements, bucket by bucket.
  select 'I2 stock level differs from its movements', jsonb_build_object(
           'variant_id', x.variant_id, 'branch_id', x.branch_id, 'bucket', x.bucket, 'level', x.level, 'moved', x.moved)
    from (
      select l.variant_id, l.branch_id, b.bucket, b.level, coalesce((
               select sum(m.qty) from app.stock_movements m
                where m.variant_id = l.variant_id and m.branch_id = l.branch_id and m.bucket = b.bucket), 0) as moved
        from app.stock_levels l
        cross join lateral (values ('on_hand', l.on_hand), ('reserved', l.reserved), ('in_transit', l.in_transit),
                                   ('faulty', l.faulty)) as b(bucket, level)
    ) x
   where x.level <> x.moved
  union all
  select 'I2 movement without a level', jsonb_build_object('variant_id', m.variant_id, 'branch_id', m.branch_id)
    from (select distinct s.variant_id, s.branch_id from app.stock_movements s) m
   where not exists (select 1 from app.stock_levels l where l.variant_id = m.variant_id and l.branch_id = m.branch_id)

  -- 2. No stock below zero, nor reserved above on hand (also check constraints).
  union all
  select 'I2 negative stock', jsonb_build_object('variant_id', l.variant_id, 'branch_id', l.branch_id)
    from app.stock_levels l
   where l.on_hand < 0 or l.reserved < 0 or l.in_transit < 0 or l.faulty < 0 or l.reserved > l.on_hand

  -- 2. Every movement belongs to a document of its shop and branch, and a
  -- device's movements are of its own variant.
  union all
  select 'I2 movement without its document', jsonb_build_object('movement_id', m.id, 'doc_type', m.doc_type)
    from app.stock_movements m
   where not case m.doc_type
     when 'goods_receipt' then exists (
       select 1 from app.goods_receipts r where r.id = m.doc_id and r.shop_id = m.shop_id and r.branch_id = m.branch_id)
     when 'stock_adjustment' then exists (
       select 1 from app.stock_adjustments a where a.id = m.doc_id and a.shop_id = m.shop_id and a.branch_id = m.branch_id)
     else true
   end
  union all
  select 'I2 device movement of another variant', jsonb_build_object('movement_id', m.id)
    from app.stock_movements m
    join app.device_units u on u.id = m.unit_id
   where u.variant_id <> m.variant_id or abs(m.qty) <> 1

  -- 2. Serialized stock: on hand = the devices in_stock or reserved in the
  -- branch; reserved and faulty likewise (in transit arrives with M6).
  union all
  select 'I2 serialized level differs from its devices', jsonb_build_object(
           'variant_id', x.variant_id, 'branch_id', x.branch_id, 'level', x.level, 'devices', x.devices)
    from (
      select k.variant_id, k.branch_id,
             jsonb_build_array(coalesce(l.on_hand, 0), coalesce(l.reserved, 0), coalesce(l.faulty, 0)) as level,
             jsonb_build_array(
               (select count(*) from app.device_units u where u.variant_id = k.variant_id and u.branch_id = k.branch_id
                   and u.status in ('in_stock', 'reserved')),
               (select count(*) from app.device_units u where u.variant_id = k.variant_id and u.branch_id = k.branch_id
                   and u.status = 'reserved'),
               (select count(*) from app.device_units u where u.variant_id = k.variant_id and u.branch_id = k.branch_id
                   and u.status = 'faulty')) as devices
        from (select l2.variant_id, l2.branch_id from app.stock_levels l2
              union
              select u2.variant_id, u2.branch_id from app.device_units u2) k
        join app.variants v on v.id = k.variant_id
        join app.products p on p.id = v.product_id and p.tracking = 'serialized'
        left join app.stock_levels l on l.variant_id = k.variant_id and l.branch_id = k.branch_id
    ) x
   where x.level <> x.devices

  -- Stock only for stocked products; devices only for serialized variants.
  union all
  select 'stock of an unstocked product', jsonb_build_object('variant_id', m.variant_id)
    from (select distinct s.variant_id from app.stock_movements s) m
    join app.variants v on v.id = m.variant_id
    join app.products p on p.id = v.product_id
   where p.tracking = 'none'
  union all
  select 'device of a variant that is not serialized', jsonb_build_object('unit_id', u.id)
    from app.device_units u
    join app.variants v on v.id = u.variant_id
    join app.products p on p.id = v.product_id
   where p.tracking <> 'serialized' or v.identity = 'none'

  -- A variant's identity follows its product's tracking.
  union all
  select 'variant identity and product tracking disagree', jsonb_build_object('variant_id', v.id)
    from app.variants v
    join app.products p on p.id = v.product_id
   where (p.tracking = 'serialized') <> (v.identity in ('imei', 'imei_dual', 'serial'))

  -- 1. Every IMEI of the shop is once in the registry, at its device and slot.
  union all
  select 'I1 IMEI registry out of step', jsonb_build_object('unit_id', x.unit_id, 'imei', x.imei)
    from (
      (select u.shop_id, u.imei1 as imei, u.id as unit_id, 1::smallint as slot from app.device_units u where u.imei1 is not null
       union all
       select u.shop_id, u.imei2, u.id, 2::smallint from app.device_units u where u.imei2 is not null)
      except
      select i.shop_id, i.imei, i.unit_id, i.slot from app.unit_imeis i
      union all
      (select i.shop_id, i.imei, i.unit_id, i.slot from app.unit_imeis i
       except
       (select u.shop_id, u.imei1, u.id, 1::smallint from app.device_units u where u.imei1 is not null
        union all
        select u.shop_id, u.imei2, u.id, 2::smallint from app.device_units u where u.imei2 is not null))
    ) x

  -- 1. A device has the identifiers its variant asks for, and each of its
  -- states is the end of its history.
  union all
  select 'I1 device without its identifiers', jsonb_build_object('unit_id', u.id)
    from app.device_units u
    join app.variants v on v.id = u.variant_id
   where (v.identity in ('imei', 'imei_dual') and u.imei1 is null)
      or (v.identity = 'imei_dual' and u.imei2 is null)
      or (v.identity = 'serial' and u.serial_no is null)
  union all
  select 'device state is not its last event', jsonb_build_object('unit_id', u.id, 'status', u.status)
    from app.device_units u
    left join lateral (
      select e.to_status, e.branch_id from app.unit_events e where e.unit_id = u.id order by e.seq desc limit 1
    ) e on true
   where e.to_status is distinct from u.status or e.branch_id is distinct from u.branch_id
  union all
  select 'device without its cost', jsonb_build_object('unit_id', u.id)
    from app.device_units u
    left join app.unit_costs c on c.unit_id = u.id
   where c.unit_id is null or ((u.condition = 'new') <> (c.specific_cost is null))

  -- D9. Every variant has its average; qty_basis is the pooled stock the
  -- shop owns: quantity items on hand, in transit or faulty, and new devices.
  union all
  select 'variant without its average', jsonb_build_object('variant_id', v.id)
    from app.variants v
   where not exists (select 1 from app.variant_costs c where c.variant_id = v.id)
  union all
  select 'average pool out of step', jsonb_build_object('variant_id', c.variant_id, 'qty_basis', c.qty_basis, 'owned', x.owned)
    from app.variant_costs c
    join app.variants v on v.id = c.variant_id
    join app.products p on p.id = v.product_id
    cross join lateral (
      select case p.tracking
        when 'quantity' then (select coalesce(sum(l.on_hand + l.in_transit + l.faulty), 0)
                                from app.stock_levels l where l.variant_id = v.id)
        when 'serialized' then (select count(*) from app.device_units u
                                 where u.variant_id = v.id and u.condition = 'new' and private.unit_owned(u.status))
        else 0
      end as owned
    ) x
   where c.qty_basis <> x.owned

  -- 3. An applied stocktake has, line by line, movements equal to its
  -- variance; a stocktake's document is its own.
  union all
  select 'I3 applied stocktake differs from its movements', jsonb_build_object(
           'stocktake_id', s.id, 'variant_id', l.variant_id, 'variance', l.variance, 'moved', x.moved)
    from app.stocktakes s
    join app.stocktake_lines l on l.stocktake_id = s.id
    left join app.stock_adjustments a on a.stocktake_id = s.id
    cross join lateral (
      select coalesce(sum(m.qty), 0) as moved
        from app.stock_movements m
       where m.doc_type = 'stock_adjustment' and m.doc_id = a.id and m.variant_id = l.variant_id and m.bucket = 'on_hand'
    ) x
   where s.status = 'applied' and (a.id is null or l.variance is null or x.moved <> l.variance)
  union all
  select 'I3 stocktake adjustment of another branch', jsonb_build_object('stocktake_id', s.id)
    from app.stock_adjustments a
    join app.stocktakes s on s.id = a.stocktake_id
   where s.branch_id <> a.branch_id or s.status <> 'applied'

  -- Documents have lines, and their numbers come from the shop's counter.
  union all
  select 'goods receipt without lines', jsonb_build_object('receipt_id', r.id)
    from app.goods_receipts r
   where not exists (select 1 from app.goods_receipt_lines l where l.receipt_id = r.id)
  union all
  select 'goods receipt line differs from its movements', jsonb_build_object('line_id', l.id)
    from app.goods_receipt_lines l
   where l.qty <> coalesce((select sum(m.qty) from app.stock_movements m
                             where m.doc_id = l.receipt_id and m.doc_line_id = l.id and m.bucket = 'on_hand'), 0)

  -- 13. An adjustment's files carry its branch (2.3).
  union all
  select 'I13 attachment off its adjustment''s branch', jsonb_build_object('attachment_id', f.id)
    from app.attachments f
    join app.stock_adjustments a on a.id = f.entity_id
   where f.entity_type = 'stock_adjustment' and f.branch_id is distinct from a.branch_id
$$;

-- ---------------------------------------------------------------------------
-- Grants: what the queries call as `authenticated`.
-- ---------------------------------------------------------------------------
grant execute on function
  private.get_date(jsonb, text, boolean, text),
  private.get_uuids(jsonb, text, boolean, int, text),
  private.read_page(jsonb, text[]),
  private.paged(jsonb, int),
  private.variant_label(text, text, text, text),
  private.unit_json(app.device_units, bigint, bigint),
  private.document_no(text, uuid),
  private.imei_valid(text)
to authenticated;
