// M1's fixtures: IMEIs, products, receipts and stock, through the endpoints.
import type { Envelope } from '../../src/backend/adapters/pglite/rpc.ts';
import type { Json } from '../../src/backend/rpc-error.ts';
import { command, uuid, type Shop } from './fixtures.ts';
import type { Caller, TestDb } from './harness.ts';

/** The Luhn check digit of a 14-digit IMEI body. */
export function luhnDigit(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    let d = Number(body[body.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return String((10 - (sum % 10)) % 10);
}

let serial = Math.floor(Math.random() * 500_000);

/** A valid IMEI, new in this file: the TAC, a serial, the check digit. */
export function imei(tac = '35693803'): string {
  serial = (serial + 1) % 1_000_000;
  const body = tac + String(serial).padStart(6, '0');
  return body + luhnDigit(body);
}

/** The same IMEI with a wrong check digit. */
export function badLuhn(valid: string): string {
  return valid.slice(0, 14) + String((Number(valid[14]) + 1) % 10);
}

export interface Product {
  productId: string;
  variantIds: string[];
}

type Variant = { [key: string]: Json };

/** A phone: serialized, one variant per storage, scanned by IMEI. */
export async function phone(
  db: TestDb,
  shop: Shop,
  options: {
    name?: string;
    brand?: string;
    variants?: Variant[];
    tac?: string[];
    category?: string;
    as?: Caller;
  } = {},
): Promise<Product> {
  const res = await command<{ product_id: string; variant_ids: string[] }>(db, options.as ?? shop.owner, 'create_product', shop.shopId, {
    kind: 'device',
    name: options.name ?? 'iPhone 15',
    brand: options.brand ?? 'Apple',
    tracking: 'serialized',
    warranty_months: 12,
    ...(options.tac ? { tac_codes: options.tac } : {}),
    ...(options.category ? { category_id: options.category } : {}),
    variants: options.variants ?? [{ storage: '128GB', color: 'أسود', identity: 'imei', price: 349900 }],
  });
  return { productId: res.data.product_id, variantIds: res.data.variant_ids };
}

/** An item counted by quantity: a charger, a case, a screen. */
export async function item(
  db: TestDb,
  shop: Shop,
  options: { name?: string; kind?: 'accessory' | 'part'; price?: number; sku?: string; barcode?: string; as?: Caller; category?: string } = {},
): Promise<Product> {
  const res = await command<{ product_id: string; variant_ids: string[] }>(db, options.as ?? shop.owner, 'create_product', shop.shopId, {
    kind: options.kind ?? 'accessory',
    name: options.name ?? 'شاحن 20 واط',
    tracking: 'quantity',
    ...(options.category ? { category_id: options.category } : {}),
    variants: [
      {
        identity: 'none',
        price: options.price ?? 7900,
        ...(options.sku ? { sku: options.sku } : {}),
        ...(options.barcode ? { barcode: options.barcode } : {}),
      },
    ],
  });
  return { productId: res.data.product_id, variantIds: res.data.variant_ids };
}

export interface UnitSummary {
  id: string;
  imei1: string | null;
  imei2: string | null;
  serial_no: string | null;
  variant_id: string;
  condition: string;
  grade: string | null;
  status: string;
  branch_id: string;
  price: number;
  cost: number | null;
}

export interface Receipt {
  receipt_id: string;
  receipt_no: string;
  units: UnitSummary[];
}

/** receive_goods in the shop's first branch (or `branch`). */
export function receive(
  db: TestDb,
  shop: Shop,
  lines: Variant[],
  options: { as?: Caller; branch?: string; extra?: Variant } = {},
): Promise<Envelope<Receipt>> {
  return command<Receipt>(db, options.as ?? shop.owner, 'receive_goods', shop.shopId, {
    branch_id: options.branch ?? shop.branchId,
    lines,
    ...(options.extra ?? {}),
  });
}

/** n new devices of the variant, scanned, at `cost` each. */
export async function receiveDevices(
  db: TestDb,
  shop: Shop,
  variantId: string,
  n: number,
  options: { cost?: number; condition?: string; branch?: string; as?: Caller; price?: number } = {},
): Promise<{ receipt: Receipt; imeis: string[]; unitIds: string[] }> {
  const imeis = Array.from({ length: n }, () => imei());
  const res = await receive(
    db,
    shop,
    [
      {
        variant_id: variantId,
        unit_cost: options.cost ?? 300000,
        units: imeis.map((i) => ({
          imei1: i,
          condition: options.condition ?? 'new',
          ...(options.price !== undefined ? { price: options.price } : {}),
        })),
      },
    ],
    { as: options.as, branch: options.branch },
  );
  return { receipt: res.data, imeis, unitIds: res.data.units.map((u) => u.id) };
}

/** A stock level as the owner reads it (zeros when there is no row). */
export async function level(
  db: TestDb,
  variantId: string,
  branchId: string,
): Promise<{ on_hand: number; reserved: number; in_transit: number; faulty: number }> {
  const [row] = await db.sql<{ on_hand: number; reserved: number; in_transit: number; faulty: number }>(
    `select coalesce(sum(on_hand), 0)::int as on_hand, coalesce(sum(reserved), 0)::int as reserved,
            coalesce(sum(in_transit), 0)::int as in_transit, coalesce(sum(faulty), 0)::int as faulty
       from app.stock_levels where variant_id = $1 and branch_id = $2`,
    [variantId, branchId],
  );
  return row ?? { on_hand: 0, reserved: 0, in_transit: 0, faulty: 0 };
}

/** The variant's weighted average and its pooled quantity. */
export async function average(db: TestDb, variantId: string): Promise<{ avg_cost: number; qty_basis: number }> {
  const [row] = await db.sql<{ avg_cost: number; qty_basis: number }>(
    'select avg_cost::int as avg_cost, qty_basis::int as qty_basis from app.variant_costs where variant_id = $1',
    [variantId],
  );
  if (!row) throw new Error(`no average for ${variantId}`);
  return row;
}

/** An evidence file for an adjustment, not yet attached to one. */
export async function evidence(db: TestDb, shop: Shop, as?: Caller): Promise<string> {
  const res = await command<{ attachment_id: string }>(db, as ?? shop.owner, 'create_attachment', shop.shopId, {
    kind: 'evidence',
    entity_type: 'stock_adjustment',
    storage_path: `${shop.shopId}/evidence/${uuid()}.jpg`,
    sha256: 'e'.repeat(64),
    mime: 'image/jpeg',
    bytes: 4096,
  });
  return res.data.attachment_id;
}

/** A category of the shop. */
export async function category(db: TestDb, shop: Shop, name: string, parentId?: string): Promise<string> {
  const res = await command<{ category_id: string }>(db, shop.owner, 'save_category', shop.shopId, {
    name,
    ...(parentId ? { parent_id: parentId } : {}),
  });
  return res.data.category_id;
}
