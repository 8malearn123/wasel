/**
 * What selling's endpoints take and return (docs/contracts.md, M2), as the
 * screens read them. Money is integer halalas; every amount comes from the
 * database (contracts 1.7), never from arithmetic here.
 */

/**
 * The tenders the till takes, in the order «الدفع» offers them: the screen's
 * one list of them (the database's is private.read_tender). A new one is
 * added here, with its icon and its words.
 */
export type Tender = 'cash' | 'card' | 'bank_transfer';
export const TENDERS: readonly Tender[] = ['cash', 'card', 'bank_transfer'];

export type CardNetwork = 'mada' | 'visa' | 'mastercard' | 'amex' | 'other';
export const CARD_NETWORKS: readonly CardNetwork[] = ['mada', 'visa', 'mastercard', 'amex', 'other'];

export interface LineDiscount {
  kind: 'amount' | 'percent';
  /** Halalas, or basis points for a percent. */
  value: number;
  reason?: string;
}

export interface CartLineInput {
  variant_id?: string;
  unit_id?: string;
  qty: number;
  discount?: LineDiscount;
  price_override?: number;
}

/** `api.get_pos_context`. */
export interface PosContext {
  registers: { id: string; name: string; open_shift_id: string | null }[];
  open_shift: { id: string; shift_no: string; status: string; opened_at: string; opened_by: string | null } | null;
  tenders: string[];
  my_limits: {
    discount_bp: number | null;
    price_override: 'allow' | 'approval' | null;
    cash_move: number | null;
    trade_in_accept: number | null;
  };
  vat_registered: boolean;
  prices_include_vat: boolean;
  receipt: ReceiptSettings;
}

export interface ReceiptSettings {
  paper: '80mm' | 'a4' | null;
  language: 'ar' | 'ar_en' | null;
  footer: string | null;
  show_logo: boolean | null;
  shop: {
    trade_name: string | null;
    legal_name: string | null;
    vat_number: string | null;
    cr_number: string | null;
    phone: string | null;
    address: unknown;
    logo_url: string | null;
  };
  branch: { id: string; name: string; code: string; address: unknown } | null;
}

/** One item of `api.list_sellables`, or of `api.search_sellables` (which has fewer fields). */
export interface Sellable {
  kind: 'variant' | 'unit';
  variant_id: string;
  unit_id: string | null;
  product_kind?: 'device' | 'accessory' | 'part' | 'service';
  tracking?: 'serialized' | 'quantity' | 'none';
  label: string;
  brand?: string | null;
  model?: string | null;
  sku?: string | null;
  barcode?: string | null;
  price: number;
  available_here: number | null;
  condition: string | null;
  grade: string | null;
  imei1?: string | null;
  imei2?: string | null;
  serial_no?: string | null;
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

/**
 * A line as the database priced it: gross is unit_price × qty, discount the
 * line's and its share of the document's, amount gross less discount, and
 * total what the line costs with its VAT (net + vat).
 */
export interface PricedLine {
  line_no: number;
  variant_id: string;
  unit_id: string | null;
  /** The variant's name, and a device's IMEI or serial number: what the receipt prints. */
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
  vat_rate_bp: number;
  tax_category: 'S' | 'Z' | 'E' | 'O';
  discount_reason?: string | null;
}

export interface PlannedPayment {
  tender: Tender;
  /** What was left to pay when its turn came: the quick amounts start from it. */
  due: number;
  amount: number;
  tendered: number | null;
  change: number | null;
}

export interface PaymentPlan {
  payments: PlannedPayment[];
  paid: number;
  remaining: number;
  over: number;
  change: number;
}

export interface ApprovalNeed {
  perm: string;
  limit: number | null;
  requested: number | null;
}

/** `api.price_cart`. */
export interface PricedCart {
  lines: PricedLine[];
  totals: Totals;
  line_errors: { line_no: number; key: string; details: Record<string, unknown> }[];
  approvals_needed: ApprovalNeed[];
  payment: PaymentPlan;
}

export interface PaymentInput {
  tender: Tender;
  amount: number;
  tendered?: number;
  card_network?: CardNetwork;
  reference?: string;
}

export interface Approval {
  approver_member_id: string;
  pin: string;
}

export interface DocumentSummary {
  id: string;
  type_code: number;
  subtype: 'simplified' | 'standard';
  document_no: string;
  issued_at: string;
  totals: Totals;
  zatca_status: string;
  printable: boolean;
}

/** `api.complete_sale`. */
export interface CompletedSale {
  sale_id: string;
  document: DocumentSummary;
  change: number;
  receipt_queued: boolean;
}

/** `api.get_document`, as the receipt reads it. */
export interface SaleDocument {
  document: DocumentSummary;
  lines: PricedLine[];
  payments: {
    tender: string;
    direction: 'in' | 'out';
    amount: number;
    reference: string | null;
    card_network?: string | null;
    tendered?: number | null;
    change?: number | null;
  }[];
  seller: {
    name?: string | null;
    trade_name?: string | null;
    vat_number?: string | null;
    cr_number?: string | null;
    phone?: string | null;
    address?: unknown;
    branch?: { id: string; code: string; name: string } | null;
  };
  zatca: { status: string; qr_tlv: string | null; attempts: number };
  sale?: { id: string; channel: string; register_name: string | null; shift_no: string | null; cashier: string | null } | null;
}

/** `api.list_approvers`. */
export interface Approver {
  member_id: string;
  name: string;
  role_key: string | null;
  role_name: string;
  is_owner: boolean;
  locked_until: string | null;
}

/** `api.list_parked_carts`. */
export interface ParkedCart {
  id: string;
  label: string | null;
  note: string | null;
  customer_name: string | null;
  lines: number;
  items: CartLineInput[];
  parked_at: string;
  by: string | null;
  branch_id: string;
}

/** `api.open_shift`. */
export interface OpenedShift {
  shift_id: string;
  shift_no: string;
}
