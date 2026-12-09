// M2's fixtures: drawers, shifts and sales, through the endpoints.
import type { Envelope } from '../../src/backend/adapters/pglite/rpc.ts';
import type { Json } from '../../src/backend/rpc-error.ts';
import { command, newShop, query, uuid, type Shop } from './fixtures.ts';
import type { Caller, TestDb } from './harness.ts';

type Params = { [key: string]: Json };

/** A national address (1.13). */
export const ADDRESS = {
  building_no: '7284',
  street: 'شارع العليا العام',
  district: 'العليا',
  city: 'الرياض',
  postal_code: '12214',
  additional_no: '3125',
  short_address: 'RAAB7284',
};

/** A shop registered for VAT, its profile complete, its units signing with the demo's simulated signer. */
export async function vatShop(db: TestDb): Promise<Shop> {
  const shop = await newShop(db, {
    legal_name: 'مؤسسة الاختبار للاتصالات',
    vat_registered: true,
    vat_number: '310123456700003',
    cr_number: '1010123456',
    address: ADDRESS,
    branch: { name: 'الفرع الرئيسي', address: ADDRESS },
  });
  await db.sql(`update app.issuing_units set egs_status = 'simulated' where shop_id = $1`, [shop.shopId]);
  return shop;
}

let drawers = 0;

/** A drawer of the branch (the shop's first, or `branch`). */
export async function register(db: TestDb, shop: Shop, options: { branch?: string; name?: string } = {}): Promise<string> {
  drawers += 1;
  const res = await command<{ register_id: string }>(db, shop.owner, 'save_register', shop.shopId, {
    branch_id: options.branch ?? shop.branchId,
    name: options.name ?? `درج ${drawers}`,
  });
  return res.data.register_id;
}

export interface Opened {
  shift_id: string;
  shift_no: string;
  expected_opening: number;
  opening_variance: number;
}

/** A drawer with a shift opened on it. */
export interface Till {
  registerId: string;
  shiftId: string;
  branch: string;
}

export async function openShift(
  db: TestDb,
  shop: Shop,
  registerId: string,
  options: { as?: Caller; float?: number; branch?: string } = {},
): Promise<Opened> {
  const res = await command<Opened>(db, options.as ?? shop.owner, 'open_shift', shop.shopId, {
    branch_id: options.branch ?? shop.branchId,
    register_id: registerId,
    opening_counted: options.float ?? 0,
  });
  return res.data;
}

/** A new drawer and a shift on it, opened by `as` (the owner). */
export async function till(db: TestDb, shop: Shop, options: { as?: Caller; float?: number; branch?: string } = {}): Promise<Till> {
  const branch = options.branch ?? shop.branchId;
  const registerId = await register(db, shop, { branch });
  const opened = await openShift(db, shop, registerId, { ...options, branch });
  return { registerId, shiftId: opened.shift_id, branch };
}

export interface Totals {
  gross: number;
  discount_total: number;
  net_total: number;
  vat_lines_total: number;
  vat_total: number;
  vat_adjustment: number;
  total_with_vat: number;
  payable_rounding: number;
  prepaid_amount: number;
  amount_due: number;
}

export interface DocumentSummary {
  id: string;
  type_code: number;
  subtype: string;
  document_no: string;
  icv: number;
  uuid: string;
  issued_at: string;
  totals: Totals;
  zatca_status: string;
  printable: boolean;
}

export interface PricedLine {
  line_no: number;
  variant_id: string;
  unit_id: string | null;
  description: string;
  qty: number;
  unit_price: number;
  gross: number;
  line_discount: number;
  doc_discount: number;
  discount: number;
  amount: number;
  net: number;
  vat: number;
  total: number;
  tax_category: string;
  vat_rate_bp: number;
}

export interface SaleResult {
  sale_id: string;
  document: DocumentSummary;
  lines: PricedLine[];
  change: number;
  receipt_queued: boolean;
  /** M3: with trade_in_ids, what was left of their credit, paid to the seller. */
  trade_in_surplus_paid?: number;
}

/** What the till would charge for the cart, as `as` prices it. */
export async function amountDue(db: TestDb, shop: Shop, as: Caller, branch: string, params: Params): Promise<number> {
  const priced = await query<{ totals: Totals }>(db, as, 'price_cart', shop.shopId, { branch_id: branch, ...params });
  return priced.data.totals.amount_due;
}

/**
 * complete_sale at the till. Without `payments`, the cart is priced first
 * (price_cart, with the document discount) and paid in cash.
 */
export async function sell(
  db: TestDb,
  shop: Shop,
  t: Till,
  lines: Json[],
  options: { as?: Caller; payments?: Json[]; extra?: Params; key?: string } = {},
): Promise<Envelope<SaleResult>> {
  const as = options.as ?? shop.owner;
  let payments = options.payments;
  if (!payments) {
    const priceable: Params = options.extra?.doc_discount ? { doc_discount: options.extra.doc_discount } : {};
    const due = await amountDue(db, shop, as, t.branch, { lines, ...priceable });
    payments = due > 0 ? [{ tender: 'cash', amount: due }] : [];
  }
  return db.rpc<SaleResult>(
    'complete_sale',
    {
      idempotency_key: options.key ?? uuid(),
      shop_id: shop.shopId,
      branch_id: t.branch,
      register_id: t.registerId,
      lines,
      payments,
      invoice: { subtype: 'simplified' },
      ...(options.extra ?? {}),
    },
    as,
  );
}

/** The drawer's cash by its ledger (private.shift_cash). */
export async function shiftCash(db: TestDb, shiftId: string): Promise<number> {
  const [row] = await db.sql<{ cash: number }>('select private.shift_cash($1)::int as cash', [shiftId]);
  return row?.cash ?? -1;
}

/** A device's status. */
export async function unitStatus(db: TestDb, unitId: string): Promise<string | undefined> {
  const [row] = await db.sql<{ status: string }>('select status from app.device_units where id = $1', [unitId]);
  return row?.status;
}
