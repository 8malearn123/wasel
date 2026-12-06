import { createDateFormat, type DateFormat } from './format-date';
import {
  formatNumber,
  formatPercent,
  formatQuantity,
  type NumberFormatOptions,
  type PercentFormatOptions,
  type QuantityFormatOptions,
} from './format-number';
import type { Language } from './languages';
import { SHOP_TIME_ZONE } from './locale';
import type { Catalog } from './types';

/**
 * Every formatter of one language: numbers and dates. Money is not here:
 * `<Money>` and `formatMoney` from '@/design' are its only formatters.
 */
export interface Format extends DateFormat {
  /** «1,234.5»; a negative is «−3» (U+2212, isolated left to right). */
  number: (value: number, options?: NumberFormatOptions) => string;
  /** A share: 0.15 → «15%». A rate in basis points: `percent(bp / 10_000)`. */
  percent: (fraction: number, options?: PercentFormatOptions) => string;
  /** A count of pieces, whole: 1250 → «1,250». */
  quantity: (value: number, options?: QuantityFormatOptions) => string;
}

export function createFormat(language: Language, catalog: Catalog, timeZone: string = SHOP_TIME_ZONE): Format {
  return {
    ...createDateFormat(language, catalog, timeZone),
    number: (value, options) => formatNumber(value, language, options),
    percent: (fraction, options) => formatPercent(fraction, language, options),
    quantity: (value, options) => formatQuantity(value, language, options),
  };
}
