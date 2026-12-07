import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { version } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RpcError } from '@/backend/rpc-error';
import { setLanguage } from '@/i18n';
import { bare } from '@/test/render';
import { startOn } from '@/test/session';
import { DEFAULT_FIXTURE, fixtureSession } from './dev/frame-fixtures';
import { AppProviders } from './providers';
import { routes, toRouterBasename } from './router';

// jsdom has no Worker for the demo's database: the session runs on the fixtures.
vi.mock('./session-adapter', () => import('@/test/session'));

function renderAt(url: string, basename = toRouterBasename('/v2/')) {
  const router = createMemoryRouter(routes, { initialEntries: [url], basename });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

const NOT_FOUND = 'الصفحة غير موجودة';

afterEach(async () => {
  await act(() => setLanguage('ar'));
  startOn();
  localStorage.clear();
  sessionStorage.clear();
});

describe('router', () => {
  it('runs on pixa’s own React 19, not v1’s React 18', () => {
    expect(version.split('.')[0]).toBe('19');
  });

  it.each(['/v2', '/v2/'])('starts the owner at «اليوم» from %s', async (url) => {
    const router = renderAt(url);
    expect(await screen.findByRole('heading', { level: 1, name: 'اليوم' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/v2/today');
  });

  it.each([
    ['cashier', '/sell', 'البيع'],
    ['technician', '/repairs/board', 'لوحة الفني'],
    ['accountant', '/reports/sales', 'المبيعات والربح'],
  ] as const)('starts the %s at %s', async (role, path, title) => {
    startOn({ as: role });
    const router = renderAt('/v2');
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeDefined();
    expect(router.state.location.pathname).toBe(`/v2${path}`);
  });

  it('leads a section’s address to its first tab', async () => {
    const router = renderAt('/v2/inventory');
    expect(await screen.findByRole('heading', { level: 1, name: 'الأصناف' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/v2/inventory/products');
  });

  it('says a screen is not the member’s, with the way back to where they start', async () => {
    startOn({ as: 'cashier' });
    renderAt('/v2/reports/sales');
    expect(await screen.findByRole('heading', { level: 1, name: bare('لا تستطيع فتح «المبيعات والربح»') })).toBeDefined();
    expect(screen.getByRole('link', { name: bare('ارجع إلى «البيع»') }).getAttribute('href')).toBe('/v2/sell');
  });

  it('names an add-on’s page by the add-on', async () => {
    renderAt('/v2/addons/repairs');
    expect(await screen.findByRole('heading', { level: 1, name: 'الصيانة' })).toBeDefined();
  });

  // The demo's shop has every add-on, so the «+» is the fixtures' (e2e cannot reach it).
  it('leads the owner’s «+» on a section the shop never added to its add-on', async () => {
    const router = renderAt('/v2');
    await screen.findByRole('heading', { level: 1, name: 'اليوم' });
    fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
    const more = await screen.findByRole('dialog', { name: 'المزيد' });
    fireEvent.click(within(more).getByRole('link', { name: 'المتجر الإلكتروني، إضافة غير مفعّلة' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'المتجر الإلكتروني' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/v2/addons/online_store');
  });

  it('shows the in-app 404 for an unknown deep link, inside the frame', async () => {
    renderAt('/v2/x/y');
    expect(await screen.findByRole('heading', { level: 1, name: NOT_FOUND })).toBeDefined();
    expect(screen.getByRole('link', { name: 'ارجع إلى الرئيسية' }).getAttribute('href')).toBe('/v2');
  });

  it('finds no page for an add-on that does not exist', async () => {
    renderAt('/v2/addons/nothing');
    expect(await screen.findByRole('heading', { level: 1, name: NOT_FOUND })).toBeDefined();
  });

  it('shows the 404 in English after a switch', async () => {
    renderAt('/v2/x/y');
    await screen.findByRole('heading', { level: 1, name: NOT_FOUND });
    await act(() => setLanguage('en'));
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go back home' }).getAttribute('href')).toBe('/v2');
  });

  it.each([
    ['without one', {}],
    // As the database sends it.
    ['null', { get_session: () => ({ ...fixtureSession(DEFAULT_FIXTURE), memberships: [], active: null }) }],
  ])('says so when the member is in no shop yet: `active` %s', async (_, answers) => {
    startOn({ shop: 'none' }, answers);
    renderAt('/v2');
    expect(await screen.findByRole('heading', { level: 1, name: 'لم تنضم إلى محل بعد' })).toBeDefined();
  });
});

describe('the session under the frame', () => {
  it('shows the boot screen, PIXA and one line, until the session is in', async () => {
    const adapter = startOn();
    let answered = (): void => undefined;
    const answering = new Promise<void>((resolve) => {
      answered = resolve;
    });
    const answer = adapter.call.bind(adapter);
    adapter.call = async (name, params) => {
      await answering;
      return answer(name, params);
    };
    renderAt('/v2');
    expect(await screen.findByRole('img', { name: 'PIXA' })).toBeDefined();
    // Past half a second since the page started: what it is waiting for.
    expect(await screen.findByText('نجهّز المحل التجريبي…')).toBeDefined();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    answered();
    expect(await screen.findByRole('heading', { level: 1, name: 'اليوم' })).toBeDefined();
  });

  it('says why the demo could not open, with the way to try again', async () => {
    const adapter = startOn();
    const failed = { state: 'failed', persona: 'owner', actor: 'owner:0', error: new RpcError('demo_unavailable', 'PORT', {}, false) } as const;
    adapter.status = () => failed;
    renderAt('/v2');
    expect(await screen.findByRole('heading', { level: 1, name: 'تعذّر تشغيل الديمو في هذا المتصفح.' })).toBeDefined();
    expect(screen.getByText('أعد تحميل الصفحة. وإن تكرر، فافتحه في نافذة غير خاصة أو في متصفح آخر.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'أعد التحميل' })).toBeDefined();
  });

  it('acts as the cashier from «المزيد», and opens where the cashier starts', async () => {
    const router = renderAt('/v2/inventory/products');
    await screen.findByRole('heading', { level: 1, name: 'الأصناف' });
    fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
    const more = await screen.findByRole('dialog', { name: 'المزيد' });
    // Who, as what, in which shop.
    expect(within(more).getByText('عبدالله')).toBeDefined();
    expect(within(more).getByText('مالك · النخبة للجوالات')).toBeDefined();
    const owner = within(more).getByRole('button', { name: 'جرّب كمالك' });
    expect(owner.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(more).getByRole('button', { name: 'جرّب ككاشير' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'البيع' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/v2/sell');
    expect(screen.getByText('تجرّب الآن ككاشير')).toBeDefined();
  });

  it('never shows the cashier the owner’s screen they cannot open, and gives them their own way out of selling', async () => {
    const router = renderAt('/v2/reports/vat');
    await screen.findByRole('heading', { level: 1, name: 'الضريبة' });
    // Every title the page holds from now on, at each change.
    const titles: string[] = [];
    const observer = new MutationObserver(() => {
      for (const h1 of document.querySelectorAll('h1')) titles.push(h1.textContent ?? '');
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
    const more = await screen.findByRole('dialog', { name: 'المزيد' });
    fireEvent.click(within(more).getByRole('button', { name: 'جرّب ككاشير' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'البيع' })).toBeDefined();
    observer.disconnect();
    expect(titles).toContain('البيع');
    expect(titles.filter((title) => title.startsWith('لا تستطيع'))).toEqual([]);

    // The owner's last screen is not the cashier's to go back to.
    fireEvent.click(screen.getByRole('link', { name: 'اخرج من البيع' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'الفواتير' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/v2/sales/invoices');
  });

  it('acts as the owner again from the cashier’s screens, and opens where the owner starts', async () => {
    const adapter = startOn();
    // The database answers a while after it is asked, as whom the demo acted as then: the frame hears of each
    // persona before their session is in.
    const answer = adapter.call.bind(adapter);
    adapter.call = async (name, params) => {
      const answered = answer(name, params);
      await new Promise((resolve) => setTimeout(resolve, 50));
      return answered;
    };
    const actAs = async (persona: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
      const more = await screen.findByRole('dialog', { name: 'المزيد' });
      fireEvent.click(within(more).getByRole('button', { name: persona }));
    };
    const router = renderAt('/v2/today');
    await screen.findByRole('heading', { level: 1, name: 'اليوم' });
    await actAs('جرّب ككاشير');
    expect(await screen.findByRole('heading', { level: 1, name: 'البيع' })).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'اخرج من البيع' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'الفواتير' })).toBeDefined();

    // Every title the page holds from now on: the owner's session never opens where the cashier starts.
    const titles: string[] = [];
    const observer = new MutationObserver(() => {
      for (const h1 of document.querySelectorAll('h1')) titles.push(h1.textContent ?? '');
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    await actAs('جرّب كمالك');
    expect(await screen.findByRole('heading', { level: 1, name: 'اليوم' })).toBeDefined();
    observer.disconnect();
    expect(router.state.location.pathname).toBe('/v2/today');
    expect(titles).not.toContain('البيع');
    fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
    expect(within(await screen.findByRole('dialog', { name: 'المزيد' })).getByText('مالك · النخبة للجوالات')).toBeDefined();
  });

  it('starts the demo over only once asked, then opens where the owner starts', async () => {
    const adapter = startOn({ as: 'cashier' });
    const router = renderAt('/v2/sales/invoices');
    await screen.findByRole('heading', { level: 1, name: 'الفواتير' });
    fireEvent.click(screen.getByRole('button', { name: 'المزيد' }));
    const more = await screen.findByRole('dialog', { name: 'المزيد' });
    fireEvent.click(within(more).getByRole('button', { name: 'ابدأ الديمو من جديد' }));

    const confirm = await screen.findByRole('alertdialog', { name: 'ابدأ الديمو من جديد؟' });
    // It cannot be undone: the way back has the focus.
    await waitFor(() => expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'تراجع' })));
    fireEvent.click(within(confirm).getByRole('button', { name: 'ابدأ الديمو من جديد' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'اليوم' })).toBeDefined();
    expect(router.state.location.pathname).toBe('/v2/today');
    expect(adapter.fixture()).toEqual(DEFAULT_FIXTURE);
    expect(screen.getByText('بدأ الديمو من جديد')).toBeDefined();
  });
});

describe('toRouterBasename', () => {
  it.each([
    ['/v2/', '/v2'],
    ['/v2', '/v2'],
    ['/', '/'],
  ])('%s becomes %s', (baseUrl, expected) => {
    expect(toRouterBasename(baseUrl)).toBe(expected);
  });
});
