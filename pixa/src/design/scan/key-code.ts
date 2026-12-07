import { toAsciiDigits } from '../digits';

/** What a key event carries that a scan is rebuilt from. */
export interface KeyStroke {
  /** The physical key, whatever the layout: `KeyA`, `Digit3`, `Numpad3`. */
  code: string;
  /** What the layout made of it: «ش» for KeyA on an Arabic layout. */
  key: string;
  shiftKey: boolean;
}

/** The US layout's punctuation, by physical key: unshifted, then shifted. */
const US_SYMBOLS: Readonly<Record<string, readonly [string, string]>> = {
  Minus: ['-', '_'],
  Equal: ['=', '+'],
  BracketLeft: ['[', '{'],
  BracketRight: [']', '}'],
  Backslash: ['\\', '|'],
  Semicolon: [';', ':'],
  Quote: ["'", '"'],
  Backquote: ['`', '~'],
  Comma: [',', '<'],
  Period: ['.', '>'],
  Slash: ['/', '?'],
  Space: [' ', ' '],
  NumpadAdd: ['+', '+'],
  NumpadSubtract: ['-', '-'],
  NumpadMultiply: ['*', '*'],
  NumpadDivide: ['/', '/'],
  NumpadDecimal: ['.', '.'],
};

/** Shift and a digit key on the US layout: Shift+Digit1 is «!». */
const US_SHIFTED_DIGITS = ')!@#$%^&*(';

/**
 * The character a key stands for on the US layout, which is how scanners
 * type. On an Arabic layout the same keys arrive as Arabic letters (KeyA as
 * «ش») and, on a Mac, as Arabic-Indic digits: the physical key says what the
 * scanner meant. A key with no code, or one this map does not know, gives
 * its own character, digits in ASCII. Null for keys that type nothing
 * (Shift, the arrows).
 */
export function charFromKey({ code, key, shiftKey }: KeyStroke): string | null {
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter) return shiftKey ? letter : letter.toLowerCase();
  const digit = /^(Digit|Numpad)(\d)$/.exec(code);
  if (digit) {
    const [, row = '', value = '0'] = digit;
    return shiftKey && row === 'Digit' ? (US_SHIFTED_DIGITS[Number(value)] ?? value) : value;
  }
  const symbol = US_SYMBOLS[code];
  if (symbol) return shiftKey ? symbol[1] : symbol[0];
  return [...key].length === 1 ? toAsciiDigits(key) : null;
}
