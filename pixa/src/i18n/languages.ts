/**
 * PIXA's languages. Arabic is the default and the source of every string;
 * English has the same keys (catalogs/en.ts).
 */
export const LANGUAGES = ['ar', 'en'] as const;

export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: Language = 'ar';

export type Direction = 'rtl' | 'ltr';

/** The text direction of each language, for <html dir> and the design system. */
export const DIRECTIONS: Readonly<Record<Language, Direction>> = { ar: 'rtl', en: 'ltr' };

export function isLanguage(value: unknown): value is Language {
  return value === 'ar' || value === 'en';
}

/**
 * Where the choice is kept: localStorage, under `pixa2:` (`pixa2:lang`).
 * index.html reads it too, to set <html lang dir> before the first paint.
 */
export const LANGUAGE_STORAGE_KEY = 'lang';
