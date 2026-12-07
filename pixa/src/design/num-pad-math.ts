import { toAsciiDigits } from './digits';

/**
 * NumPad's arithmetic, on integer halalas only: every division below is of a
 * multiple, so it leaves no fraction, and no amount ever passes through a
 * float.
 */

/**
 * - `halalas`: riyals with halalas, as on a till: digits shift in from the
 *   right, so 1, 2, 5, 0 is 12.50.
 * - `riyals`: whole riyals: 1, 2, 5 is 125.
 */
export type NumPadMode = 'halalas' | 'riyals';

export type NumPadDigit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type NumPadKey = NumPadDigit | '00' | 'backspace' | 'clear';

/** The most the pad takes: 100,000 ر.س, the limit for one amount typed in (contracts 1.7). */
export const NUM_PAD_MAX = 10_000_000;

/** What one typed digit is worth, in halalas. */
function unitOf(mode: NumPadMode): number {
  return mode === 'riyals' ? 100 : 1;
}

/** The whole number of `unit`s in `amount`: 12,550 halalas is 125 riyals. */
function wholeUnits(amount: number, unit: number): number {
  return (amount - (amount % unit)) / unit;
}

/** A non-negative whole number of halalas, or 0. */
function sane(amount: number): number {
  return Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
}

/**
 * The amount after one key. A key that would pass `max` changes nothing, so
 * an extra zero cannot turn 500 into 5,000.
 */
export function pressKey(amount: number, key: NumPadKey, mode: NumPadMode, max: number = NUM_PAD_MAX): number {
  if (key === 'clear') return 0;
  const unit = unitOf(mode);
  const typed = wholeUnits(sane(amount), unit);
  if (key === 'backspace') return wholeUnits(typed, 10) * unit;
  const next = key === '00' ? typed * 100 * unit : (typed * 10 + Number(key)) * unit;
  return next > max ? sane(amount) : next;
}

/** Group separators a pasted amount may carry: the comma, the Arabic one (U+066C) and spaces. */
const GROUPING = /[,٬\s]/g;

/** Riyals, then up to two digits of halalas after a point or the Arabic decimal separator (U+066B). */
const AMOUNT = /^(\d{1,12})(?:[.٫](\d{1,2}))?$/;

/**
 * An amount pasted or typed as text, in halalas: «87.25», «1,234.50» and
 * «٨٧٫٢٥» are 8725 and 123450. Null when it is not an amount, or has halalas
 * in riyals mode, so the field keeps what it had rather than guess.
 */
export function parseAmount(text: string, mode: NumPadMode): number | null {
  const match = AMOUNT.exec(toAsciiDigits(text).replace(GROUPING, ''));
  if (!match) return null;
  const [, riyals = '0', fraction = ''] = match;
  const amount = Number(riyals) * 100 + Number(fraction.padEnd(2, '0'));
  return amount % unitOf(mode) === 0 ? amount : null;
}

/** Round amounts a customer pays with, in halalas: the next 1, 5, 10, 50, 100 and 500 ر.س. */
const ROUND_UP_TO = [100, 500, 1_000, 5_000, 10_000, 50_000] as const;

/**
 * Amounts a customer is likely to hand over for `due`: the exact amount, then
 * the next round amounts above it, without repeats, at most `count` in all.
 * 87.25 gives 87.25, 88, 90 and 100; 1,234.50 gives 1,234.50, 1,235, 1,240
 * and 1,250.
 */
export function quickAmounts(due: number, count = 4, max: number = NUM_PAD_MAX): number[] {
  if (!Number.isSafeInteger(due) || due <= 0 || due > max) return [];
  const amounts = [due];
  for (const step of ROUND_UP_TO) {
    const remainder = due % step;
    if (remainder === 0) continue;
    const roundedUp = due + (step - remainder);
    if (roundedUp <= max && !amounts.includes(roundedUp)) amounts.push(roundedUp);
  }
  return amounts.slice(0, count);
}
