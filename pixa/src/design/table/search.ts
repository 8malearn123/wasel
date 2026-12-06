import { toAsciiDigits } from '../digits';

/**
 * Search the way people type Arabic: without caring about hamza on the alef,
 * ى or ي, ة or ه, diacritics or the stretching tatweel, and in either kind of
 * digits. «احمد» finds «أحمد», «مكه» finds «مكة», «٠٥٥» finds «055».
 *
 * Both the text searched and the query go through the same function.
 */
export function normalizeForSearch(text: string): string {
  return (
    toAsciiDigits(text)
      // Presentation forms (ﻷ, ﷲ) to their letters.
      .normalize('NFKC')
      .toLowerCase()
      // Diacritics (tashkeel), the superscript alef and the tatweel.
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * A query made only of digits, spaces and dashes is a number someone read off
 * a box or a phone: «35 209312 418225 3», «05-5512-3471». It is searched
 * without its separators, so it matches the number as stored.
 */
export function normalizeQuery(query: string): string {
  const normalized = normalizeForSearch(query);
  return /^[\d\s-]+$/.test(normalized) ? normalized.replace(/[\s-]/g, '') : normalized;
}
