import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bare, renderWithDesign } from '@/test/render';
import { Button } from '../button';
import { NowProvider } from '../now-provider';
import type { TableColumn } from './columns';
import { DataTable } from './data-table';
import { FilterBar } from './filter-bar';
import type { TableViewSchema } from './view';

interface Sale {
  id: string;
  number: number;
  customer: string;
  total: number;
  status: 'paid' | 'returned';
  day: string;
  imei: string | null;
}

const TODAY = '2026-12-06';

const sales: Sale[] = [
  { id: 's1', number: 1001, customer: 'أحمد الشمري', total: 534900, status: 'paid', day: '2026-12-06', imei: '352093124182253' },
  { id: 's2', number: 1002, customer: 'سارة العتيبي', total: 9800, status: 'returned', day: '2026-12-05', imei: null },
  { id: 's3', number: 1003, customer: 'فهد الدوسري', total: 99900, status: 'paid', day: '2026-11-20', imei: null },
  { id: 's4', number: 1004, customer: 'بدر الحربي', total: 1250050, status: 'returned', day: '2026-12-06', imei: '354918276630142' },
];

const schema: TableViewSchema = {
  sortable: ['number', 'customer', 'total', 'day'],
  defaultSort: { id: 'number', desc: false },
  filters: [
    { type: 'period', id: 'day', label: 'التاريخ' },
    {
      type: 'options',
      id: 'status',
      label: 'الحالة',
      options: [
        { value: 'paid', label: 'مدفوعة' },
        { value: 'returned', label: 'مسترجعة' },
      ],
    },
  ],
};

const columns: TableColumn<Sale>[] = [
  { id: 'number', header: 'الفاتورة', kind: 'text', value: (sale) => String(sale.number) },
  { id: 'customer', header: 'العميل', kind: 'text', value: (sale) => sale.customer },
  { id: 'imei', header: 'IMEI', kind: 'imei', value: (sale) => sale.imei },
  { id: 'day', header: 'التاريخ', kind: 'date', value: (sale) => sale.day },
  {
    id: 'status',
    header: 'الحالة',
    kind: 'status',
    value: (sale) => sale.status,
    status: (sale) => (sale.status === 'paid' ? { tone: 'ok', label: 'مدفوعة' } : { tone: 'bad', label: 'مسترجعة' }),
  },
  { id: 'total', header: 'الإجمالي', kind: 'money', value: (sale) => sale.total },
];

function Url() {
  const location = useLocation();
  return <output data-testid="url">{decodeURIComponent(location.search)}</output>;
}

const onBulk = vi.fn();

/** `today` false: no day given, so the table takes it from <NowProvider>'s clock. */
function Ledger({ data = sales, today = TODAY }: { data?: Sale[]; today?: string | false }) {
  return (
    <>
      <FilterBar schema={schema} searchLabel="ابحث في الفواتير" />
      <DataTable
        label="الفواتير"
        data={data}
        columns={columns}
        schema={schema}
        getRowId={(sale) => sale.id}
        rowLabel={(sale) => `الفاتورة ${sale.number}`}
        phone={{ primary: (sale) => `فاتورة ${sale.number} · ${sale.customer}`, trailing: (sale) => sale.total }}
        selection={{
          actions: (rows, clear) => (
            <Button
              onClick={() => {
                onBulk(rows.map((row) => row.number));
                clear();
              }}
            >
              اطبع
            </Button>
          ),
        }}
        empty={<p>لا توجد فواتير بعد</p>}
        today={today === false ? undefined : today}
      />
      <Url />
    </>
  );
}

const url = () => screen.getByTestId('url').textContent;

/** The phone list's rows, in order: their first line. */
function listedNumbers(): string[] {
  return within(screen.getByRole('list', { name: 'الفواتير' }))
    .getAllByRole('listitem')
    .map((item) => /فاتورة (\d+)/.exec(item.textContent ?? '')?.[1] ?? '');
}

describe('DataTable on a phone (a list of rows)', () => {
  it('lists every row and says how many', () => {
    renderWithDesign(<Ledger />, { url: '/' });
    expect(listedNumbers()).toEqual(['1001', '1002', '1003', '1004']);
    expect(screen.getByText('4 نتائج')).toBeDefined();
  });

  it('searches the way Arabic is typed: «احمد» finds «أحمد»', () => {
    renderWithDesign(<Ledger />, { url: '/?q=احمد' });
    expect(listedNumbers()).toEqual(['1001']);
    expect(screen.getByText('1 من 4')).toBeDefined();
  });

  it('filters by option and by period from the URL', () => {
    renderWithDesign(<Ledger />, { url: '/?status=returned' });
    expect(listedNumbers()).toEqual(['1002', '1004']);
  });

  it('resolves «today» in the shop', () => {
    renderWithDesign(<Ledger />, { url: '/?day=today' });
    expect(listedNumbers()).toEqual(['1001', '1004']);
  });

  it('takes «today» from the shop’s clock, not the device’s', () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-01T09:00:00Z'), toFake: ['Date'] });
    // 20:30 UTC is 23:30 on 5 December in Riyadh; 21:30 UTC is already the 6th.
    const { rerender } = renderWithDesign(
      <NowProvider now={Date.parse('2026-12-05T20:30:00Z')}>
        <Ledger today={false} />
      </NowProvider>,
      { url: '/?day=today' },
    );
    expect(listedNumbers()).toEqual(['1002']);
    rerender(
      <NowProvider now={Date.parse('2026-12-05T21:30:00Z')}>
        <Ledger today={false} />
      </NowProvider>,
    );
    expect(listedNumbers()).toEqual(['1001', '1004']);
    vi.useRealTimers();
  });

  it('sorts as the URL says: money by value, names in Arabic order', () => {
    const { unmount } = renderWithDesign(<Ledger />, { url: '/?sort=-total' });
    expect(listedNumbers()).toEqual(['1004', '1001', '1003', '1002']);
    unmount();
    renderWithDesign(<Ledger />, { url: '/?sort=customer' });
    // أحمد، بدر، سارة، فهد
    expect(listedNumbers()).toEqual(['1001', '1004', '1002', '1003']);
  });

  it('shows the page’s empty state when there are no rows at all', () => {
    renderWithDesign(<Ledger data={[]} />, { url: '/' });
    expect(screen.getByText('لا توجد فواتير بعد')).toBeDefined();
  });

  it('says when the filters leave nothing, and «مسح الكل» brings everything back', () => {
    renderWithDesign(<Ledger />, { url: '/?q=غير%20موجود&status=paid&sort=customer' });
    expect(screen.getByRole('heading', { name: 'لا توجد نتائج' })).toBeDefined();
    const clearButtons = screen.getAllByRole('button', { name: 'مسح الكل' });
    fireEvent.click(clearButtons[clearButtons.length - 1] as HTMLElement);
    // The sort stays: only the search and the filters go.
    expect(url()).toBe('?sort=customer');
    expect(listedNumbers()).toHaveLength(4);
  });

  it('ticks rows and hands them to the bulk action, then clears', () => {
    onBulk.mockClear();
    renderWithDesign(<Ledger />, { url: '/' });
    fireEvent.click(screen.getByRole('checkbox', { name: bare('اختر الفاتورة 1002') }));
    fireEvent.click(screen.getByRole('checkbox', { name: bare('اختر الفاتورة 1004') }));
    expect(screen.getByText('المحدد: 2')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'اطبع' }));
    expect(onBulk).toHaveBeenCalledWith([1002, 1004]);
    expect(screen.queryByText(/المحدد/)).toBeNull();
  });
});

describe('FilterBar', () => {
  it('writes the search to the URL on Enter, and the chips at once', () => {
    renderWithDesign(<Ledger />, { url: '/' });
    const search = screen.getByRole('searchbox', { name: 'ابحث في الفواتير' });
    fireEvent.change(search, { target: { value: 'فهد' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(url()).toBe('?q=فهد');
    expect(listedNumbers()).toEqual(['1003']);
    expect(screen.getByRole('button', { name: bare('أزل «البحث: فهد»') })).toBeDefined();
  });

  it('runs the search 250ms after typing stops', () => {
    vi.useFakeTimers();
    try {
      renderWithDesign(<Ledger />, { url: '/' });
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: '1004' } });
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(url()).toBe('');
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(url()).toBe('?q=1004');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens its filters in a sheet on a phone, and counts the active ones', () => {
    renderWithDesign(<Ledger />, { url: '/?status=paid&day=this_week' });
    const open = screen.getByRole('button', { name: 'الفلاتر، فلتران مفعّلان' });
    fireEvent.click(open);
    const sheet = screen.getByRole('dialog', { name: 'الفلاتر' });
    fireEvent.click(within(sheet).getByRole('checkbox', { name: 'مسترجعة' }));
    expect(url()).toBe('?day=this_week&status=paid&status=returned');
    fireEvent.click(within(sheet).getByRole('radio', { name: 'كل الأيام' }));
    expect(url()).toBe('?status=paid&status=returned');
  });
});

describe('filters of one value, and filters by more than the value', () => {
  interface Product {
    id: string;
    name: string;
    branch: string;
    /** The category and every one above it. */
    categories: string[];
  }
  const products: Product[] = [
    { id: 'p1', name: 'iPhone 15', branch: 'b1', categories: ['iphone', 'phones'] },
    { id: 'p2', name: 'Galaxy S24', branch: 'b2', categories: ['galaxy', 'phones'] },
    { id: 'p3', name: 'شاحن', branch: 'b1', categories: ['accessories'] },
  ];
  const productSchema: TableViewSchema = {
    sortable: [],
    filters: [
      {
        type: 'options',
        id: 'category',
        label: 'التصنيف',
        options: [
          { value: 'phones', label: 'جوالات' },
          { value: 'iphone', label: 'آيفون' },
          { value: 'accessories', label: 'إكسسوارات' },
        ],
      },
      {
        type: 'options',
        id: 'branch',
        label: 'الفرع',
        single: { all: 'كل الفروع' },
        options: [
          { value: 'b1', label: 'فرع العليا' },
          { value: 'b2', label: 'فرع الملز' },
        ],
      },
    ],
  };
  const productColumns: TableColumn<Product>[] = [
    { id: 'name', header: 'الصنف', kind: 'text', value: (product) => product.name },
    {
      id: 'category',
      header: 'التصنيف',
      kind: 'text',
      hidden: true,
      value: (product) => product.categories[0],
      filterValues: (product) => product.categories,
    },
    { id: 'branch', header: 'الفرع', kind: 'text', hidden: true, value: (product) => product.branch },
  ];

  function Catalog() {
    return (
      <>
        <FilterBar schema={productSchema} searchLabel="ابحث في الأصناف" />
        <DataTable
          label="الأصناف"
          data={products}
          columns={productColumns}
          schema={productSchema}
          getRowId={(product) => product.id}
          rowLabel={(product) => product.name}
          phone={{ primary: (product) => product.name }}
        />
        <Url />
      </>
    );
  }

  const names = () =>
    within(screen.getByRole('list', { name: 'الأصناف' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);

  it('finds a row by a category above its own', () => {
    renderWithDesign(<Catalog />, { url: '/?category=phones' });
    expect(names()).toEqual(['iPhone 15', 'Galaxy S24']);
  });

  it('picks one value or none, and reads only the first, in the schema’s order, from the URL', () => {
    renderWithDesign(<Catalog />, { url: '/?branch=b2&branch=b1' });
    expect(names()).toEqual(['iPhone 15', 'شاحن']);
    fireEvent.click(screen.getByRole('button', { name: 'الفلاتر، فلتر واحد مفعّل' }));
    const sheet = screen.getByRole('dialog', { name: 'الفلاتر' });
    expect(within(sheet).getByRole<HTMLInputElement>('radio', { name: 'فرع العليا' }).checked).toBe(true);
    fireEvent.click(within(sheet).getByRole('radio', { name: 'فرع الملز' }));
    expect(url()).toBe('?branch=b2');
    fireEvent.click(within(sheet).getByRole('radio', { name: 'كل الفروع' }));
    expect(url()).toBe('');
  });
});

describe('DataTable from md (a grid)', () => {
  beforeEach(() => {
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
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is a grid with one Tab stop, column headers and the sort on its header', () => {
    renderWithDesign(<Ledger />, { url: '/?sort=-total' });
    const grid = screen.getByRole('grid', { name: 'الفواتير' });
    expect(grid.getAttribute('aria-rowcount')).toBe('5');
    expect(screen.getByRole('columnheader', { name: 'الإجمالي' }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByRole('columnheader', { name: 'العميل' }).hasAttribute('aria-sort')).toBe(false);
    const tabStops = [...grid.querySelectorAll('[tabindex="0"]')];
    expect(tabStops).toHaveLength(1);
  });

  it('sorts from the header: figures start from the largest, a second click turns it', () => {
    renderWithDesign(<Ledger />, { url: '/' });
    fireEvent.click(screen.getByRole('button', { name: 'الإجمالي' }));
    expect(url()).toBe('?sort=-total');
    fireEvent.click(screen.getByRole('button', { name: 'الإجمالي' }));
    expect(url()).toBe('?sort=total');
  });

  it('puts money at the end of its cell, and IMEIs in an ImeiChip', () => {
    renderWithDesign(<Ledger />, { url: '/' });
    const cells = screen.getAllByRole('gridcell');
    const money = cells.find((cell) => cell.textContent?.includes('5,349.00'));
    expect(money?.className).toContain('justify-end');
    expect(screen.getByText('35 209312 418225 3')).toBeDefined();
  });

  it('«select all» ticks only the rows the filters leave', () => {
    renderWithDesign(<Ledger />, { url: '/?status=paid' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'اختر كل النتائج' }));
    expect(screen.getByText('المحدد: 2')).toBeDefined();
    const rows = screen.getAllByRole('row').filter((row) => row.getAttribute('aria-selected') === 'true');
    expect(rows).toHaveLength(2);
  });

  it('has its filters as menus: a choice closes its menu, boxes keep it open, «امسح الفلاتر» keeps the search', async () => {
    renderWithDesign(<Ledger />, { url: '/?q=فهد' });
    expect(screen.queryByRole('button', { name: /^الفلاتر/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'امسح الفلاتر' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'التاريخ: كل الأيام' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: 'هذا الأسبوع' }));
    expect(url()).toBe('?q=فهد&day=this_week');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'الحالة: الكل' }));
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'مسترجعة' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'مدفوعة' }));
    expect(url()).toBe('?q=فهد&day=this_week&status=paid&status=returned');
    expect(screen.getByRole('menuitemcheckbox', { name: 'مسترجعة' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.getByRole('button', { name: 'الحالة: مدفوعة، مسترجعة' }).hasAttribute('data-set')).toBe(true);
    expect(screen.getByRole('button', { name: 'التاريخ: هذا الأسبوع' }).hasAttribute('data-set')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'امسح الفلاتر' }));
    expect(url()).toBe('?q=فهد');
    expect(screen.queryByRole('button', { name: 'امسح الفلاتر' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'التاريخ: كل الأيام' }));
  });

  it('moves with the arrow keys (← towards the end in Arabic), and Space ticks the row', () => {
    renderWithDesign(<Ledger />, { url: '/' });
    const firstHeader = screen.getByRole('checkbox', { name: 'اختر كل النتائج' });
    firstHeader.focus();
    fireEvent.keyDown(firstHeader, { key: 'ArrowDown' });
    const rowBox = screen.getByRole('checkbox', { name: bare('اختر الفاتورة 1001') });
    expect(document.activeElement).toBe(rowBox);
    fireEvent.keyDown(rowBox, { key: 'ArrowLeft' });
    const numberCell = document.activeElement as HTMLElement;
    expect(numberCell.getAttribute('role')).toBe('gridcell');
    expect(numberCell.textContent).toBe('1001');
    fireEvent.keyDown(numberCell, { key: ' ' });
    expect(screen.getByText('المحدد: 1')).toBeDefined();
    fireEvent.keyDown(numberCell, { key: 'Escape' });
    expect(screen.queryByText(/المحدد/)).toBeNull();
  });

  it('keeps focus on an IMEI cell with no IMEI (no copy button to land on)', () => {
    renderWithDesign(<Ledger />, { url: '/' });
    const rowBox = screen.getByRole('checkbox', { name: bare('اختر الفاتورة 1002') });
    rowBox.focus();
    for (let step = 0; step < 3; step += 1) fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });
    const imeiCell = document.activeElement as HTMLElement;
    expect(imeiCell.getAttribute('role')).toBe('gridcell');
    expect(imeiCell.getAttribute('aria-colindex')).toBe('4');
    fireEvent.keyDown(imeiCell, { key: 'ArrowUp' });
    // Row 1001 has an IMEI: focus lands on its copy button.
    expect(document.activeElement?.getAttribute('aria-label')).toBe('انسخ الرقم');
  });
});

describe('DataTable by its own width (beside the sidebar)', () => {
  let width = 720;
  beforeEach(() => {
    // The window is a laptop's: by the window alone, every column would show.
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
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width }) as DOMRect);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const wideColumns: TableColumn<Sale>[] = [
    { id: 'number', header: 'الفاتورة', kind: 'text', value: (sale) => String(sale.number) },
    { id: 'customer', header: 'العميل', kind: 'text', value: (sale) => sale.customer },
    { id: 'status', header: 'الحالة', kind: 'text', value: (sale) => sale.status },
    { id: 'imei', header: 'IMEI', kind: 'imei', value: (sale) => sale.imei, from: 'lg' },
    { id: 'total', header: 'الإجمالي', kind: 'money', value: (sale) => sale.total, from: 'xl' },
  ];

  function Table() {
    return (
      <DataTable
        label="الفواتير"
        data={sales}
        columns={wideColumns}
        schema={schema}
        getRowId={(sale) => sale.id}
        rowLabel={(sale) => `الفاتورة ${sale.number}`}
        phone={{ primary: (sale) => `فاتورة ${sale.number}` }}
      />
    );
  }

  const headers = () => screen.getAllByRole('columnheader').map((header) => header.textContent);

  it('is a grid of the columns that fit in 720px, the page at 1024px beside the sidebar', () => {
    width = 720;
    renderWithDesign(<Table />, { url: '/' });
    // 9 + 9 + 9 = 27rem; the IMEI's 15.5 more fits in 45, the total's 7.5 after it does not.
    expect(headers()).toEqual(['الفاتورة', 'العميل', 'الحالة', 'IMEI']);
  });

  it('shows every column once they fit', () => {
    width = 1136;
    renderWithDesign(<Table />, { url: '/' });
    expect(headers()).toEqual(['الفاتورة', 'العميل', 'الحالة', 'IMEI', 'الإجمالي']);
  });

  it('is the phone’s rows in a narrow column, whatever the window', () => {
    width = 600;
    renderWithDesign(<Table />, { url: '/' });
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.getByRole('list', { name: 'الفواتير' })).toBeDefined();
  });
});
