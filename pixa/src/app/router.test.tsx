import { act, render, screen } from '@testing-library/react';
import { version } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '@/i18n';
import { AppProviders } from './providers';
import { routes, toRouterBasename } from './router';

function renderAt(url: string, basename?: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url], basename });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

const HOME = 'PIXA — النسخة الجديدة قيد البناء';
const NOT_FOUND = 'الصفحة غير موجودة';

afterEach(async () => {
  await act(() => setLanguage('ar'));
  localStorage.clear();
});

describe('router', () => {
  it('runs on pixa’s own React 19, not v1’s React 18', () => {
    expect(version.split('.')[0]).toBe('19');
  });

  it.each(['/v2', '/v2/'])('shows the placeholder at %s', (url) => {
    renderAt(url, toRouterBasename('/v2/'));
    expect(screen.getByRole('heading', { level: 1, name: HOME })).toBeDefined();
  });

  it('shows the in-app 404 for an unknown deep link', () => {
    renderAt('/v2/x/y', toRouterBasename('/v2/'));
    expect(screen.getByRole('heading', { level: 1, name: NOT_FOUND })).toBeDefined();
    expect(screen.getByRole('link', { name: 'ارجع إلى الرئيسية' }).getAttribute('href')).toBe('/v2');
  });

  it('shows the 404 in English after a switch', async () => {
    renderAt('/v2/x/y', toRouterBasename('/v2/'));
    await act(() => setLanguage('en'));
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go back home' }).getAttribute('href')).toBe('/v2');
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
