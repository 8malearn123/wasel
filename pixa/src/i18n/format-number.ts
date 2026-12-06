import { MINUS } from '@/design/format-money';
import { isolateLtr } from './bidi';
import type { Language } from './languages';
import { LOCALES } from './locale';

/**
 * Plain numbers, percentages and quantities, in Latin digits with «,» and «.»
 * in both languages. Money is not here: only formatMoney and <Money> turn
 * halalas into text (src/design/format-money.ts).
 *
 * The same rules as money:
 * - A negative number takes the real minus sign, U+2212.
 * - A signed number is a left-to-right isolate, so the sign stays on the
 *   digits' left inside Arabic text: «−3».
 * - A zero on screen never has a sign.
 *
 * And for percentages: «12%» with the ASCII sign, never «12٪» (U+066A, the
 * form made for Arabic-Indic digits, which Intl gives in ar-SA), and always
 * isolated, so the sign sits on the right of the digits in both languages.
 */

export interface NumberFormatOptions {
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  /** `always` also shows a plus («+3»), for changes and differences. Zero never has a sign. */
  sign?: 'auto' | 'always';
}

export type PercentFormatOptions = NumberFormatOptions;

export interface QuantityFormatOptions {
  sign?: 'auto' | 'always';
}

const formats = new Map<string, Intl.NumberFormat>();

function numberFormat(language: Language, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${language} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(LOCALES[language], { numberingSystem: 'latn', ...options });
    formats.set(key, format);
  }
  return format;
}

function assertFinite(value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`PIXA numbers: not a finite number: ${value}`);
}

/**
 * Intl gives the digits and separators; PIXA places the signs itself, so the
 * text is the same in every browser: Arabic's LRM marks and «٪» are dropped,
 * and a percentage always ends in «%» with nothing between.
 */
function render(parts: Intl.NumberFormatPart[], percent: boolean): string {
  let sign = '';
  let digits = '';
  for (const { type, value } of parts) {
    if (type === 'minusSign') sign = MINUS;
    else if (type === 'plusSign') sign = '+';
    else if (type === 'integer' || type === 'group' || type === 'decimal' || type === 'fraction') digits += value;
  }
  // −0, and −0.001 shown without decimals: «0», never «−0».
  if (!/[1-9]/.test(digits)) sign = '';
  const text = `${sign}${digits}${percent ? '%' : ''}`;
  return sign !== '' || percent ? isolateLtr(text) : text;
}

function signDisplay(sign: NumberFormatOptions['sign']): Intl.NumberFormatOptions['signDisplay'] {
  return sign === 'always' ? 'exceptZero' : 'auto';
}

/** A number: 1234.5 → «1,234.5»; −3 → «−3». Up to 3 decimals unless told otherwise. */
export function formatNumber(value: number, language: Language, options: NumberFormatOptions = {}): string {
  assertFinite(value);
  const { minimumFractionDigits, maximumFractionDigits, sign } = options;
  return render(
    numberFormat(language, {
      minimumFractionDigits,
      maximumFractionDigits,
      signDisplay: signDisplay(sign),
    }).formatToParts(value),
    false,
  );
}

/**
 * A share as a percentage: 0.15 → «15%», −0.125 → «−12.5%». One decimal at
 * most unless told otherwise. Rates from the database are basis points:
 * `format.percent(rate_bp / 10_000)`.
 */
export function formatPercent(fraction: number, language: Language, options: PercentFormatOptions = {}): string {
  assertFinite(fraction);
  const { minimumFractionDigits, maximumFractionDigits = 1, sign } = options;
  return render(
    numberFormat(language, {
      style: 'percent',
      minimumFractionDigits,
      maximumFractionDigits: Math.max(maximumFractionDigits, minimumFractionDigits ?? 0),
      signDisplay: signDisplay(sign),
    }).formatToParts(fraction),
    true,
  );
}

/** A count of pieces, as a whole number: 1250 → «1,250». With `sign: 'always'`: «+3», «−2». */
export function formatQuantity(value: number, language: Language, options: QuantityFormatOptions = {}): string {
  assertFinite(value);
  return render(
    numberFormat(language, { maximumFractionDigits: 0, signDisplay: signDisplay(options.sign) }).formatToParts(value),
    false,
  );
}
