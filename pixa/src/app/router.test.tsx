import { act, render, screen } from '@testing-library/react';
import { version } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '@/i18n';
import { bare } from '@/test/render';
import { DEFAULT_FIXTURE, type FrameFixture } from './dev/frame-fixtures';
import { AppProviders } from './providers';
import { routes, toRouterBasename } from './router';
import { setFrameFixture } from './session';

function renderAt(url: string, basename = toRouterBasename('/v2/')) {
  const router = createMemoryRouter(routes, { initialEntries: [url], basename });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

const as = (fixture: Partial<FrameFixture>) => act(() => setFrameFixture({ ...DEFAULT_FIXTURE, ...fixture }));

const NOT_FOUND = 'الصفحة غير موجودة';

afterEach(async () => {
  await act(() => setLanguage('ar'));
  act(() => setFrameFixture(DEFAULT_FIXTURE));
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
    as({ as: role });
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
    as({ as: 'cashier' });
    renderAt('/v2/reports/sales');
    expect(await screen.findByRole('heading', { level: 1, name: bare('لا تستطيع فتح «المبيعات والربح»') })).toBeDefined();
    expect(screen.getByRole('link', { name: bare('ارجع إلى «البيع»') }).getAttribute('href')).toBe('/v2/sell');
  });

  it('names an add-on’s page by the add-on', async () => {
    renderAt('/v2/addons/repairs');
    expect(await screen.findByRole('heading', { level: 1, name: 'الصيانة' })).toBeDefined();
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

  it('says so when the member is in no shop yet', async () => {
    as({ shop: 'none' });
    renderAt('/v2');
    expect(await screen.findByRole('heading', { level: 1, name: 'لم تنضم إلى محل بعد' })).toBeDefined();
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
