/**
 * PIXA's languages (plan 2.6): the Arabic catalog and its English twin, t(),
 * and the number and date formatters. Import from '@/i18n', not from its
 * files. How to use it: ./README.md.
 */

// Setup and switching
export { I18nProvider, type I18nProviderProps } from './provider';
export { useFormat, useI18n, useT, type I18n } from './context';
export { getLanguage, readStoredLanguage, restoreLanguage, setLanguage } from './store';
export { applyDocumentLanguage } from './document';
export { DEFAULT_LANGUAGE, DIRECTIONS, isLanguage, LANGUAGES, type Direction, type Language } from './languages';
export { LOCALES, SHOP_TIME_ZONE } from './locale';

// Messages
export { createTranslator } from './translate';
// A catalog other than the screen's: a receipt prints in the shop's languages, whatever the member reads.
export { loadCatalog, loadedCatalog } from './catalogs';
export { errorText, type ErrorText } from './errors';
export type { Catalog, KeyWithoutParams, MessageKey, MessageParams, ParamValue, Translate } from './types';

// Formatting
export { createFormat, type Format } from './format';
export { businessDayOf, type DateFormatOptions, type DateValue, type Instant } from './format-date';
export {
  formatNumber,
  formatPercent,
  formatQuantity,
  type NumberFormatOptions,
  type PercentFormatOptions,
  type QuantityFormatOptions,
} from './format-number';
export { isolateLtr, isolateText } from './bidi';
