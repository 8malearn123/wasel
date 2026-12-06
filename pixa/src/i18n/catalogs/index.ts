import type { Language } from '../languages';
import type { Catalog } from '../types';
import { ar } from './ar';

/**
 * Arabic is in the main bundle: PIXA opens in Arabic with nothing to wait
 * for. Every other language is a chunk of its own, fetched the first time
 * someone picks it, so it costs Arabic users nothing.
 */
const loaded = new Map<Language, Catalog>([['ar', ar]]);

const importers: Readonly<Record<Exclude<Language, 'ar'>, () => Promise<Catalog>>> = {
  en: () => import('./en').then((module) => module.en),
};

/** The catalog if it is here already, as Arabic always is. */
export function loadedCatalog(language: Language): Catalog | undefined {
  return loaded.get(language);
}

/** The catalog, fetched first if needed. Rejects when the chunk cannot load (offline). */
export async function loadCatalog(language: Language): Promise<Catalog> {
  const ready = loaded.get(language);
  if (ready) return ready;
  if (language === 'ar') return ar;
  const catalog = await importers[language]();
  loaded.set(language, catalog);
  return catalog;
}
