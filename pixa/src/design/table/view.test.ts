import { describe, expect, it } from 'vitest';
import {
  activeFilterCount,
  defaultView,
  isNarrowed,
  parsePeriod,
  parseView,
  serializePeriod,
  writeView,
  type TableView,
  type TableViewSchema,
} from './view';

const schema: TableViewSchema = {
  sortable: ['number', 'customer', 'total', 'day'],
  defaultSort: { id: 'number', desc: true },
  filters: [
    { type: 'period', id: 'day', label: 'التاريخ' },
    {
      type: 'options',
      id: 'status',
      label: 'الحالة',
      options: [
        { value: 'paid', label: 'مدفوعة' },
        { value: 'partially_returned', label: 'مسترجعة جزئيًا' },
        { value: 'returned', label: 'مسترجعة' },
      ],
    },
  ],
};

const parse = (query: string, withSchema = schema) => parseView(new URLSearchParams(query), withSchema);
const write = (view: TableView, base = '', withSchema = schema) =>
  decodeURIComponent(writeView(new URLSearchParams(base), view, withSchema).toString());

describe('parseView', () => {
  it('reads an empty URL as the default view', () => {
    expect(parse('')).toEqual(defaultView(schema));
    expect(parse('').sort).toEqual({ id: 'number', desc: true });
  });

  it('reads the search, the sort, the options and the period', () => {
    const view = parse('q=%D8%A3%D8%AD%D9%85%D8%AF&sort=-total&status=partially_returned&status=paid&day=this_week');
    expect(view).toEqual({
      q: 'أحمد',
      sort: { id: 'total', desc: true },
      options: { status: ['paid', 'partially_returned'] },
      periods: { day: { preset: 'this_week' } },
    });
  });

  it('drops what it does not know: a sort, an option, a period', () => {
    const view = parse('sort=price&status=lost&status=paid&status=paid&day=next_year');
    expect(view.sort).toEqual(schema.defaultSort);
    expect(view.options).toEqual({ status: ['paid'] });
    expect(view.periods).toEqual({});
  });

  it('reads an ascending sort without a minus', () => {
    expect(parse('sort=customer').sort).toEqual({ id: 'customer', desc: false });
  });
});

describe('periods in the URL', () => {
  it.each([
    ['today', { preset: 'today' }],
    ['custom', { preset: 'custom' }],
    ['2026-12-01..2026-12-06', { preset: 'custom', from: '2026-12-01', to: '2026-12-06' }],
    ['2026-12-01..', { preset: 'custom', from: '2026-12-01' }],
    ['..2026-12-06', { preset: 'custom', to: '2026-12-06' }],
    // Written backwards: the same days.
    ['2026-12-06..2026-12-01', { preset: 'custom', from: '2026-12-01', to: '2026-12-06' }],
    // Not a day: that end is dropped.
    ['2026-02-30..2026-03-02', { preset: 'custom', to: '2026-03-02' }],
  ])('%s', (raw, expected) => {
    expect(parsePeriod(raw)).toEqual(expected);
  });

  it.each(['', '..', 'tomorrow', '2026-12-01', '2026-12-01...2026-12-02'])('ignores «%s»', (raw) => {
    expect(parsePeriod(raw)).toBeNull();
  });

  it('writes a period back as it was read', () => {
    for (const raw of ['today', 'this_month', 'custom', '2026-12-01..2026-12-06', '2026-12-01..', '..2026-12-06']) {
      const period = parsePeriod(raw);
      expect(period && serializePeriod(period)).toBe(raw);
    }
  });
});

describe('writeView', () => {
  it('leaves the default view out of the URL', () => {
    expect(write(defaultView(schema))).toBe('');
  });

  it('writes one URL per view: options in the schema order, the default sort left out', () => {
    const view: TableView = {
      q: ' أحمد ',
      sort: { id: 'number', desc: true },
      options: { status: ['returned', 'paid'] },
      periods: { day: { preset: 'custom', from: '2026-12-01', to: '2026-12-06' } },
    };
    expect(write(view)).toBe('q=أحمد&day=2026-12-01..2026-12-06&status=paid&status=returned');
  });

  it('round-trips: parse(write(view)) is the view, and write(parse(url)) is the URL', () => {
    const urls = [
      'q=أحمد',
      'sort=-total',
      'sort=customer&status=paid&status=partially_returned',
      'day=yesterday',
      'q=35209312&sort=day&day=2026-11-01..&status=returned',
    ];
    for (const url of urls) {
      const view = parse(url);
      expect(parse(write(view))).toEqual(view);
      expect(write(parse(write(view)))).toBe(write(view));
    }
  });

  it('keeps the URL’s other keys', () => {
    expect(write({ ...defaultView(schema), q: 'x' }, 'tab=devices&q=old')).toBe('tab=devices&q=x');
  });

  it('uses the prefix, so two lists can share a page', () => {
    const prefixed: TableViewSchema = { ...schema, prefix: 'srv-' };
    const view: TableView = { ...defaultView(prefixed), q: 'فهد', options: { status: ['paid'] } };
    expect(write(view, 'q=other', prefixed)).toBe('q=other&srv-q=فهد&srv-status=paid');
    expect(parse('q=other&srv-q=فهد&srv-status=paid', prefixed)).toEqual(view);
  });
});

describe('counting filters', () => {
  it('counts options and active periods, not the search', () => {
    expect(activeFilterCount(parse('q=x&status=paid&day=today'))).toBe(2);
    expect(activeFilterCount(parse('day=custom'))).toBe(0);
  });

  it('knows when anything narrows the list', () => {
    expect(isNarrowed(parse(''))).toBe(false);
    expect(isNarrowed(parse('sort=total'))).toBe(false);
    expect(isNarrowed(parse('q=x'))).toBe(true);
    expect(isNarrowed(parse('day=2026-12-01..'))).toBe(true);
  });
});
