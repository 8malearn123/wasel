import { DIRECTIONS, type Language } from './languages';

/**
 * `lang` and `dir` on <html>: the direction of the whole page, and the
 * language screen readers speak and fonts shape. index.html sets them from
 * localStorage before the first paint; the store keeps them in step after.
 */
export function applyDocumentLanguage(language: Language, root: HTMLElement = document.documentElement): void {
  root.lang = language;
  root.dir = DIRECTIONS[language];
}
