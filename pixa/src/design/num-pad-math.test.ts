import { describe, expect, it } from 'vitest';
import { NUM_PAD_MAX, parseAmount, pressKey, quickAmounts, type NumPadKey, type NumPadMode } from './num-pad-math';

/** The amount after pressing `keys` in turn, from zero. */
function type(keys: readonly NumPadKey[], mode: NumPadMode, max?: number): number {
  return keys.reduce((amount, key) => pressKey(amount, key, mode, max), 0);
}

const digits = (text: string) => [...text] as NumPadKey[];

describe('pressKey in halalas mode', () => {
  it('shifts digits in from the right, as on a till: 1, 2, 5, 0 is 12.50', () => {
    expect(type(digits('1'), 'halalas')).toBe(1);
    expect(type(digits('12'), 'halalas')).toBe(12);
    expect(type(digits('125'), 'halalas')).toBe(125);
    expect(type(digits('1250'), 'halalas')).toBe(1250);
  });

  it('«00» adds two zeros at once: 1, 2, 00 is 12.00', () => {
    expect(type(['1', '2', '00'], 'halalas')).toBe(1200);
    expect(type(['00'], 'halalas')).toBe(0);
  });

  it('backspace drops the last digit, and clear goes back to zero', () => {
    expect(pressKey(1250, 'backspace', 'halalas')).toBe(125);
    expect(pressKey(7, 'backspace', 'halalas')).toBe(0);
    expect(pressKey(0, 'backspace', 'halalas')).toBe(0);
    expect(pressKey(1250, 'clear', 'halalas')).toBe(0);
  });

  it('leading zeros change nothing', () => {
    expect(type(digits('0005'), 'halalas')).toBe(5);
  });
});

describe('pressKey in riyals mode', () => {
  it('types whole riyals: 1, 2, 5 is 125 riyals, 12,500 halalas', () => {
    expect(type(digits('125'), 'riyals')).toBe(12_500);
    expect(type(['5', '00'], 'riyals')).toBe(50_000);
  });

  it('backspace drops the last digit of the riyals', () => {
    expect(pressKey(12_500, 'backspace', 'riyals')).toBe(1_200);
  });

  it('drops halalas it was given, as it shows whole riyals only', () => {
    expect(pressKey(8_725, '0', 'riyals')).toBe(87_000);
    expect(pressKey(8_725, 'backspace', 'riyals')).toBe(800);
  });
});

describe('the limit', () => {
  it('is 100,000 riyals by default, the most one amount may be (contracts 1.7)', () => {
    expect(NUM_PAD_MAX).toBe(10_000_000);
    expect(type(digits('100000'), 'riyals')).toBe(NUM_PAD_MAX);
    expect(type(digits('10000000'), 'halalas')).toBe(NUM_PAD_MAX);
  });

  it('ignores a key that would pass it, so one zero too many cannot multiply the amount', () => {
    expect(pressKey(NUM_PAD_MAX, '0', 'riyals')).toBe(NUM_PAD_MAX);
    expect(pressKey(2_000_000, '00', 'riyals')).toBe(2_000_000);
    expect(pressKey(500, '0', 'riyals', 1_000)).toBe(500);
    expect(pressKey(500, '1', 'halalas', 1_000)).toBe(500);
  });

  it('still lets backspace and clear bring an amount down', () => {
    expect(pressKey(NUM_PAD_MAX, 'backspace', 'halalas')).toBe(1_000_000);
    expect(pressKey(NUM_PAD_MAX, 'clear', 'halalas')).toBe(0);
  });
});

describe('integers only', () => {
  it('never returns a fraction, whatever it is given', () => {
    for (const amount of [0, 1, 99, 101, 8_725, 123_456, NUM_PAD_MAX]) {
      for (const key of [...digits('0123456789'), '00', 'backspace', 'clear'] as NumPadKey[]) {
        for (const mode of ['halalas', 'riyals'] as const) {
          expect(Number.isInteger(pressKey(amount, key, mode))).toBe(true);
        }
      }
    }
  });

  it('treats an amount that is not a whole number of halalas as zero', () => {
    expect(pressKey(12.5, '1', 'halalas')).toBe(1);
    expect(pressKey(Number.NaN, '1', 'halalas')).toBe(1);
    expect(pressKey(-300, '1', 'halalas')).toBe(1);
  });
});

describe('parseAmount', () => {
  it('reads a pasted amount with halalas', () => {
    expect(parseAmount('87.25', 'halalas')).toBe(8_725);
    expect(parseAmount('87.5', 'halalas')).toBe(8_750);
    expect(parseAmount('87', 'halalas')).toBe(8_700);
    expect(parseAmount(' 1,234.50 ', 'halalas')).toBe(123_450);
  });

  it('reads Arabic-Indic digits and separators', () => {
    expect(parseAmount('٨٧٫٢٥', 'halalas')).toBe(8_725);
    expect(parseAmount('١٬٢٣٤', 'halalas')).toBe(123_400);
  });

  it('takes whole riyals only in riyals mode', () => {
    expect(parseAmount('125', 'riyals')).toBe(12_500);
    expect(parseAmount('125.00', 'riyals')).toBe(12_500);
    expect(parseAmount('87.25', 'riyals')).toBeNull();
  });

  it('refuses what is not an amount', () => {
    for (const text of ['', 'abc', '12.345', '-5', '1.2.3', '87.', '12 ﷼', '1e5']) {
      expect(parseAmount(text, 'halalas')).toBeNull();
    }
  });
});

describe('quickAmounts', () => {
  it('offers the exact amount first, then the next round amounts', () => {
    expect(quickAmounts(8_725)).toEqual([8_725, 8_800, 9_000, 10_000]);
    expect(quickAmounts(123_450)).toEqual([123_450, 123_500, 124_000, 125_000]);
  });

  it('skips an amount already offered', () => {
    // 8.50 rounds up to 9 by the riyal and to 10 by both 5 and 10.
    expect(quickAmounts(850)).toEqual([850, 900, 1_000, 5_000]);
  });

  it('offers fewer when the amount is already round', () => {
    expect(quickAmounts(10_000)).toEqual([10_000, 50_000]);
    expect(quickAmounts(50_000)).toEqual([50_000]);
  });

  it('takes how many to offer', () => {
    expect(quickAmounts(8_725, 2)).toEqual([8_725, 8_800]);
  });

  it('offers nothing above the limit, and nothing for no amount', () => {
    expect(quickAmounts(9_999_950)).toEqual([9_999_950, NUM_PAD_MAX]);
    expect(quickAmounts(0)).toEqual([]);
    expect(quickAmounts(-500)).toEqual([]);
    expect(quickAmounts(12.5)).toEqual([]);
    expect(quickAmounts(NUM_PAD_MAX + 1)).toEqual([]);
  });

  it('gives integers only', () => {
    for (const due of [1, 99, 8_725, 123_456, 9_999_999]) {
      expect(quickAmounts(due).every(Number.isInteger)).toBe(true);
    }
  });
});
