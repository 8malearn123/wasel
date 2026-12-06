import type { Direction } from './languages';

/**
 * Unicode's directional isolates (UAX #9). Text between an opener and PDI is
 * laid out on its own and cannot pull its neighbors around: a minus sign stays
 * on the digits' left in Arabic, «(512GB)» keeps its brackets in an Arabic
 * sentence, a phone number keeps its groups in order.
 */
export const LRI = '⁦';
export const FSI = '⁨';
export const PDI = '⁩';

/** Left to right, whatever is around: signed numbers and percentages (as <Money>'s dir="ltr" span). */
export function isolateLtr(text: string): string {
  return `${LRI}${text}${PDI}`;
}

/** Arabic words and spaces only: digits, Latin and punctuation can all move around in Arabic. */
const PLAIN_ARABIC = /^[\p{scx=Arabic}\p{M}\s]*$/u;
/** Letters written right to left: the only thing that can upset an English sentence. */
const RIGHT_TO_LEFT = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}\p{scx=Nko}]/u;

const ISOLATED = /^[⁦-⁨][^]*⁩$/u;

function needsIsolate(value: string, direction: Direction): boolean {
  if (ISOLATED.test(value)) return false;
  return direction === 'rtl' ? !PLAIN_ARABIC.test(value) : RIGHT_TO_LEFT.test(value);
}

/**
 * A text value placed in a sentence of the given direction: a product name
 * («iPhone 15 Pro (256GB)») or a phone number in Arabic, an Arabic name in
 * English. Wrapped in FSI…PDI, which takes the direction of the value's first
 * letter, unless it cannot move: plain Arabic words in Arabic («فهد»), and
 * anything without right-to-left letters in English.
 */
export function isolateText(value: string, direction: Direction): string {
  return needsIsolate(value, direction) ? `${FSI}${value}${PDI}` : value;
}
