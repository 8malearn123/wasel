import { act, fireEvent, screen, within } from '@testing-library/react';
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
