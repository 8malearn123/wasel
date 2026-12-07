import type { CardNetwork, PaymentInput, PaymentPlan, Tender } from './api';

/**
 * The tenders as the cashier enters them in «الدفع»: cash with what the
 * customer handed over, a card or a transfer with its amount or, left
 * empty, whatever remains. `api.price_cart` turns them into amounts
 * (`payment`, private.plan_payments); the screen shows those and sends them
 * to complete_sale. Nothing here adds or subtracts money.
 */
export interface TenderEntry {
  id: string;
  tender: Tender;
  /**
   * Cash: what the customer handed over. A card or a transfer: its amount.
   * Null: the rest, whatever it is when the entry's turn comes.
   */
  entered: number | null;
  /** A card's network: mada unless the cashier says otherwise. */
  cardNetwork: CardNetwork;
  /** A transfer's reference, from the bank's notice. */
  reference: string;
}

export function newEntry(tender: Tender, id: string = crypto.randomUUID()): TenderEntry {
  return { id, tender, entered: null, cardNetwork: 'mada', reference: '' };
}

/**
 * The order the database plans the entries in (private.plan_payments goes
 * in order, each taking what is left at its turn): a card or a transfer
 * with its amount first, then cash, up to what was handed over, then a card
 * or a transfer left empty, which takes the rest. So «3,000 مدى» and «700
 * نقد» pay 3,000 by card and the rest in cash, with its change, whichever
 * the cashier entered first. Stable within each.
 */
export function planOrder(entries: readonly TenderEntry[]): TenderEntry[] {
  const rank = (entry: TenderEntry) => (entry.tender === 'cash' ? 1 : entry.entered !== null && entry.entered > 0 ? 0 : 2);
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => rank(a.entry) - rank(b.entry) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** The entries as `price_cart` takes them (`payments`): cash by what was handed over, the others by amount. */
export function planInput(entries: readonly TenderEntry[]): { tender: Tender; amount?: number; tendered?: number }[] {
  return entries.map((entry) => {
    if (entry.entered === null || entry.entered <= 0) return { tender: entry.tender };
    return entry.tender === 'cash' ? { tender: 'cash', tendered: entry.entered } : { tender: entry.tender, amount: entry.entered };
  });
}

/** What still stops the sale from the entries themselves: a transfer needs its reference. */
export function missingReference(entries: readonly TenderEntry[], plan: PaymentPlan | undefined): TenderEntry | undefined {
  return entries.find(
    (entry, index) => entry.tender === 'bank_transfer' && (plan?.payments[index]?.amount ?? 0) > 0 && entry.reference.trim() === '',
  );
}

/**
 * The payments for complete_sale: each entry with the amount the plan gave
 * it, cash with what was handed over; an entry the plan gave nothing (all
 * was paid before its turn) is left out. Undefined while the plan is not
 * the entries' own (a different count), so a stale answer is never sent.
 */
export function salePayments(entries: readonly TenderEntry[], plan: PaymentPlan | undefined): PaymentInput[] | undefined {
  if (!plan || plan.payments.length !== entries.length) return undefined;
  const payments: PaymentInput[] = [];
  entries.forEach((entry, index) => {
    const planned = plan.payments[index];
    if (!planned || planned.tender !== entry.tender || planned.amount <= 0) return;
    const payment: PaymentInput = { tender: entry.tender, amount: planned.amount };
    if (entry.tender === 'cash' && planned.tendered !== null) payment.tendered = planned.tendered;
    if (entry.tender === 'card') payment.card_network = entry.cardNetwork;
    if (entry.tender === 'bank_transfer') payment.reference = entry.reference.trim();
    payments.push(payment);
  });
  return payments;
}

/** The way to pay picked in the cart, before «ادفع»: one tender for all of it, or split. */
export type PayMode = 'cash' | 'mada' | 'split';

/** The entries «الدفع» opens with, for the way picked in the cart. */
export function entriesFor(mode: PayMode, makeId: () => string = () => crypto.randomUUID()): TenderEntry[] {
  if (mode === 'mada') return [newEntry('card', makeId())];
  return [newEntry('cash', makeId())];
}
