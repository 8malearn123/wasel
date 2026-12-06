import { describe, expect, it } from 'vitest';
import { formatMoney, MINUS, toHalalas, type MoneyDecimals } from './format-money';

function text(halalas: number, decimals?: MoneyDecimals): string {
  return formatMoney(halalas, decimals).text;
}

describe('formatMoney', () => {
  it.each([
    [0, '0'],
    [5, '0.05'],
    [100, '1'],
    [82774, '827.74'],
    [634600, '6,346'],
    [1842000, '18,420'],
    [123456789, '1,234,567.89'],
  ])('shows %i halalas as %s riyals', (halalas, expected) => {
    expect(text(halalas)).toBe(expected);
  });

  it('writes Latin digits and separators, never Arabic-Indic ones', () => {
    for (const halalas of [5, 82774, 123456789, -634600]) {
      expect(text(halalas)).toMatch(/^−?[0-9,.]+$/);
    }
  });

  describe('negative amounts', () => {
    it('use the real minus sign, U+2212', () => {
      expect(MINUS).toBe('−');
      expect(formatMoney(-10000)).toEqual({ text: '−100', negative: true });
      expect(text(-82774)).toBe('−827.74');
    });

    it('never show a negative zero', () => {
      expect(formatMoney(-0)).toEqual({ text: '0', negative: false });
      expect(formatMoney(-40, 'never')).toEqual({ text: '0', negative: false });
    });
  });

  describe('decimals', () => {
    it('auto: halalas only when there are some', () => {
      expect(text(634600, 'auto')).toBe('6,346');
      expect(text(634650, 'auto')).toBe('6,346.50');
    });

    it('always: two decimals, for columns that line up', () => {
      expect(text(634600, 'always')).toBe('6,346.00');
      expect(text(5, 'always')).toBe('0.05');
      expect(text(-10000, 'always')).toBe('−100.00');
    });

    it('never: whole riyals, rounded half away from zero', () => {
      expect(text(82749, 'never')).toBe('827');
      expect(text(82750, 'never')).toBe('828');
      expect(text(-82750, 'never')).toBe('−828');
      expect(text(99950, 'never')).toBe('1,000');
    });
  });
});

describe('toHalalas', () => {
  it('keeps whole halalas', () => {
    expect(toHalalas(634600)).toBe(634600);
  });

  it('rounds a fraction of a halala half away from zero', () => {
    expect(toHalalas(100.5)).toBe(101);
    expect(toHalalas(-100.5)).toBe(-101);
    expect(toHalalas(100.4)).toBe(100);
    expect(Object.is(toHalalas(-0.4), 0)).toBe(true);
  });

  it('refuses what is not an amount', () => {
    expect(() => toHalalas(Number.NaN)).toThrow(RangeError);
    expect(() => toHalalas(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
