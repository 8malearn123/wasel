import { local, prefixed } from '@/lib/storage';
import { loadCatalog } from './catalogs';
import { applyDocumentLanguage } from './document';
import { DEFAULT_LANGUAGE, isLanguage, LANGUAGE_STORAGE_KEY, type Language } from './languages';

/*
 * The app's language: Arabic until someone picks English. The choice is kept
 * in localStorage as `pixa2:lang`, which index.html also reads, so <html>
 * has the right `lang` and `dir` before the first paint.
 */

let current: Language = DEFAULT_LANGUAGE;
let latest = 0;
const listeners = new Set<() => void>();

/** The language chosen in an earlier visit, or Arabic. */
export function readStoredLanguage(): Language {
  const stored = local.get(LANGUAGE_STORAGE_KEY);
  return isLanguage(stored) ? stored : DEFAULT_LANGUAGE;
}

/** The language on screen now. */
export function getLanguage(): Language {
  return current;
}

async function switchTo(language: Language, remember: boolean): Promise<void> {
  const request = ++latest;
  await loadCatalog(language);
  // Two quick choices: the last one wins, whichever catalog arrives first.
  if (request !== latest) return;
  if (remember) local.set(LANGUAGE_STORAGE_KEY, language);
  applyDocumentLanguage(language);
  if (language === current) return;
  current = language;
  for (const listener of listeners) listener();
}

/**
 * Switches the app to a language: loads its catalog (English: a small chunk,
 * the first time), then updates <html>, every useI18n() and localStorage.
 * Rejects when the catalog cannot load (offline); nothing changes then.
 */
export function setLanguage(language: Language): Promise<void> {
  return switchTo(language, true);
}

/**
 * The language of an earlier visit, ready before the first render
 * (main.tsx). Never rejects: when English cannot load, PIXA opens in Arabic.
 */
export async function restoreLanguage(): Promise<Language> {
  try {
    await switchTo(readStoredLanguage(), false);
  } catch {
    applyDocumentLanguage(current);
  }
  return current;
}

/** Another tab picked a language: follow it, as the theme does. */
function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== prefixed(LANGUAGE_STORAGE_KEY)) return;
  switchTo(readStoredLanguage(), false).catch(() => undefined);
}

export function subscribeToLanguage(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}
