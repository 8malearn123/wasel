/**
 * Digits as PIXA stores and compares them: 0–9. An Arabic keyboard, a phone
 * set to Arabic, or a scanner on an Arabic layout can produce Arabic-Indic
 * digits (U+0660–0669, «٠١٢٣») or Persian ones (U+06F0–06F9, «۰۱۲۳»). They
 * mean the same numbers, so every place that reads digits from a person or a
 * device turns them into ASCII first.
 */

const ARABIC_INDIC_ZERO = 0x0660;
const PERSIAN_ZERO = 0x06f0;

/** «٠٥٩٨» and «۰۵۹۸» become «0598». Everything else is left as it is. */
export function toAsciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const zero = code >= PERSIAN_ZERO ? PERSIAN_ZERO : ARABIC_INDIC_ZERO;
    return String(code - zero);
  });
}

/** True when the text is one or more ASCII digits and nothing else. */
export function isDigits(text: string): boolean {
  return /^\d+$/.test(text);
}
