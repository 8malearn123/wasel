import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ActorProvider, BackendProvider, ShopScopeProvider, type Json } from '@/backend';
import { createPort, type Adapter } from '@/backend/port';
import { RpcError } from '@/backend/rpc-error';
import { AccessProvider } from '@/design/access/access-provider';
import { DesignProvider } from '@/design/provider';
import type { ActiveSession } from '@/domain/access';
import { I18nProvider } from '@/i18n';
import { bare, testStrings } from '@/test/render';
import type { CompletedSale, PaymentPlan, PlannedPayment } from './api';
import { EMPTY_CART, type Cart } from './cart';
import { PaySheet } from './pay-sheet';
import type { PayMode } from './payments';

const DUE = 366_700;

/** The database's private.plan_payments, as the fake price_cart answers it. */
function plan(due: number, payments: { tender: PlannedPayment['tender']; amount?: number; tendered?: number }[]): PaymentPlan {
  let rest = due;
  let paid = 0;
  let change = 0;
  const planned = payments.map((payment): PlannedPayment => {
    const amount = payment.amount ?? Math.max(Math.min(rest, payment.tendered ?? rest), 0);
    const tendered = payment.tender === 'cash' ? (payment.tendered ?? amount) : null;
    if (tendered !== null) change += tendered - amount;
    const row = { tender: payment.tender, due: Math.max(rest, 0), amount, tendered, change: tendered === null ? null : tendered - amount };
    rest -= amount;
    paid += amount;
    return row;
  });
  return { payments: planned, paid, remaining: Math.max(due - paid, 0), over: Math.max(paid - due, 0), change };
}

const session: ActiveSession = {
  shop_id: 'shop-1',
  member_id: 'member-1',
  role_id: 'role-1',
  perm_version: 1,
  permissions: [{ key: 'pos.sell', mode: 'allow', limit: null }],
  features: [{ key: 'pos', entitled: true, addon_key: null, state: 'base' }],
  shop_mode: 'full',
  trial_ends_at: null,
  grace_ends_at: null,
  branches: [],
};

const SALE: CompletedSale = {
  sale_id: 'sale-1',
  document: {
    id: 'doc-1',
    type_code: 388,
    subtype: 'simplified',
    document_no: 'INV-B01-000042',
    issued_at: '2026-12-07T09:30:00Z',
    totals: {
      gross: DUE,
      discount_total: 0,
      net_total: 318_870,
      vat_lines_total: 47_830,
      vat_total: 47_830,
      vat_adjustment: 0,
      total_with_vat: DUE,
      payable_rounding: 0,
      prepaid_amount: 0,
      amount_due: DUE,
    },
    zatca_status: 'simulated',
    printable: true,
  },
  change: 3_300,
  receipt_queued: false,
};

const CART: Cart = {
  ...EMPTY_CART,
  lines: [
    {
      id: 'line-1',
      variantId: 'variant-1',
      unitId: null,
      qty: 1,
      discount: null,
      priceOverride: null,
      label: 'iPhone 15 · 128GB · أسود',
      imei: null,
      serialNo: null,
      condition: 'new',
      grade: null,
      serialized: true,
    },
  ],
};

interface Call {
  name: string;
  params: Record<string, Json>;
}

/** The sheet over the real port, on an adapter that prices as the database and completes as `complete` says. */
function renderPay(mode: PayMode, complete: (call: Call) => Promise<unknown>) {
  const calls: Call[] = [];
  const adapter: Adapter = {
    async call(name, params) {
      const call = { name, params: params as Record<string, Json> };
      calls.push(call);
      let data: unknown;
      if (name === 'price_cart') {
        const asked = (call.params.payments ?? []) as { tender: PlannedPayment['tender']; amount?: number; tendered?: number }[];
        data = { lines: [], totals: SALE.document.totals, line_errors: [], approvals_needed: [], payment: plan(DUE, asked) };
      } else if (name === 'complete_sale') {
        data = await complete(call);
      } else {
        throw new RpcError('internal_error', 'PORT', { endpoint: name }, false);
      }
      return { data: data as Json, meta: { server_time: '2026-12-07T09:00:00Z' } };
    },
  };
  const port = createPort(adapter, { sleep: () => Promise.resolve() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onCompleted = vi.fn();
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <BackendProvider port={port}>
          <ActorProvider actor={null}>
            <ShopScopeProvider shopId="shop-1" branchId="branch-1">
              <I18nProvider>
                <DesignProvider strings={testStrings}>
                  <AccessProvider session={session}>{children}</AccessProvider>
                </DesignProvider>
              </I18nProvider>
            </ShopScopeProvider>
          </ActorProvider>
        </BackendProvider>
      </QueryClientProvider>
    );
  }
  render(<PaySheet open onOpenChange={() => undefined} mode={mode} cart={CART} registerId="register-1" shiftId="shift-1" onCompleted={onCompleted} />, {
    wrapper: Wrapper,
  });
  return { calls, onCompleted, sheet: () => screen.getByRole('dialog', { name: 'الدفع' }) };
}

const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);

describe('«الدفع»', () => {
  it('splits mada and cash: what remains and the change come from the database, and a double press is one sale', async () => {
    let finish: (sale: CompletedSale) => void = () => undefined;
    const { calls, onCompleted, sheet } = renderPay('split', () => new Promise((resolve) => (finish = resolve)));
    await waitFor(() => expect(slot('pay-due')?.textContent).toContain('3,667'));

    // The card's amount first, then what the customer hands over in cash: in either order, card first.
    fireEvent.click(within(sheet()).getByRole('button', { name: 'بطاقة' }));
    fireEvent.change(await within(sheet()).findByLabelText('مبلغ بطاقة'), { target: { value: '3000' } });
    fireEvent.click(within(sheet()).getByRole('button', { name: bare('عدّل دفعة نقد') }));
    fireEvent.change(await within(sheet()).findByLabelText('المستلم من الزبون'), { target: { value: '700' } });

    await waitFor(() => expect(slot('pay-change')?.textContent).toContain('33'));
    const lastPlan = calls.filter((call) => call.name === 'price_cart').at(-1);
    expect(lastPlan?.params.payments).toEqual([
      { tender: 'card', amount: 300_000 },
      { tender: 'cash', tendered: 70_000 },
    ]);

    const button = within(sheet()).getByRole('button', { name: 'أكمل البيع' });
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(calls.filter((call) => call.name === 'complete_sale')).toHaveLength(1));
    const sent = calls.find((call) => call.name === 'complete_sale')?.params;
    expect(sent).toMatchObject({
      register_id: 'register-1',
      shift_id: 'shift-1',
      expected_amount_due: DUE,
      invoice: { subtype: 'simplified' },
      payments: [
        { tender: 'card', amount: 300_000, card_network: 'mada' },
        { tender: 'cash', amount: 66_700, tendered: 70_000 },
      ],
    });
    expect(typeof sent?.idempotency_key).toBe('string');

    finish(SALE);
    await waitFor(() => expect(onCompleted).toHaveBeenCalledWith(SALE));
    expect(calls.filter((call) => call.name === 'complete_sale')).toHaveLength(1);
  });

  it('keeps «أكمل البيع» held while the tenders fall short, and says what remains', async () => {
    const { sheet } = renderPay('cash', () => Promise.resolve(SALE));
    fireEvent.change(await within(sheet()).findByLabelText('المستلم من الزبون'), { target: { value: '10' } });
    await waitFor(() => expect(slot('pay-remaining')?.textContent).toContain('3,657'));
    expect(within(sheet()).getByRole('button', { name: 'أكمل البيع' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps the sheet when the sale is refused, and says what happened in amounts, not halalas', async () => {
    const { sheet, onCompleted } = renderPay('mada', () =>
      Promise.reject(new RpcError('price_changed', 'P0001', { expected: DUE, actual: 368_000 }, false)),
    );
    const button = within(sheet()).getByRole('button', { name: 'أكمل البيع' });
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(button);
    await waitFor(() => expect(slot('pay-error')?.textContent).toContain('3,667.00'));
    expect(slot('pay-error')?.textContent).toContain('3,680.00');
    expect(onCompleted).not.toHaveBeenCalled();
    expect(sheet()).toBeDefined();
  });
});
