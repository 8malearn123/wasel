import { describe, expect, it } from 'vitest';
import { formatMoney, MINUS } from '@/design/format-money';
import { LRI, PDI } from './bidi';
import { formatNumber, formatPercent, formatQuantity } from './format-number';
import { LANGUAGES } from './languages';

/** How a signed number or a percentage comes out: a left-to-right isolate. */
const ltr = (text: string) => `${LRI}${text}${PDI}`;

const ARABIC_DIGITS_OR_MARKS = /[٠-٩۰-۹٪\u200E\u200F\u061C]/;

describe.each(LANGUAGES)('formatNumber (%s)', (language) => {
  it('writes Latin digits with «,» and «.»', () => {
    expect(formatNumber(1234.5, language)).toBe('1,234.5');
    expect(formatNumber(1234567, language)).toBe('1,234,567');
    expect(formatNumber(0.125, language)).toBe('0.125');
    expect(formatNumber(1.23456, language)).toBe('1.235');
    expect(formatNumber(3, language, { minimumFractionDigits: 2 })).toBe('3.00');
  });

  it('gives a negative the real minus sign, as money does, isolated left to right', () => {
    expect(formatNumber(-3, language)).toBe(ltr(`${MINUS}3`));
    expect(formatNumber(-1234.5, language)).toBe(ltr('−1,234.5'));
    // The same sign as <Money>.
    expect(formatMoney(-300).text.startsWith(MINUS)).toBe(true);
  });

  it('never signs a zero', () => {
    expect(formatNumber(0, language)).toBe('0');
    expect(formatNumber(-0, language)).toBe('0');
    expect(formatNumber(-0.0001, language, { maximumFractionDigits: 2 })).toBe('0');
    expect(formatNumber(0, language, { sign: 'always' })).toBe('0');
  });

  it('shows a plus on request, for changes', () => {
    expect(formatNumber(3, language, { sign: 'always' })).toBe(ltr('+3'));
    expect(formatNumber(-3, language, { sign: 'always' })).toBe(ltr('−3'));
  });

  it('never writes Arabic-Indic digits or bidi marks', () => {
    for (const value of [-1234.5, 0.5, 98765]) {
      expect(formatNumber(value, language)).not.toMatch(ARABIC_DIGITS_OR_MARKS);
      expect(formatPercent(value, language)).not.toMatch(ARABIC_DIGITS_OR_MARKS);
    }
  });

  it('refuses what is not a number', () => {
    expect(() => formatNumber(Number.NaN, language)).toThrow(RangeError);
    expect(() => formatPercent(Number.POSITIVE_INFINITY, language)).toThrow(RangeError);
    expect(() => formatQuantity(Number.NEGATIVE_INFINITY, language)).toThrow(RangeError);
  });
});

describe.each(LANGUAGES)('formatPercent (%s)', (language) => {
  it('writes «15%», the ASCII sign right after the digits, isolated', () => {
    expect(formatPercent(0.15, language)).toBe(ltr('15%'));
    expect(formatPercent(0.125, language)).toBe(ltr('12.5%'));
    expect(formatPercent(1, language)).toBe(ltr('100%'));
  });

  it('takes a rate in basis points divided by 10,000', () => {
    expect(formatPercent(1500 / 10_000, language)).toBe(ltr('15%'));
    expect(formatPercent(1525 / 10_000, language, { maximumFractionDigits: 2 })).toBe(ltr('15.25%'));
  });

  it('signs a change', () => {
    expect(formatPercent(-0.125, language)).toBe(ltr('−12.5%'));
    expect(formatPercent(0.025, language, { sign: 'always' })).toBe(ltr('+2.5%'));
    expect(formatPercent(0, language, { sign: 'always' })).toBe(ltr('0%'));
  });
});

describe.each(LANGUAGES)('formatQuantity (%s)', (language) => {
  it('counts whole pieces', () => {
    expect(formatQuantity(1250, language)).toBe('1,250');
    expect(formatQuantity(2.6, language)).toBe('3');
  });

  it('signs a stock movement on request', () => {
    expect(formatQuantity(3, language, { sign: 'always' })).toBe(ltr('+3'));
    expect(formatQuantity(-2, language, { sign: 'always' })).toBe(ltr('−2'));
    expect(formatQuantity(-2, language)).toBe(ltr('−2'));
  });
});
