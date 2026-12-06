import { LOCALE } from './locale';

/**
 * Money is always an integer number of halalas (1 riyal = 100 halalas), from
 * the database to the screen. Only this file turns it into text.
 */

/**
 * - `auto`: halalas only when there are some («6,346» and «827.74»).
 * - `always`: always two decimals («6,346.00»), for columns that must line up.
 * - `never`: whole riyals, rounded half away from zero («18,420»), for summaries.
 */
export type MoneyDecimals = 'auto' | 'always' | 'never';

/** U+2212, the real minus sign: as wide as the digits and never broken from them. */
export const MINUS = '−';

const integerFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0, useGrouping: true });

const decimalSeparator =
  new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1 }).formatToParts(1.5).find((part) => part.type === 'decimal')
    ?.value ?? '.';

/**
 * A whole number of halalas. Non-integers (a bug upstream, e.g. VAT not yet
 * rounded) are rounded half away from zero to the nearest halala.
 */
export function toHalalas(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError(`Money: not a finite amount of halalas: ${amount}`);
  const rounded = Math.sign(amount) * Math.round(Math.abs(amount));
  return rounded === 0 ? 0 : rounded; // no -0
}

export interface FormattedMoney {
  /** The digits with separators and, when negative, the minus sign: «−1,234.50». */
  text: string;
  negative: boolean;
}

/**
 * Formats halalas as riyals, e.g. 634600 → «6,346», -10000 → «−100»,
 * 82774 → «827.74». The Riyal sign is not part of the text (see <Money>).
 */
export function formatMoney(halalas: number, decimals: MoneyDecimals = 'auto'): FormattedMoney {
  const whole = toHalalas(halalas);
  const magnitude = Math.abs(whole);
  const cents = magnitude % 100;
  let riyals = (magnitude - cents) / 100; // exact: magnitude - cents is a multiple of 100

  let text: string;
  if (decimals === 'never' || (decimals === 'auto' && cents === 0)) {
    if (decimals === 'never' && cents >= 50) riyals += 1;
    text = integerFormat.format(riyals);
  } else {
    text = `${integerFormat.format(riyals)}${decimalSeparator}${String(cents).padStart(2, '0')}`;
  }

  // A zero on screen is never negative: −0.40 rounded to whole riyals shows «0».
  const negative = whole < 0 && /[1-9]/.test(text);
  return { text: negative ? `${MINUS}${text}` : text, negative };
}
