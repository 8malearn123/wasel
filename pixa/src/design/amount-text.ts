import { NUM_PAD_MAX, parseAmount } from './num-pad-math';

/**
 * An amount typed into a <MoneyInput>, as the form reads it: nothing yet, an
 * amount in halalas, text that is no amount («12.345», «سعر»), or an amount over the
 * limit of one amount (100,000 ر.س, contracts 1.7).
 */
export type AmountReading =
  | { kind: 'empty' }
  | { kind: 'amount'; halalas: number }
  | { kind: 'invalid' }
  | { kind: 'over'; max: number };

/**
 * Reads what a person typed: riyals, with up to two decimals after «.» or
 * «٫», in Latin or Arabic digits, with or without separators. «3499»,
 * «3,499.50» and «٣٤٩٩٫٥» all read; the amount never passes through a float.
 */
export function readAmount(text: string, max: number = NUM_PAD_MAX): AmountReading {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'empty' };
  const halalas = parseAmount(trimmed, 'halalas');
  if (halalas === null) return { kind: 'invalid' };
  if (halalas > max) return { kind: 'over', max };
  return { kind: 'amount', halalas };
}

/**
 * An amount as a field shows it for editing: whole riyals as they are
 * («3499»), halalas after a point («3499.50»). No separators, so the text
 * reads back as it was.
 */
export function amountText(halalas: number): string {
  const whole = Math.trunc(Math.abs(halalas));
  const cents = whole % 100;
  const riyals = (whole - cents) / 100;
  const sign = halalas < 0 && whole > 0 ? '-' : '';
  return cents === 0 ? `${sign}${riyals}` : `${sign}${riyals}.${String(cents).padStart(2, '0')}`;
}
