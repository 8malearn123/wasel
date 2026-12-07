import type { UnitStatus } from '@/domain/statuses';

/*
 * The M1 endpoints' shapes, field for field (docs/contracts.md, M1, and
 * 1.13 for Product, Variant and UnitSummary). Money is in halalas; `cost`
 * and `avg_cost` are null without `cost.view`.
 */

export const PRODUCT_KINDS = ['device', 'accessory', 'part', 'service'] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const TRACKINGS = ['serialized', 'quantity', 'none'] as const;
export type Tracking = (typeof TRACKINGS)[number];

export const IDENTITIES = ['imei', 'imei_dual', 'serial', 'none'] as const;
export type Identity = (typeof IDENTITIES)[number];

export const TAX_CATEGORIES = ['S', 'Z', 'E', 'O'] as const;
export type TaxCategory = (typeof TAX_CATEGORIES)[number];

export const CONDITIONS = ['new', 'open_box', 'used', 'refurbished'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const ACQUISITIONS = ['purchase', 'opening_balance', 'trade_in'] as const;
export type Acquisition = (typeof ACQUISITIONS)[number];

export const ADJUSTMENT_REASONS = [
  'damaged',
  'lost',
  'stolen',
  'found',
  'correction',
  'internal_use',
  'mark_faulty',
  'cleared',
  'stocktake',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

/** Whether a code is one of `codes`: for codes from the database, which a newer server may extend. */
export function isOneOf<Code extends string>(codes: readonly Code[], value: unknown): value is Code {
  return typeof value === 'string' && (codes as readonly string[]).includes(value);
}

/** A record's id in an address: the database's UUIDs. Anything else is not found, without asking. */
export function isRecordId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** A page of a list (contracts 1.6). */
export interface Paged<T> {
  items: T[];
  next_cursor: string | null;
}

/** list_products: one option, as the list shows it. */
export interface ListedOption {
  id: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  on_hand: number;
  available: number;
  avg_cost: number | null;
  archived: boolean;
}

/** list_products: one product. */
export interface ListedProduct {
  id: string;
  kind: ProductKind;
  name: string;
  brand: string | null;
  model: string | null;
  category_id: string | null;
  tracking: Tracking;
  archived: boolean;
  variants: ListedOption[];
}

/** Product (contracts 1.13). */
export interface Product {
  id: string;
  kind: ProductKind;
  name: string;
  brand: string | null;
  model: string | null;
  category_id: string | null;
  tracking: Tracking;
  warranty_months: number | null;
  tac_codes: string[];
  archived: boolean;
  version: number;
}

/** Variant (contracts 1.13): an option of a product. */
export interface Variant {
  id: string;
  product_id: string;
  label: string;
  color: string | null;
  storage: string | null;
  region: string | null;
  sku: string | null;
  barcode: string | null;
  identity: Identity;
  price: number;
  tax_category: TaxCategory;
  reorder_point: number | null;
  avg_cost: number | null;
  archived: boolean;
  version: number;
}

/** get_product: an option's stock in one branch. */
export interface StockRow {
  variant_id: string;
  branch_id: string;
  on_hand: number;
  reserved: number;
  in_transit: number;
  faulty: number;
}

export interface PriceHistoryEntry {
  variant_id: string;
  price: number;
  at: string;
  by: string | null;
}

/** get_product. */
export interface ProductDetail {
  product: Product;
  variants: Variant[];
  stock: StockRow[];
  price_history: PriceHistoryEntry[];
}

/** list_categories. */
export interface Category {
  id: string;
  name: string;
  parent_id: string | null;
}

/** UnitSummary (contracts 1.13). */
export interface UnitSummary {
  id: string;
  imei1: string | null;
  imei2: string | null;
  serial_no: string | null;
  variant_id: string;
  condition: Condition;
  grade: string | null;
  status: UnitStatus;
  branch_id: string;
  price: number;
  cost: number | null;
}

/** list_units: a device with its name. */
export interface ListedUnit extends UnitSummary {
  label: string;
  product_id: string;
  created_at: string;
}

/** get_unit: one event of the device's life. */
export interface LifelineEntry {
  at: string;
  type: string;
  from_status: string | null;
  to_status: string;
  branch_id: string;
  document: { type: string; id: string; no: string | null } | null;
  actor: string | null;
  cost_delta: number | null;
  details: Record<string, unknown> | null;
}

/** get_unit. */
export interface UnitDetail {
  unit: ListedUnit & {
    battery_health_pct: number | null;
    acquisition: string;
    supplier_id: string | null;
    notes: string | null;
    version: number;
  };
  lifeline: LifelineEntry[];
  warranty: { supplier_until: string | null; customer_until: string | null };
  links: { sale_document_id?: string; repair_ticket_ids?: string[]; transfer_id?: string };
}

/** check_imei. */
export interface ImeiCheck {
  valid: boolean;
  tac: string | null;
  suggested_variants: { variant_id: string; label: string }[];
  existing_unit: { id: string; status: UnitStatus; branch_id: string } | null;
}

/** get_shop's branches: every branch of the shop, whatever the member's (D32). */
export interface ShopBranch {
  id: string;
  name: string;
  code: string;
  ordinal: number;
  active: boolean;
}
