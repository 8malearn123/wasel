import { createContext, useContext } from 'react';
import type { PeriodPreset } from './table/period';

/**
 * The words the design system needs inside its own components (an accessible
 * name, a «copied» confirmation), and its two formatters. Components
 * hard-code no user-facing text: the app passes these through
 * <DesignProvider>, from the catalog in its language
 * (src/app/design-strings.ts, keys `design.*`).
 *
 * Words that carry a number or a name are functions, so the catalog can pick
 * the plural form and put the value where its language puts it.
 */
export interface DesignStrings {
  /** Read after every amount, for the Riyal sign: «ريال». */
  currency: string;
  /** The copy button's name (ImeiChip). */
  copy: string;
  /** Announced when the copy worked. */
  copied: string;
  /** Announced when the browser refused to copy; says how to do it by hand. */
  copyFailed: string;
  /** The name of a Spinner that stands on its own. */
  loading: string;
  /** The close button of dialogs and sheets. */
  close: string;
  /** ConfirmDialog's way back, when the page names none: «تراجع». */
  cancel: string;
  /** The name of the region toasts appear in (F6 reaches it from the keyboard). */
  notifications: string;
  /** Days and plain numbers in the app's language (useFormat()). Money is <Money>'s own. */
  format: DesignFormat;
  table: TableStrings;
  filters: FilterStrings;
  stepper: StepperStrings;
}

export interface DesignFormat {
  /** A business day, YYYY-MM-DD, as it reads: «6 ديسمبر 2026». */
  day: (day: string) => string;
  /** A plain number: «1,250». */
  number: (value: number) => string;
}

export interface TableStrings {
  /** The header checkbox: ticks every row that the search and filters leave. */
  selectAll: string;
  /** A row's checkbox, from the row's own name: «اختر الفاتورة 1024». */
  selectRow: (rowName: string) => string;
  /** The bulk bar's count: «المحدد: 3». */
  selected: (count: number) => string;
  /** Unticks every row. */
  clearSelection: string;
  /** Above the rows: «2,000 نتيجة» or, when narrowed, «128 من 2,000». */
  rowCount: (shown: number, total: number) => string;
  /** The sort menu on phones, where there are no column headers. */
  sort: string;
  /** One option of the sort menu: «الإجمالي: الأكثر أولًا». */
  sortOption: (column: string, order: string) => string;
  /** The sort menu's orders, by the kind of column. */
  sortOrder: Record<'text' | 'number' | 'date', { ascending: string; descending: string }>;
  /** When the search and filters leave no rows. */
  noResults: string;
  noResultsFix: string;
  /** The Spinner's name while the next page of a long list loads. */
  loadingMore: string;
  /** When the next page failed to load: what happened, and the retry button. */
  loadMoreFailed: string;
  retry: string;
}

export interface FilterStrings {
  /** The filters sheet's title on a phone. */
  filters: string;
  /** The button that opens it, named with how many are on: «الفلاتر، فلتران مفعّلان». */
  button: (activeCount: number) => string;
  /** Removes every filter and the search. */
  clearAll: string;
  /** A summary chip's remove button: «أزل «الحالة: مدفوعة»». */
  remove: (chip: string) => string;
  /** The search, as a summary chip: «البحث: أحمد». */
  searchChip: (query: string) => string;
  /** A filter, as a summary chip: «الحالة: مدفوعة، مسترجعة». */
  chip: (filter: string, values: readonly string[]) => string;
  /** Closes the filters sheet. */
  showResults: string;
  /** The summary's name. */
  active: string;
  /** The period chips, and the custom range's two date fields. */
  period: Record<PeriodPreset | 'all', string> & { from: string; to: string };
  /** A custom range as a summary chip, from YYYY-MM-DD days: «1 ديسمبر 2026 – 6 ديسمبر 2026», «من 1 ديسمبر 2026». */
  range: (from: string | undefined, to: string | undefined) => string;
}

export interface StepperStrings {
  /** The compact form on a phone: «الخطوة 2 من 4». */
  stepOf: (step: number, total: number) => string;
  /** Read with each step's title. */
  done: string;
  current: string;
  upcoming: string;
}

export const DesignStringsContext = createContext<DesignStrings | null>(null);

export function useDesignStrings(): DesignStrings {
  const strings = useContext(DesignStringsContext);
  if (!strings) {
    throw new Error('PIXA design: wrap the app (or the test) in <DesignProvider strings={…}>.');
  }
  return strings;
}
