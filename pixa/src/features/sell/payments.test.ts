import { describe, expect, it } from 'vitest';
import type { PaymentPlan } from './api';
import { entriesFor, missingReference, newEntry, planInput, planOrder, salePayments, type TenderEntry } from './payments';

const cash = (entered: number | null): TenderEntry => ({ ...newEntry('cash', 'cash-1'), entered });
const card = (entered: number | null = null): TenderEntry => ({ ...newEntry('card', 'card-1'), entered });
const transfer = (reference = ''): TenderEntry => ({ ...newEntry('bank_transfer', 'transfer-1'), reference });

describe('the tenders of «الدفع»', () => {
  it('opens with the way picked in the cart: cash, mada, or split starting with cash', () => {
    expect(entriesFor('cash').map((entry) => entry.tender)).toEqual(['cash']);
    expect(entriesFor('mada')).toMatchObject([{ tender: 'card', cardNetwork: 'mada', entered: null }]);
    expect(entriesFor('split').map((entry) => entry.tender)).toEqual(['cash']);
  });

  it('plans a card’s or a transfer’s amount first, then cash, then what takes the rest, whatever the order entered', () => {
    const mada = { ...newEntry('card', 'mada'), entered: 300000 };
    const handed = { ...newEntry('cash', 'cash'), entered: 70000 };
    const rest = { ...newEntry('bank_transfer', 'rest'), entered: null };
    expect(planOrder([handed, mada]).map((entry) => entry.id)).toEqual(['mada', 'cash']);
    expect(planOrder([rest, handed, mada]).map((entry) => entry.id)).toEqual(['mada', 'cash', 'rest']);
    // Two that take the rest: the first entered takes it.
    const later = { ...newEntry('card', 'later'), entered: null };
    expect(planOrder([rest, later]).map((entry) => entry.id)).toEqual(['rest', 'later']);
  });

  it('asks price_cart with cash by what was handed over, the others by amount, empty for the rest', () => {
    expect(planInput([cash(50000), card(), transfer()])).toEqual([
      { tender: 'cash', tendered: 50000 },
      { tender: 'card' },
      { tender: 'bank_transfer' },
    ]);
    expect(planInput([card(120000), cash(null)])).toEqual([{ tender: 'card', amount: 120000 }, { tender: 'cash' }]);
  });

  it('pays complete_sale the plan’s amounts, with the card’s network and the transfer’s reference', () => {
    const plan: PaymentPlan = {
      payments: [
        { tender: 'cash', due: 365700, amount: 50000, tendered: 50000, change: 0 },
        { tender: 'card', due: 315700, amount: 315700, tendered: null, change: null },
        { tender: 'bank_transfer', due: 0, amount: 0, tendered: null, change: null },
      ],
      paid: 365700,
      remaining: 0,
      over: 0,
      change: 0,
    };
    const entries = [cash(50000), { ...card(), cardNetwork: 'visa' as const }, transfer()];
    expect(salePayments(entries, plan)).toEqual([
      { tender: 'cash', amount: 50000, tendered: 50000 },
      { tender: 'card', amount: 315700, card_network: 'visa' },
    ]);
    // The transfer took nothing: no reference needed.
    expect(missingReference(entries, plan)).toBeUndefined();
  });

  it('keeps cash’s change in what was handed over', () => {
    const plan: PaymentPlan = {
      payments: [{ tender: 'cash', due: 365700, amount: 365700, tendered: 400000, change: 34300 }],
      paid: 365700,
      remaining: 0,
      over: 0,
      change: 34300,
    };
    expect(salePayments([cash(400000)], plan)).toEqual([{ tender: 'cash', amount: 365700, tendered: 400000 }]);
  });

  it('sends nothing from a plan that is not the entries’ own', () => {
    const plan: PaymentPlan = {
      payments: [{ tender: 'cash', due: 1000, amount: 1000, tendered: 1000, change: 0 }],
      paid: 1000,
      remaining: 0,
      over: 0,
      change: 0,
    };
    expect(salePayments([cash(null), card()], plan)).toBeUndefined();
    expect(salePayments([card()], plan)).toEqual([]);
    expect(salePayments([cash(null)], undefined)).toBeUndefined();
  });

  it('asks for a transfer’s reference when it pays something', () => {
    const plan: PaymentPlan = {
      payments: [{ tender: 'bank_transfer', due: 9000, amount: 9000, tendered: null, change: null }],
      paid: 9000,
      remaining: 0,
      over: 0,
      change: 0,
    };
    expect(missingReference([transfer('  ')], plan)?.id).toBe('transfer-1');
    expect(missingReference([transfer('TRX-1')], plan)).toBeUndefined();
    expect(salePayments([transfer(' TRX-1 ')], plan)).toEqual([{ tender: 'bank_transfer', amount: 9000, reference: 'TRX-1' }]);
  });
});
