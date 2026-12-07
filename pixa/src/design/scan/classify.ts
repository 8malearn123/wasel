import { toAsciiDigits } from '../digits';
import { imeiDigits, isValidImei } from '../format-imei';

/**
 * What a scan (or a code typed and ended with Enter) turned out to be:
 *
 * - `imei`: 15 digits whose last is their Luhn check digit.
 * - `imei_invalid`: 15 digits whose check digit is wrong. No barcode PIXA
 *   reads has 15 digits, so it is an IMEI with a digit misread or mistyped.
 * - `barcode`: an EAN-13 or a UPC-A, its check digit right.
 * - `text`: anything else (a SKU, a serial number, a name), trimmed.
 *
 * `value` is what to look up: digits in ASCII, an IMEI without its spaces.
 */
export type ScanResult =
  | { kind: 'imei'; value: string }
  | { kind: 'imei_invalid'; value: string }
  | { kind: 'barcode'; value: string; format: 'ean13' | 'upca' }
  | { kind: 'text'; value: string };

/** Where a scan came from. `camera` is for the camera reader to come (plan 2.4). */
export type ScanSource = 'scanner' | 'keyboard' | 'camera';

export interface ScanEvent {
  result: ScanResult;
  source: ScanSource;
}

/**
 * The GS1 check digit (EAN-13, UPC-A, EAN-8): from the right, the digits
 * before it weigh 3, 1, 3, 1… and the check digit brings the sum to a
 * multiple of 10.
 */
export function hasGtinCheckDigit(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits)) return false;
  let sum = 0;
  for (let index = digits.length - 2, weight = 3; index >= 0; index -= 1, weight = 4 - weight) {
    sum += Number(digits[index]) * weight;
  }
  return (10 - (sum % 10)) % 10 === Number(digits.at(-1));
}

/** Digits, maybe in groups: an IMEI typed as printed, «35 209312 418225 3». */
const GROUPED_DIGITS = /^\d[\d -]*$/;

export function classifyScan(raw: string): ScanResult {
  const text = toAsciiDigits(raw).trim();
  const digits = GROUPED_DIGITS.test(text) ? imeiDigits(text) : '';
  if (digits.length === 15) return { kind: isValidImei(digits) ? 'imei' : 'imei_invalid', value: digits };
  if (digits.length === 13 && hasGtinCheckDigit(digits)) return { kind: 'barcode', value: digits, format: 'ean13' };
  if (digits.length === 12 && hasGtinCheckDigit(digits)) return { kind: 'barcode', value: digits, format: 'upca' };
  return { kind: 'text', value: text };
}
