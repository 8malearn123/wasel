import { act, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_FIXTURE, fixtureSession, fixtureShop, type FrameFixture } from '@/app/dev/frame-fixtures';
import { AppProviders } from '@/app/providers';
import { routes, toRouterBasename } from '@/app/router';
import type { SessionOutput } from '@/domain/session';
import { bare } from '@/test/render';
import { startOn } from '@/test/session';

// jsdom has no Worker for the demo's database: the session runs on the fixtures.
vi.mock('@/app/session-adapter', () => import('@/test/session'));

const DAY = 86_400_000;

async function openToday() {
  const router = createMemoryRouter(routes, { initialEntries: ['/v2/today'], basename: toRouterBasename('/v2/') });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  await screen.findByRole('heading', { level: 1, name: 'اليوم' });
}

/** The fixture's session, with its trial ending at `endsAt`. */
function onTrial(fixture: FrameFixture, endsAt: Date): () => SessionOutput {
  return () => {
    const session = fixtureSession(fixture);
    return { ...session, active: session.active && { ...session.active, trial_ends_at: endsAt.toISOString() } };
  };
}

/** A shop the database still finds these fields missing in, with no product yet. */
const unfinished = {
  get_shop: () => {
    const shop = fixtureShop(DEFAULT_FIXTURE);
    return { ...shop, profile: { ...shop.profile, complete: false, missing: ['vat_number', 'address'] } };
  },
  list_products: () => ({ items: [], next_cursor: null }),
};

afterEach(() => {
  startOn();
});

describe('«اليوم»', () => {
  it('keeps the day’s sales places empty, and says so, until get_today fills them', async () => {
    startOn();
    await openToday();
    const sales = await screen.findByRole('region', { name: 'مبيعات اليوم' });
    for (const label of ['المبيعات', 'الفواتير', 'متوسط الفاتورة', 'المرتجعات']) expect(within(sales).getByText(label)).toBeDefined();
    expect(within(sales).getAllByText('لم تصل بعد')).toHaveLength(4);
  });

  it('counts low stock in the member’s branch, linked to the products', async () => {
    const adapter = startOn();
    await openToday();
    const stock = await screen.findByRole('region', { name: 'المخزون المنخفض' });
    expect(await within(stock).findByText('صنفان')).toBeDefined();
    expect(within(stock).getByText(bare('في فرع العليا'))).toBeDefined();
    expect(within(stock).getByRole('link', { name: 'افتح الأصناف' }).getAttribute('href')).toBe('/v2/inventory/products');
    const asked = adapter.calls.find((call) => call.name === 'get_stock_levels');
    expect(asked?.params).toMatchObject({ low_stock_only: true, page: { limit: 200 }, branch_id: 'branch-olaya' });
    expect(asked?.params).not.toHaveProperty('all_branches');
  });

  it('shows no checklist once the shop is set up, and no trial without one', async () => {
    const adapter = startOn();
    await openToday();
    await screen.findByText('صنفان');
    // Every answer the checklist reads is in.
    await waitFor(() => expect(adapter.calls.map((call) => call.name)).toEqual(expect.arrayContaining(['get_shop', 'list_products', 'list_goods_receipts'])));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.queryByRole('region', { name: 'جهّز محلك' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'تجربتك المجانية' })).toBeNull();
  });

  it('lists what is left to set the shop up, from its own data', async () => {
    startOn({}, unfinished);
    await openToday();
    const setup = await screen.findByRole('region', { name: 'جهّز محلك' });
    expect(within(setup).getByText(bare('1 من 3'))).toBeDefined();
    const [profile, products, receiving] = within(setup).getAllByRole('listitem');
    if (profile === undefined || products === undefined || receiving === undefined) throw new Error('three steps');
    expect([profile, products, receiving].map((step) => step.dataset.done === 'true')).toEqual([false, false, true]);
    expect(within(profile).getByText(bare('ينقص: الرقم الضريبي والعنوان الوطني.'))).toBeDefined();
    expect(within(profile).getByRole('link', { name: 'أكملها' }).getAttribute('href')).toBe('/v2/settings/shop');
    expect(within(products).getByRole('link', { name: 'افتح الأصناف' }).getAttribute('href')).toBe('/v2/inventory/products');
    // Done: no way on, and said to be.
    expect(within(receiving).queryByRole('link')).toBeNull();
    expect(within(receiving).getByText(/تم/)).toBeDefined();
  });

  it('gives the owner the trial’s days on the database’s clock, and the add-ons', async () => {
    startOn({}, { get_session: onTrial(DEFAULT_FIXTURE, new Date(Date.now() + 4.5 * DAY)) });
    await openToday();
    const trial = await screen.findByRole('region', { name: 'تجربتك المجانية' });
    expect(within(trial).getByText(bare('باقي 5 أيام'))).toBeDefined();
    expect(within(trial).getByRole('link', { name: 'الإضافات وأسعارها' }).getAttribute('href')).toBe('/v2/addons');
  });

  it('gives the trial to the owner alone, and the setup to who can set the shop up', async () => {
    const manager = { ...DEFAULT_FIXTURE, as: 'manager' } as const;
    startOn(manager, { ...unfinished, get_session: onTrial(manager, new Date(Date.now() + 4.5 * DAY)) });
    await openToday();
    expect(await screen.findByRole('region', { name: 'جهّز محلك' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'تجربتك المجانية' })).toBeNull();
  });

  it('shows a cashier the day and the stock, without the setup', async () => {
    const adapter = startOn({ as: 'cashier' }, unfinished);
    await openToday();
    await screen.findByRole('region', { name: 'المخزون المنخفض' });
    expect(screen.getByRole('region', { name: 'مبيعات اليوم' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'جهّز محلك' })).toBeNull();
    // Not asked for at all: shop.settings is not theirs.
    expect(adapter.calls.map((call) => call.name)).not.toContain('get_shop');
  });

  it('leaves the setup out in read-only mode, the frame saying why', async () => {
    startOn({ shop: 'read_only' }, unfinished);
    await openToday();
    await screen.findByRole('region', { name: 'المخزون المنخفض' });
    expect(document.querySelector('[data-slot="read-only-notice"]')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'جهّز محلك' })).toBeNull();
  });
});
