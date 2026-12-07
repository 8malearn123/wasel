import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../providers';
import { routes, toRouterBasename } from '../router';
import type { GlobalSearch } from '../session';

// jsdom has no Worker for the demo's database: the session runs on the fixtures.
vi.mock('../session-adapter', () => import('@/test/session'));

// Records that have not arrived, unless a test brings some: the list as it is while search_global answers.
const search = vi.hoisted(() => ({ answer: null as GlobalSearch | null }));

vi.mock('../session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../session')>()),
  useGlobalSearch: (): GlobalSearch => search.answer ?? { status: 'loading', results: [] },
}));

async function openSearch(query: string) {
  const router = createMemoryRouter(routes, { initialEntries: ['/v2/today'], basename: toRouterBasename('/v2/') });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  await screen.findByRole('heading', { level: 1, name: 'اليوم' });
  fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
  const field = await screen.findByRole('combobox', { name: 'ابحث عن شاشة أو جهاز أو فاتورة أو عميل' });
  fireEvent.change(field, { target: { value: query } });
  return screen.getByRole('listbox', { name: 'ابحث في PIXA' });
}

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
    search.answer = null;
  });

  it('cuts a record’s English name at its own end, the row still starting on the right', async () => {
    search.answer = {
      status: 'success',
      results: [{ type: 'product', id: 'product-1', title: 'iPhone 15 Pro Max 256GB Natural Titanium', subtitle: 'Apple · آيفون', branch_id: null }],
    };
    const list = await openSearch('iPhone');
    const option = within(list).getByRole('option', { name: /iPhone 15 Pro Max/ });
    const title = within(option).getByText('iPhone 15 Pro Max 256GB Natural Titanium');
    // Its own direction (dir="auto": left to right here), so «…» comes after «Pro Max», not before «one».
    expect(title.getAttribute('dir')).toBe('auto');
    expect(title.className).toContain('truncate');
    // No wider than the row, and at its start rather than stretched across it, so a short name stays on the right.
    expect(title.className).toContain('max-w-full');
    expect(title.parentElement?.className).toContain('items-start');
    expect(within(option).getByText('Apple · آيفون').getAttribute('dir')).toBe('auto');
  });

  it('keeps its list to options and their groups while the records load', async () => {
    const list = await openSearch('مخزون');
    expect(list.getAttribute('aria-busy')).toBe('true');
    // The spinner is a picture there: a status inside a listbox breaks it (axe: aria-required-children).
    expect(within(list).queryByRole('status')).toBeNull();
    // The screens found are there meanwhile, the first one chosen by Enter.
    expect(within(list).getByRole('option', { name: 'المخزون' }).getAttribute('aria-selected')).toBe('true');
  });

  it('names a record’s status from the catalog, never by its code', async () => {
    search.answer = {
      status: 'success',
      results: [
        { type: 'unit', id: 'unit-1', title: 'iPhone 15 Pro', subtitle: '352093124182253 · فرع العليا', status: 'in_stock', branch_id: 'branch-olaya' },
        { type: 'document', id: 'document-1', title: 'B01-000123', subtitle: 'فرع العليا', status: 'not_applicable', branch_id: 'branch-olaya' },
        { type: 'product', id: 'product-1', title: 'AirPods Pro 3', subtitle: 'Apple', status: null, branch_id: null },
      ],
    };
    const list = await openSearch('3520');
    const device = within(list).getByRole('option', { name: /iPhone 15 Pro/ });
    expect(within(device).getByText('متوفر').getAttribute('data-tone')).toBe('ok');
    expect(within(device).getByText('352093124182253 · فرع العليا')).toBeDefined();
    // A shop not registered for VAT has nothing at ZATCA to show; a product has no status.
    expect(within(list).getAllByRole('option').map((option) => option.querySelector('[data-tone]')?.textContent ?? null)).toEqual([
      'متوفر',
      null,
      null,
    ]);
    expect(list.textContent).not.toMatch(/in_stock|not_applicable/);
  });
});
