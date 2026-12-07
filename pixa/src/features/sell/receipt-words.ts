import { useEffect, useMemo, useState } from 'react';
import { createFormat, createTranslator, loadCatalog, loadedCatalog, type Catalog, type Format, type Translate } from '@/i18n';
import type { ReceiptSettings } from './api';

/** The receipt's words: Arabic always, and English after it when the shop prints both (`ar_en`). */
export interface ReceiptWords {
  ar: Translate;
  en: Translate | null;
  format: Format;
}

/**
 * The receipt is in the shop's languages (settings, «الإيصال»), not the
 * member's: an English screen still prints Arabic. English comes as its
 * chunk, the first time a shop that prints both sells.
 */
export function useReceiptWords(language: ReceiptSettings['language']): ReceiptWords {
  // Arabic is in the main bundle (src/i18n/catalogs): always here.
  const arabic = loadedCatalog('ar') as Catalog;
  const ar = useMemo(() => createTranslator('ar', arabic), [arabic]);
  const format = useMemo(() => createFormat('ar', arabic), [arabic]);
  const [english, setEnglish] = useState<Catalog | undefined>(() => loadedCatalog('en'));
  const wantsEnglish = language === 'ar_en';
  useEffect(() => {
    if (!wantsEnglish || english) return;
    let live = true;
    // Offline on a first visit, the receipt prints in Arabic alone.
    loadCatalog('en').then(
      (catalog) => {
        if (live) setEnglish(catalog);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wantsEnglish, english]);
  const en = useMemo(() => (wantsEnglish && english ? createTranslator('en', english) : null), [wantsEnglish, english]);
  return { ar, en, format };
}
