import { describe, expect, it } from 'vitest';
import { isDigits, toAsciiDigits } from './digits';

const arabicIndic = String.fromCharCode(...Array.from({ length: 10 }, (_, digit) => 0x0660 + digit));
const persian = String.fromCharCode(...Array.from({ length: 10 }, (_, digit) => 0x06f0 + digit));

describe('toAsciiDigits', () => {
  it('turns Arabic-Indic digits (U+0660–0669) into 0–9', () => {
    expect(toAsciiDigits(arabicIndic)).toBe('0123456789');
  });

  it('turns Persian digits (U+06F0–06F9) into 0–9', () => {
    expect(toAsciiDigits(persian)).toBe('0123456789');
  });

  it('leaves Latin digits, letters and separators as they are', () => {
    expect(toAsciiDigits(`فاتورة ${arabicIndic.slice(1, 4)}-45 IMEI`)).toBe('فاتورة 123-45 IMEI');
  });

  it('handles a number typed in both kinds at once', () => {
    expect(toAsciiDigits(`${arabicIndic[3]}5${persian[2]}`)).toBe('352');
  });
});

describe('isDigits', () => {
  it.each([
    ['352093124182253', true],
    ['', false],
    ['35 2093', false],
    ['١٢٣', false],
  ])('%s → %s', (text, expected) => {
    expect(isDigits(text)).toBe(expected);
  });
});
