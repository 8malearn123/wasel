import { describe, expect, it } from 'vitest';
import { classifyScan, hasGtinCheckDigit } from './classify';
import { charFromKey } from './key-code';
import { createWedgeDetector, type WedgeKey, type WedgeOptions } from './wedge';

/** The keys a US-layout scanner sends for `text`: each character's physical key. */
function keysOf(text: string): { code: string; shiftKey: boolean }[] {
  return [...text].map((char) => {
    if (/\d/.test(char)) return { code: `Digit${char}`, shiftKey: false };
    if (/[a-z]/i.test(char)) return { code: `Key${char.toUpperCase()}`, shiftKey: char !== char.toLowerCase() };
    if (char === '-') return { code: 'Minus', shiftKey: false };
    throw new Error(`no key for ${char}`);
  });
}

/** Arabic (Mac) layout: what the same keys type there. */
const arabicMac: Readonly<Record<string, string>> = {
  ...Object.fromEntries([...'0123456789'].map((digit) => [`Digit${digit}`, String.fromCharCode(0x0660 + Number(digit))])),
  KeyF: 'ب',
  KeyL: 'م',
  KeyX: 'ء',
  KeyK: 'ن',
  Minus: '-',
};

/** A burst: `text` typed `gapMs` apart from `startAt`, then the end key. */
function burst(text: string, { gapMs = 8, startAt = 1_000, layout = 'us', end = 'Enter' } = {}): WedgeKey[] {
  const keys = keysOf(text).map(({ code, shiftKey }, index) => ({
    code,
    shiftKey,
    key: layout === 'arabic' ? (arabicMac[code] ?? '?') : ([...text][index] ?? ''),
    timeStamp: startAt + index * gapMs,
  }));
  return [...keys, { code: end, key: end, shiftKey: false, timeStamp: startAt + keys.length * gapMs }];
}

function run(keys: readonly WedgeKey[], options?: WedgeOptions) {
  const detector = createWedgeDetector(options);
  return keys.map((key) => detector.push(key)).at(-1);
}

describe('charFromKey', () => {
  it('rebuilds digits and letters from the physical key, whatever the layout', () => {
    expect(charFromKey({ code: 'Digit3', key: '٣', shiftKey: false })).toBe('3');
    expect(charFromKey({ code: 'Numpad7', key: '7', shiftKey: false })).toBe('7');
    expect(charFromKey({ code: 'KeyA', key: 'ش', shiftKey: true })).toBe('A');
    expect(charFromKey({ code: 'KeyA', key: 'ش', shiftKey: false })).toBe('a');
  });

  it('reads punctuation as the US layout has it', () => {
    expect(charFromKey({ code: 'Minus', key: '-', shiftKey: false })).toBe('-');
    expect(charFromKey({ code: 'Slash', key: 'ظ', shiftKey: false })).toBe('/');
    expect(charFromKey({ code: 'Digit1', key: '!', shiftKey: true })).toBe('!');
  });

  it('falls back on the key itself, digits in ASCII, when the code says nothing', () => {
    expect(charFromKey({ code: '', key: '٧', shiftKey: false })).toBe('7');
    expect(charFromKey({ code: 'IntlRo', key: 'x', shiftKey: false })).toBe('x');
  });

  it('gives nothing for keys that type nothing', () => {
    expect(charFromKey({ code: 'ShiftLeft', key: 'Shift', shiftKey: true })).toBeNull();
    expect(charFromKey({ code: 'ArrowLeft', key: 'ArrowLeft', shiftKey: false })).toBeNull();
    expect(charFromKey({ code: '', key: 'Unidentified', shiftKey: false })).toBeNull();
  });
});

describe('the wedge detector', () => {
  it('hears a scanner: a fast burst ended by Enter', () => {
    expect(run(burst('352093124182253'))).toEqual({ type: 'scan', text: '352093124182253' });
  });

  it('ends a scan on Tab too, the other usual suffix', () => {
    expect(run(burst('4006381333931', { end: 'Tab' }))).toEqual({ type: 'scan', text: '4006381333931' });
  });

  it('rebuilds the scan from the keys’ codes on an Arabic layout', () => {
    expect(run(burst('352093124182253', { layout: 'arabic' }))).toEqual({ type: 'scan', text: '352093124182253' });
    expect(run(burst('F2LXK-10', { layout: 'arabic' }))).toEqual({ type: 'scan', text: 'F2LXK-10' });
  });

  it('leaves a person’s typing alone, however short the code', () => {
    expect(run(burst('352093124182253', { gapMs: 120 }))).toEqual({ type: 'none' });
    expect(run(burst('12345678', { gapMs: 70 }))).toEqual({ type: 'none' });
  });

  it('needs the fewest characters a scan has', () => {
    expect(run(burst('12345'))).toEqual({ type: 'none' });
    expect(run(burst('123456'))).toMatchObject({ type: 'scan' });
    expect(run(burst('1234'), { minLength: 4 })).toMatchObject({ type: 'scan' });
  });

  it('takes its thresholds from the options', () => {
    const slowScanner = burst('4006381333931', { gapMs: 60 });
    expect(run(slowScanner)).toEqual({ type: 'none' });
    expect(run(slowScanner, { maxAverageGapMs: 70 })).toMatchObject({ type: 'scan' });
    expect(run(burst('4006381333931'), { endKeys: ['Tab'] })).toEqual({ type: 'none' });
  });

  it('keeps the default of an option passed as undefined', () => {
    const unset = { minLength: undefined, maxAverageGapMs: undefined, maxGapMs: undefined, endKeys: undefined };
    expect(run(burst('4006381333931'), unset)).toMatchObject({ type: 'scan' });
  });

  it('starts over after a pause: what came before was typed', () => {
    const typed = burst('99', { gapMs: 200, startAt: 0 }).slice(0, -1);
    const scanned = burst('4006381333931', { startAt: 1_000 });
    expect(run([...typed, ...scanned])).toEqual({ type: 'scan', text: '4006381333931' });
  });

  it('does not count Shift, which a scanner holds for capitals', () => {
    const keys = burst('AB1234');
    const withShift = keys.flatMap((key) =>
      key.shiftKey ? [{ code: 'ShiftLeft', key: 'Shift', shiftKey: true, timeStamp: key.timeStamp - 1 }, key] : [key],
    );
    expect(run(withShift)).toEqual({ type: 'scan', text: 'AB1234' });
  });

  it('drops a burst broken by a shortcut, a held key or an input method', () => {
    for (const interruption of [{ ctrlKey: true }, { metaKey: true }, { repeat: true }, { isComposing: true }]) {
      const keys = burst('4006381333931');
      keys.splice(10, 0, { code: 'KeyV', key: 'v', shiftKey: false, timeStamp: 1_079, ...interruption });
      expect(run(keys)).toEqual({ type: 'none' });
    }
  });

  it('drops a burst broken by a key that types nothing', () => {
    const keys = burst('4006381333931');
    keys.splice(10, 0, { code: 'ArrowLeft', key: 'ArrowLeft', shiftKey: false, timeStamp: 1_079 });
    expect(run(keys)).toEqual({ type: 'none' });
  });

  it('is ready for the next scan after one', () => {
    const detector = createWedgeDetector();
    const first = burst('4006381333931', { startAt: 0 });
    const second = burst('352093124182253', { startAt: 2_000 });
    expect([...first, ...second].map((key) => detector.push(key)).filter((step) => step.type === 'scan')).toEqual([
      { type: 'scan', text: '4006381333931' },
      { type: 'scan', text: '352093124182253' },
    ]);
  });
});

describe('hasGtinCheckDigit', () => {
  it('accepts EAN-13 and UPC-A codes whose check digit is right', () => {
    expect(hasGtinCheckDigit('4006381333931')).toBe(true);
    expect(hasGtinCheckDigit('6281000000007')).toBe(true);
    expect(hasGtinCheckDigit('036000291452')).toBe(true);
  });

  it('refuses a wrong check digit, and what is not digits', () => {
    expect(hasGtinCheckDigit('4006381333932')).toBe(false);
    expect(hasGtinCheckDigit('036000291453')).toBe(false);
    expect(hasGtinCheckDigit('40063813339a1')).toBe(false);
    expect(hasGtinCheckDigit('')).toBe(false);
  });
});

describe('classifyScan', () => {
  it('knows an IMEI by its 15 digits and its Luhn check digit', () => {
    expect(classifyScan('352093124182253')).toEqual({ kind: 'imei', value: '352093124182253' });
  });

  it('flags 15 digits whose check digit is wrong: an IMEI misread or mistyped', () => {
    expect(classifyScan('352093124182254')).toEqual({ kind: 'imei_invalid', value: '352093124182254' });
  });

  it('reads an IMEI typed as printed, in groups, and in Arabic-Indic digits', () => {
    expect(classifyScan(' 35 209312 418225 3 ')).toEqual({ kind: 'imei', value: '352093124182253' });
    expect(classifyScan('٣٥٢٠٩٣١٢٤١٨٢٢٥٣')).toEqual({ kind: 'imei', value: '352093124182253' });
  });

  it('knows an EAN-13 and a UPC-A barcode by their check digits', () => {
    expect(classifyScan('4006381333931')).toEqual({ kind: 'barcode', value: '4006381333931', format: 'ean13' });
    expect(classifyScan('036000291452')).toEqual({ kind: 'barcode', value: '036000291452', format: 'upca' });
  });

  it('takes anything else as text to search: a SKU, a serial number, a name', () => {
    expect(classifyScan('4006381333932')).toEqual({ kind: 'text', value: '4006381333932' });
    expect(classifyScan('F2LXK-10')).toEqual({ kind: 'text', value: 'F2LXK-10' });
    expect(classifyScan('  كفر MagSafe ')).toEqual({ kind: 'text', value: 'كفر MagSafe' });
    expect(classifyScan('3520931241822501')).toEqual({ kind: 'text', value: '3520931241822501' });
  });
});
