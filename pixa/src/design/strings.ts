import { createContext, useContext } from 'react';
import type { PeriodPreset } from './table/period';

/**
 * The few words the design system needs inside its own components (an
 * accessible name, a «copied» confirmation). Components hard-code no
 * user-facing text: the app passes these through <DesignProvider>, and plan
 * 2.6 fills them from the translation catalog.
 *
 * Words that carry a number are functions, so the app can apply Arabic plural
 * rules (one, two, few, many) and format the number with LOCALE.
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
  table: TableStrings;
  filters: FilterStrings;
  stepper: StepperStrings;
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
  /** Above the rows: «2,000 فاتورة» or, when filtered, «128 من 2,000». */
  rowCount: (shown: number, total: number) => string;
  /** The sort menu on phones, where there are no column headers. */
  sort: string;
  /** The sort menu's options, by the kind of column. */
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
  /** The button that opens the filters on a phone, and the sheet's title. */
  filters: string;
  /** The button's count, read with it: «3 مفعّلة». */
  activeCount: (count: number) => string;
  /** Removes every filter and the search. */
  clearAll: string;
  /** A summary chip's remove button: «أزل «الحالة: مدفوعة»». */
  remove: (filter: string) => string;
  /** The search, as a summary chip: «البحث: أحمد». */
  searchChip: (query: string) => string;
  /** Closes the filters sheet. */
  showResults: string;
  /** The heading over the active filters. */
  active: string;
  /** The date range filter. */
  period: Record<PeriodPreset | 'all', string> & { from: string; to: string };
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
