import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../providers';
import { routes, toRouterBasename } from '../router';

// jsdom has no Worker for the demo's database: the session runs on the fixtures.
vi.mock('../session-adapter', () => import('@/test/session'));

vi.mock('../session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../session')>()),
  // Records that have not arrived: the list as it is while search_global answers.
  useGlobalSearch: () => ({ status: 'loading', results: [] }),
}));

describe('CommandPalette', () => {
  beforeEach(() => {
    // A wide screen: search is a dialog there (the phone's sheet is Playwright's).
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: query.includes('min-width'),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    // jsdom lays nothing out: the active option has nowhere to scroll to.
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => undefined, configurable: true });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('keeps its list to options and their groups while the records load', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/v2/today'], basename: toRouterBasename('/v2/') });
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    await screen.findByRole('heading', { level: 1, name: 'اليوم' });

    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    const field = await screen.findByRole('combobox', { name: 'ابحث عن شاشة أو جهاز أو فاتورة أو عميل' });
    fireEvent.change(field, { target: { value: 'مخزون' } });

    const list = screen.getByRole('listbox', { name: 'ابحث في PIXA' });
    expect(list.getAttribute('aria-busy')).toBe('true');
    // The spinner is a picture there: a status inside a listbox breaks it (axe: aria-required-children).
    expect(within(list).queryByRole('status')).toBeNull();
    // The screens found are there meanwhile, the first one chosen by Enter.
    expect(within(list).getByRole('option', { name: 'المخزون' }).getAttribute('aria-selected')).toBe('true');
  });
});
