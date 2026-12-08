import { describe, expect, it } from 'vitest';
import type { TableColumn } from './columns';
import { columnMinRem, GRID_MIN_REM, layoutTable, trackMinRem } from './layout';

interface Device {
  imei: string;
}

const column = (id: string, kind: TableColumn<Device>['kind'], extra: Partial<TableColumn<Device>> = {}): TableColumn<Device> => ({
  id,
  header: id,
  kind,
  value: (row) => row.imei,
  ...extra,
});

// A devices list: 15.5 + 9 + 8 + 9 = 41.5rem without its spare columns.
const columns = [
  column('imei', 'imei'),
  column('product', 'text'),
  column('status', 'status'),
  column('branch', 'text'),
  column('received', 'date', { from: 'lg' }),
  column('price', 'money', { from: 'lg' }),
  column('cost', 'money', { from: 'xl' }),
  column('variant', 'text', { hidden: true }),
];

const ids = (layout: { columns: readonly TableColumn<Device>[] }) => layout.columns.map((c) => c.id);

describe('a table lays out by its own width', () => {
  it('reads the minimum of a track', () => {
    expect(trackMinRem('minmax(12rem, 3fr)')).toBe(12);
    expect(trackMinRem('3.5rem')).toBe(3.5);
    expect(trackMinRem('1fr')).toBeNull();
    expect(columnMinRem(column('a', 'imei'))).toBe(15.5);
    expect(columnMinRem(column('a', 'text', { width: 'minmax(14rem, 3fr)' }))).toBe(14);
    expect(columnMinRem(column('a', 'money', { width: 'auto' }))).toBe(7.5);
  });

  it('is a grid from 45rem: 1024px beside the sidebar leaves 720px, the columns that fit there', () => {
    const at1024 = layoutTable(columns, { widthRem: 720 / 16, selectable: false, wasGrid: false });
    expect(at1024.grid).toBe(true);
    expect(ids(at1024)).toEqual(['imei', 'product', 'status', 'branch']);
  });

  it('lets the spare columns in as the room grows, lg first, then xl', () => {
    // 1180px beside the sidebar: 876px.
    expect(ids(layoutTable(columns, { widthRem: 876 / 16, selectable: false, wasGrid: false }))).toEqual([
      'imei',
      'product',
      'status',
      'branch',
      'received',
    ]);
    // 1440px: 1136px.
    expect(ids(layoutTable(columns, { widthRem: 1136 / 16, selectable: false, wasGrid: false }))).toEqual([
      'imei',
      'product',
      'status',
      'branch',
      'received',
      'price',
      'cost',
    ]);
  });

  it('never lets an xl column in while an lg one is out', () => {
    const wide = [
      column('a', 'imei'),
      column('b', 'text'),
      column('e', 'text'),
      column('c', 'imei', { from: 'lg' }),
      column('d', 'number', { from: 'xl' }),
    ];
    // 33.5rem of required columns; c needs 15.5 more, d only 5.
    expect(ids(layoutTable(wide, { widthRem: 46, selectable: false, wasGrid: false }))).toEqual(['a', 'b', 'e']);
  });

  it('is the phone’s rows below 45rem, and when the required columns cannot fit', () => {
    expect(layoutTable(columns, { widthRem: 358 / 16, selectable: false, wasGrid: false }).grid).toBe(false);
    expect(layoutTable(columns, { widthRem: GRID_MIN_REM - 0.5, selectable: false, wasGrid: false }).grid).toBe(false);
    const crowded = [column('a', 'imei'), column('b', 'imei'), column('c', 'imei')];
    expect(layoutTable(crowded, { widthRem: 46, selectable: false, wasGrid: false }).grid).toBe(false);
  });

  it('counts the selection column', () => {
    // 41.5 + 3.5 = 45: still fits at 45rem, not with another 8.
    expect(layoutTable(columns, { widthRem: 45, selectable: true, wasGrid: false }).grid).toBe(true);
    expect(ids(layoutTable(columns, { widthRem: 52, selectable: true, wasGrid: false }))).not.toContain('received');
  });

  it('keeps a grid a grid just under 45rem, so a scrollbar cannot flip it back', () => {
    expect(layoutTable(columns, { widthRem: 44.5, selectable: false, wasGrid: true }).grid).toBe(true);
    expect(layoutTable(columns, { widthRem: 43.5, selectable: false, wasGrid: true }).grid).toBe(false);
  });
});
