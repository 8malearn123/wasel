import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { loadedCatalog } from './catalogs';
import { ar } from './catalogs/ar';
import { I18nContext, type I18n } from './context';
import { createFormat } from './format';
import { DIRECTIONS } from './languages';
import { SHOP_TIME_ZONE } from './locale';
import { getLanguage, setLanguage, subscribeToLanguage } from './store';
import { createTranslator } from './translate';

export interface I18nProviderProps {
  /** The shop's time zone (`shops.timezone`), for dates and business days. Riyadh by default. */
  timeZone?: string;
  children: ReactNode;
}

/**
 * The app's language for everything below it: useT(), useFormat() and
 * useI18n(). The language itself lives in the store (store.ts), so a switch
 * reaches every provider and <html> at once.
 */
export function I18nProvider({ timeZone = SHOP_TIME_ZONE, children }: I18nProviderProps) {
  const language = useSyncExternalStore(subscribeToLanguage, getLanguage, getLanguage);
  const i18n = useMemo<I18n>(() => {
    // The store switches only once a catalog has loaded, so this is never Arabic for English.
    const catalog = loadedCatalog(language) ?? ar;
    return {
      language,
      direction: DIRECTIONS[language],
      t: createTranslator(language, catalog),
      format: createFormat(language, catalog, timeZone),
      setLanguage,
    };
  }, [language, timeZone]);
  return <I18nContext.Provider value={i18n}>{children}</I18nContext.Provider>;
}
