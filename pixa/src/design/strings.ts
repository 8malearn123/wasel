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
  numPad: NumPadStrings;
  scan: ScanStrings;
  access: AccessStrings;
  chips: ChipStrings;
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
  /** The filters sheet's title on a phone, and the name of the filters' row from 50rem. */
  filters: string;
  /** The button that opens it, named with how many are on: «الفلاتر، فلتران مفعّلان». */
  button: (activeCount: number) => string;
  /** Removes every filter and the search. */
  clearAll: string;
  /** Removes every filter, the search left as it is: «امسح الفلاتر». */
  clearFilters: string;
  /** A filter of several values with none picked, on its button: «النوع: الكل». */
  all: string;
  /** One filter's picked values, on its button: «مدفوعة، مسترجعة». */
  values: (values: readonly string[]) => string;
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

export interface NumPadStrings {
  /** The keys' group: «لوحة الأرقام». */
  keys: string;
  /** The ⌫ key: «امسح آخر رقم». */
  backspace: string;
  /** Back to zero: «صفّر». */
  clear: string;
  /** The quick amounts' group: «مبالغ سريعة». */
  quickAmounts: string;
  /** Over the first quick amount, the amount due itself: «بالضبط». */
  exact: string;
}

export interface ScanStrings {
  /** 15 digits whose check digit is wrong: what happened (contracts 2.4, `imei_invalid`). */
  imeiInvalid: string;
  /** And what to check. */
  imeiInvalidFix: string;
}

export interface ChipStrings {
  /** The button beside the field: «أضف». */
  add: string;
  /** A chip's remove button: «احذف «أسود»». */
  remove: (value: string) => string;
  /** The suggestions' group, from the values' name: «اقتراحات السعات». */
  suggestions: (label: string) => string;
}

export interface AccessStrings {
  /** An add-on's name, by its key: «الصيانة». */
  addonName: (addonKey: string) => string;
  /** What it opens, in one sentence (docs/pricing.md). */
  addonPitch: (addonKey: string) => string;
  /** The owner's way to an add-on, as read with its name: «أضف الصيانة». The button shows `add`. */
  addAddon: (addon: string) => string;
  /** The button: «أضف». */
  add: string;
  /** After the price: «شهريًا، قبل الضريبة». */
  perMonth: string;
  /** After the VAT-inclusive price, beside it (D13): «شاملة الضريبة». */
  withVat: string;
  /** What the team sees, without prices: «هذه الميزة غير مفعّلة في محلك». */
  notInShop: string;
  /** How the team gets it. */
  notInShopFix: string;
  /** Over an add-on's data after it ended: «انتهت «الصيانة»، وبياناتها باقية للقراءة». */
  ended: (addon: string) => string;
  /** Read-only mode (contracts 2.4, `subscription_read_only`). */
  readOnly: string;
  /** How the owner ends it, beside the way to pay. */
  readOnlyFixOwner: string;
  /** How the team sees it ended. */
  readOnlyFixTeam: string;
  /** The owner's way to pay: «ادفع الاشتراك». */
  renew: string;
  /** Under an action held in read-only mode, short: <ReadOnlyNotice> explains once per screen. */
  heldReadOnly: string;
  /** Under an action held for an add-on, to the owner: «يحتاج إضافة «الصيانة»». */
  heldNeedsAddon: (addon: string) => string;
  /** To the owner, on an add-on they never had, in read-only mode. */
  addAfterRenew: string;
}

export const DesignStringsContext = createContext<DesignStrings | null>(null);

export function useDesignStrings(): DesignStrings {
  const strings = useContext(DesignStringsContext);
  if (!strings) {
    throw new Error('PIXA design: wrap the app (or the test) in <DesignProvider strings={…}>.');
  }
  return strings;
}
