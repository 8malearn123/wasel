import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RpcError } from '@/backend/rpc-error';
import { fixtureAddons, type FrameFixture } from '@/app/dev/frame-fixtures';
import { AppProviders } from '@/app/providers';
import { routes, toRouterBasename } from '@/app/router';
import { setLanguage } from '@/i18n';
import { bare } from '@/test/render';
import { startOn, type Answer } from '@/test/session';
import type { MonthlyBill } from './model';

// jsdom has no Worker for the demo's database: the frame runs on the fixtures, the bill on the answers here.
vi.mock('@/app/session-adapter', () => import('@/test/session'));

function renderAt(url: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url], basename: toRouterBasename('/v2/') });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

/** The plan and «الصيانة», as `api.get_monthly_bill` totals them: the screens add nothing up. */
const BILL: MonthlyBill = {
  cycle: 'monthly',
  lines: [
    { key: 'base', quantity: 1, amount: 14_900 },
    { key: 'repairs', quantity: 1, amount: 4_900 },
  ],
  subtotal: 19_800,
  vat: 2_970,
  total: 22_770,
  next_charge_at: '2026-12-31T21:00:00Z',
  message_credits: 50,
  prices_locked_until: null,
};

const billIs = (bill: MonthlyBill): Partial<Record<string, Answer>> => ({ get_monthly_bill: () => bill });

/** The list of add-ons, once it has loaded. */
async function listLoaded(): Promise<HTMLElement> {
  const list = await screen.findByRole('region', { name: 'إضافات PIXA' });
  await within(list).findByRole('link', { name: 'الصيانة' });
  return list;
}

/** The text of an add-on's row, its bidi isolates left out. */
function rowText(key: string): string {
  const row = document.querySelector(`li[data-addon="${key}"]`);
  if (row === null) throw new Error(`no row for ${key}`);
  return [...(row.textContent ?? '')].filter((char) => !'⁦⁧⁨⁩'.includes(char)).join('');
}

afterEach(async () => {
  await act(() => setLanguage('ar'));
  startOn();
  localStorage.clear();
});

describe('«الإضافات»', () => {
  it('lists the six add-ons, each with how it stands and its price before VAT and with it, beside the bill', async () => {
    // «الصيانة» on, «المتجر الإلكتروني» ended, the rest never added.
    startOn({ ended: ['online_store'] }, billIs(BILL));
    renderAt('/v2/addons');
    await screen.findByRole('heading', { level: 1, name: 'الإضافات' });
    const list = await listLoaded();
    const rows = within(list).getAllByRole('heading', { level: 3 });
    expect(rows.map((row) => row.textContent)).toEqual([
      'فرع إضافي',
      'الصيانة',
      'المتجر الإلكتروني',
      'الولاء والتسويق',
      'المحاسبة',
      'رصيد الرسائل',
    ]);

    expect(rowText('repairs')).toMatch(/مفعّلة\s*تتجدد في 1 يناير 2027/);
    expect(rowText('repairs')).toContain('49ريالشهريًا، قبل الضريبة');
    expect(rowText('repairs')).toContain('56.35ريالشاملة الضريبة');
    expect(rowText('online_store')).toContain('متوقفة');
    expect(rowText('online_store')).toContain('بياناتها باقية للقراءة');
    expect(rowText('accounting')).toContain('غير مفعّلة');
    expect(rowText('extra_branch')).toContain('99رياللكل فرع شهريًا، قبل الضريبة');
    expect(rowText('message_credits')).toContain('بالاستهلاك');
    expect(document.querySelector('li[data-addon="message_credits"] [data-slot="monthly-price"]')).toBeNull();

    // Each row is one link, by the add-on's name.
    expect(screen.getByRole('link', { name: 'المحاسبة' }).getAttribute('href')).toBe('/v2/addons/accounting');

    const bill = screen.getByRole('region', { name: 'فاتورتك الشهرية' });
    expect(within(bill).getByText('الإجمالي')).toBeDefined();
    expect(bill.querySelector('[data-slot="bill-total"]')?.textContent).toContain('227.70');
    expect(within(bill).getByText(bare('الدفعة القادمة في 1 يناير 2027.'))).toBeDefined();
    expect(within(bill).getByRole('link', { name: bare('تفاصيل «فاتورتك الشهرية»') }).getAttribute('href')).toBe('/v2/addons/bill');
  });

  it('counts an add-on’s trial in calendar days, and says when it ends', async () => {
    const DAY = 86_400_000;
    const inTrial = (fixture: FrameFixture) =>
      fixtureAddons(fixture).map((addon) =>
        addon.key === 'repairs'
          ? { ...addon, effective_status: 'trialing', trial_ends_at: new Date(Date.now() + 11 * DAY).toISOString() }
          : addon,
      );
    startOn({}, { ...billIs(BILL), list_addons: () => ({ addons: inTrial({ as: 'owner', branches: 1, shop: 'full', addons: ['repairs'], ended: [] }) }) });
    renderAt('/v2/addons');
    await listLoaded();
    expect(rowText('repairs')).toContain('في التجربة');
    expect(rowText('repairs')).toContain('تنتهي تجربتها بعد 11 يومًا');
  });

  // The app's queries try three times more, a second apart and longer, before they fail.
  it('says the bill could not load, and loads it again on «أعد المحاولة»', { timeout: 15_000 }, async () => {
    let fails = true;
    startOn({}, {
      get_monthly_bill: () => {
        if (fails) throw new RpcError('internal_error', 'PORT', {}, false);
        return BILL;
      },
    });
    renderAt('/v2/addons');
    const failed = await screen.findByRole('alert', undefined, { timeout: 12_000 });
    expect(within(failed).getByText('تعذّر تحميل الفاتورة')).toBeDefined();
    fails = false;
    fireEvent.click(within(failed).getByRole('button', { name: 'أعد المحاولة' }));
    expect(await screen.findByText(bare('الدفعة القادمة في 1 يناير 2027.'))).toBeDefined();
  });

  it('shows the bill: its lines with their quantities, the totals, the cycle, the next payment and the locked prices', async () => {
    startOn(
      { branches: 3 },
      billIs({
        cycle: 'annual',
        lines: [
          { key: 'base', quantity: 1, amount: 149_000 },
          { key: 'extra_branch', quantity: 2, amount: 198_000 },
        ],
        subtotal: 347_000,
        vat: 52_050,
        total: 399_050,
        next_charge_at: '2027-11-30T21:00:00Z',
        message_credits: 1_250,
        prices_locked_until: '2027-11-30T21:00:00Z',
      }),
    );
    renderAt('/v2/addons/bill');
    await screen.findByRole('heading', { level: 1, name: 'فاتورتك الشهرية' });
    const lines = await screen.findByRole('region', { name: 'البنود' });
    expect(within(lines).getByText('باقة PIXA')).toBeDefined();
    expect(within(lines).getByText(bare('فرع إضافي × 2'))).toBeDefined();
    expect(lines.textContent).toContain('3,470ريال');
    expect(lines.textContent).toContain('520.50ريال');
    expect(lines.querySelector('[data-slot="bill-total"]')?.textContent).toContain('3,990.50');
    expect(within(lines).getByText('كل سنة، شاملًا الضريبة')).toBeDefined();

    const about = screen.getByRole('region', { name: 'عن الاشتراك' });
    const facts = [...about.querySelectorAll('dt')].map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(facts.map(([term]) => term)).toEqual(['الدورة', 'الدفعة القادمة', 'الأسعار ثابتة', 'رصيد الرسائل']);
    expect(facts[0]?.[1]).toBe('سنوية، بسعر عشرة أشهر');
    expect(facts[1]?.[1]).toMatch(/1 ديسمبر 2027/);
    expect(facts[2]?.[1]).toMatch(/حتى .*1 ديسمبر 2027/);
    expect(facts[3]?.[1]).toBe('1,250');
  });
});

describe('the team', () => {
  it('sees «غير مفعّلة في محلك» on a feature the shop never had, and no price', async () => {
    // One branch: no «فرع إضافي», so no transfers.
    const adapter = startOn({ as: 'cashier', branches: 1 });
    renderAt('/v2/inventory/transfers');
    expect(await screen.findByRole('heading', { name: 'هذه الميزة غير مفعّلة في محلك' })).toBeDefined();
    expect(screen.getByText('اطلب من المالك تفعيلها.')).toBeDefined();
    expect(screen.queryByText(/قبل الضريبة|شاملة الضريبة/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'الإضافات' })).toBeNull();
    expect(adapter.calls.map((call) => call.name)).not.toContain('get_monthly_bill');
  });

  it('cannot open «الإضافات» by its address', async () => {
    const adapter = startOn({ as: 'manager' });
    renderAt('/v2/addons');
    expect(await screen.findByRole('heading', { level: 1, name: bare('لا تستطيع فتح «الإضافات»') })).toBeDefined();
    expect(adapter.calls.map((call) => call.name)).not.toContain('get_monthly_bill');
  });
});
