// M3's fixtures: customers, returns and trade-ins, through the endpoints.
import type { Envelope } from '../../src/backend/adapters/pglite/rpc.ts';
import type { Json } from '../../src/backend/rpc-error.ts';
import { command, uuid, type Shop } from './fixtures.ts';
import type { Caller, TestDb } from './harness.ts';
import { imei, type UnitSummary } from './inventory-fixtures.ts';
import type { DocumentSummary } from './sales-fixtures.ts';

type Params = { [key: string]: Json };

let phones = Math.floor(Math.random() * 50_000_000);

/** A new mobile number in this file, as people type it: 05XXXXXXXX. */
export function mobile(): string {
  phones = (phones + 1) % 100_000_000;
  return '05' + String(phones).padStart(8, '0');
}

/** The same number as the database stores it (1.13). */
export const stored = (local: string): string => '+966' + local.slice(1);

let ids = Math.floor(Math.random() * 500_000_000);

/** A national ID number in its form: 1 and nine digits. */
export function nationalId(): string {
  ids = (ids + 1) % 1_000_000_000;
  return '1' + String(ids).padStart(9, '0');
}

/** A customer of the shop. */
export async function customer(
  db: TestDb,
  shop: Shop,
  options: { name?: string; phone?: string; as?: Caller; consents?: Json[] } = {},
): Promise<{ customerId: string; phone: string }> {
  const phone = options.phone ?? mobile();
  const res = await command<{ customer_id: string }>(db, options.as ?? shop.owner, 'create_customer', shop.shopId, {
    name: options.name ?? 'عميل الاختبار',
    phone,
    ...(options.consents ? { consents: options.consents } : {}),
  });
  return { customerId: res.data.customer_id, phone };
}

/** A document's line ids, in order. */
export async function lineIds(db: TestDb, documentId: string): Promise<string[]> {
  const rows = await db.sql<{ id: string }>('select id from app.tax_document_lines where document_id = $1 order by line_no', [
    documentId,
  ]);
  return rows.map((r) => r.id);
}

export interface ReturnResult {
  credit_note: DocumentSummary;
  refunded: number;
  loyalty_reversed: number;
  units: UnitSummary[];
}

/** create_return in the shop's first branch (or `branch`), a customer's return unless given. */
export function createReturn(
  db: TestDb,
  shop: Shop,
  params: Params,
  options: { as?: Caller; branch?: string; key?: string } = {},
): Promise<Envelope<ReturnResult>> {
  return db.rpc<ReturnResult>(
    'create_return',
    {
      idempotency_key: options.key ?? uuid(),
      shop_id: shop.shopId,
      branch_id: options.branch ?? shop.branchId,
      reason: 'customer_return',
      ...params,
    },
    options.as ?? shop.owner,
  );
}

/** The checks of a device that may be bought. */
export const CLEAR_CHECKS = { find_my_off: true, frp_off: true, mdm_free: true, carrier_unlocked: true, blocklist: 'clear' };
export const DECLARED = { ownership: true, data_erased: true };

export interface TradeIn {
  tradeInId: string;
  tradeInNo: string;
  customerId: string;
  imei: string;
  existingUnitId: string | null;
}

/**
 * A trade-in started and assessed in the shop's first branch (or `branch`):
 * the seller (a new customer unless given), the device by IMEI, the offer.
 */
export async function assessedTradeIn(
  db: TestDb,
  shop: Shop,
  variantId: string,
  options: {
    customerId?: string;
    imei?: string;
    offer?: number;
    grade?: string;
    needsRefurbishment?: boolean;
    branch?: string;
    as?: Caller;
    /** Its photos (pendingFile), taken before it starts. */
    photos?: string[];
  } = {},
): Promise<TradeIn> {
  const as = options.as ?? shop.owner;
  const branch = options.branch ?? shop.branchId;
  const customerId = options.customerId ?? (await customer(db, shop)).customerId;
  const code = options.imei ?? imei();
  const started = await command<{ trade_in_id: string; trade_in_no: string; existing_unit_id: string | null }>(
    db,
    as,
    'start_trade_in',
    shop.shopId,
    {
      branch_id: branch,
      seller_customer_id: customerId,
      seller_id: { type: 'national_id', number: nationalId() },
      device: { imei1: code, variant_id: variantId },
      ...(options.photos ? { photo_attachment_ids: options.photos } : {}),
    },
  );
  await command(db, as, 'assess_trade_in', shop.shopId, {
    branch_id: branch,
    trade_in_id: started.data.trade_in_id,
    version: 1,
    variant_id: variantId,
    grade: options.grade ?? 'A',
    battery_health_pct: 90,
    checks: CLEAR_CHECKS,
    needs_refurbishment: options.needsRefurbishment ?? false,
    declarations: DECLARED,
    offer: options.offer ?? 100000,
  });
  return {
    tradeInId: started.data.trade_in_id,
    tradeInNo: started.data.trade_in_no,
    customerId,
    imei: code,
    existingUnitId: started.data.existing_unit_id,
  };
}

/** A photo uploaded before its document (a trade-in's, a return's). */
export async function pendingFile(
  db: TestDb,
  shop: Shop,
  entityType: 'trade_in' | 'credit_note',
  options: { as?: Caller; kind?: string } = {},
): Promise<string> {
  const res = await command<{ attachment_id: string }>(db, options.as ?? shop.owner, 'create_attachment', shop.shopId, {
    kind: options.kind ?? 'photo',
    entity_type: entityType,
    storage_path: `${shop.shopId}/${entityType}/${uuid()}.jpg`,
    sha256: 'a'.repeat(64),
    mime: 'image/jpeg',
    bytes: 4096,
  });
  return res.data.attachment_id;
}
