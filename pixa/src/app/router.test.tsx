import { render, screen } from '@testing-library/react';
import { version } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes, toRouterBasename } from './router';

function renderAt(url: string, basename?: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url], basename });
  render(<RouterProvider router={router} />);
}

const HOME = 'PIXA — النسخة الجديدة قيد البناء';
const NOT_FOUND = 'الصفحة غير موجودة';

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
    expect(screen.getByRole('link', { name: 'العودة إلى الرئيسية' }).getAttribute('href')).toBe('/v2');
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
