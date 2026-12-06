import type { Language } from './languages';

/**
 * One locale per language, used by every Intl formatter in the UI, money
 * included (src/design/locale.ts re-exports the Arabic one).
 *
 * - `ca-gregory`: always the Gregorian calendar. Safari formats ar-SA, and
 *   en-SA too, in the Hijri calendar (islamic-umalqura) unless asked.
 * - `nu-latn`: Latin digits 0–9 everywhere, never ٠–٩ (direction.md).
 * - English is en-SA, English as used in Saudi Arabia. CLDR has no en_SA
 *   data, so engines fill it in differently: Chrome falls back to US English
 *   (month first), Safari to international English (day first). That is why
 *   dates are put together from their parts in the order the catalog gives
 *   (format-date.ts), the same in every browser.
 */
export const LOCALES = {
  ar: 'ar-SA-u-ca-gregory-nu-latn',
  en: 'en-SA-u-ca-gregory-nu-latn',
} as const satisfies Record<Language, string>;

/**
 * The shop's time zone unless the shop sets another (contracts 1.8,
 * `shops.timezone`). Dates and times show in it, and business days are counted
 * in it, whatever the device's own time zone.
 */
export const SHOP_TIME_ZONE = 'Asia/Riyadh';
