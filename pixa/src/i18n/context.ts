import { createContext, useContext } from 'react';
import type { Format } from './format';
import type { Direction, Language } from './languages';
import type { Translate } from './types';

export interface I18n {
  language: Language;
  /** `rtl` for Arabic, `ltr` for English: for the rare layout that cannot use start and end. */
  direction: Direction;
  t: Translate;
  format: Format;
  /** Switches the app's language. Rejects when English cannot load (offline). */
  setLanguage: (language: Language) => Promise<void>;
}

export const I18nContext = createContext<I18n | null>(null);

/** The language, t(), the formatters and the switch. Needs <I18nProvider> (src/app/providers.tsx). */
export function useI18n(): I18n {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error('PIXA: useI18n() needs <I18nProvider> above it (src/app/providers.tsx).');
  return i18n;
}

/** t(): a message from the catalog in the app's language. */
export function useT(): Translate {
  return useI18n().t;
}

/** Numbers and dates in the app's language and the shop's time zone. */
export function useFormat(): Format {
  return useI18n().format;
}
