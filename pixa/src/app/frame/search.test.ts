import { describe, expect, it } from 'vitest';
import { createTranslator } from '@/i18n';
import { ar } from '@/i18n/catalogs/ar';
import { screens } from './registry';
import { foldForSearch, matchRank, recordPath, recordStatus, searchEntries, type SearchEntry } from './search';

const t = createTranslator('ar', ar);

/** ⌘K's screens as the owner has them: every section and tab, by its Arabic name. */
const entries: SearchEntry<string>[] = screens
  .filter((screen) => screen.kind !== 'page')
  .map((screen) => ({ title: t(screen.title), isSection: screen.kind === 'section', value: screen.id }));

const find = (query: string) => searchEntries(entries, query);

describe('folding a name for search', () => {
  it('drops the article, so «مخزون» is «المخزون»', () => {
    expect(foldForSearch('المخزون')).toBe(foldForSearch('مخزون'));
    expect(foldForSearch('تقييم المخزون')).toBe('تقييم مخزون');
  });

  it('keeps a word that is only the article and a letter', () => {
    expect(foldForSearch('الم')).toBe('الم');
  });

  it('folds as FilterBar does: hamza, ى, ة, diacritics, digits', () => {
    expect(foldForSearch('الإعدادات')).toBe(foldForSearch('الاعدادات'));
    expect(foldForSearch('الفاتورة')).toBe(foldForSearch('فاتوره'));
    expect(foldForSearch('المُعلّقة')).toBe(foldForSearch('معلقه'));
    expect(foldForSearch('٠٥٥١')).toBe('0551');
  });
});

describe('ranking', () => {
  it('ranks the whole name, then its start, then a word’s start, then anywhere', () => {
    expect(matchRank('المخزون', 'مخزون')).toBe(0);
    expect(matchRank('المبيعات والربح', 'مبيعات')).toBe(1);
    expect(matchRank('تقييم المخزون', 'مخزون')).toBe(2);
    expect(matchRank('المخزون', 'خزو')).toBe(3);
    expect(matchRank('المخزون', 'عملاء')).toBeNull();
    expect(matchRank('المخزون', '   ')).toBeNull();
  });
});

describe('finding screens by name', () => {
  it('finds «المخزون» first from «مخزون»', () => {
    expect(find('مخزون')).toEqual(['inventory', 'reports.inventoryValuation']);
  });

  it('puts a section before its tabs of the same name', () => {
    // «البيع» is a section; «الفواتير» and the rest are tabs.
    expect(find('البيع')[0]).toBe('sell');
  });

  it('finds without hamza or ة', () => {
    expect(find('الاعدادات')).toEqual(['settings']);
    expect(find('فاتورتك الشهريه')).toEqual(['addons.bill']);
  });

  it('finds nothing for a word in no name', () => {
    expect(find('طابعة ليزر')).toEqual([]);
  });
});

describe('where a record opens', () => {
  const result = (type: string, id = 'x/1') => ({ type, id, title: '', subtitle: '', branch_id: null });

  it('opens a record’s page, its id escaped', () => {
    expect(recordPath(result('unit'))).toBe('/inventory/units/x%2F1');
    expect(recordPath(result('document'))).toBe('/sales/x%2F1');
    expect(recordPath(result('customer'))).toBe('/customers/x%2F1');
    expect(recordPath(result('repair'))).toBe('/repairs/x%2F1');
    expect(recordPath(result('product'))).toBe('/inventory/products/x%2F1');
  });

  it('opens the list of a record with no page yet', () => {
    expect(recordPath(result('order'))).toBe('/store/orders');
  });

  it('opens nothing for a type it does not know', () => {
    expect(recordPath(result('invoice_line'))).toBeNull();
  });
});

describe('a record’s status', () => {
  const found = (type: string, status: string | null) => ({ type, id: 'x', title: '', subtitle: '', status, branch_id: null });

  it('names a device’s status and a document’s at ZATCA from the catalog, with a tone', () => {
    expect(recordStatus(found('unit', 'in_stock'))).toEqual({ key: 'statuses.unit.in_stock', tone: 'ok' });
    expect(recordStatus(found('unit', 'faulty'))).toEqual({ key: 'statuses.unit.faulty', tone: 'bad' });
    expect(recordStatus(found('document', 'rejected'))).toEqual({ key: 'statuses.zatca.rejected', tone: 'bad' });
    const named = recordStatus(found('unit', 'in_stock'));
    expect(named === null ? null : t(named.key)).toBe('متوفر');
  });

  it('shows none where the type has none, or the shop nothing at ZATCA', () => {
    expect(recordStatus(found('product', null))).toBeNull();
    expect(recordStatus({ type: 'product', id: 'x', title: '', subtitle: '', branch_id: null })).toBeNull();
    expect(recordStatus(found('document', 'not_applicable'))).toBeNull();
  });

  it('never shows a code it does not know', () => {
    expect(recordStatus(found('unit', 'teleported'))).toBeNull();
    // A document's code on a device is not a device's.
    expect(recordStatus(found('unit', 'reported'))).toBeNull();
    expect(recordStatus(found('customer', 'vip'))).toBeNull();
  });
});
