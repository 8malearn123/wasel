import { isolateText } from './bidi';
import { loadedCatalog } from './catalogs';
import { ar } from './catalogs/ar';
import { formatNumber } from './format-number';
import { DIRECTIONS, type Language } from './languages';
import { getLanguage } from './store';
import { fill, placeholdersOf } from './template';
import type { Catalog } from './types';

/** What a person reads for an error: what happened, and how to fix it when the catalog says. */
export interface ErrorText {
  message: string;
  hint: string | null;
}

interface ErrorEntry {
  readonly message: string;
  readonly hint?: string;
}

/** Between items of a list in a sentence: «،» in Arabic. */
const LIST_SEPARATOR: Readonly<Record<Language, string>> = { ar: '\u060C ', en: ', ' };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * One `details` value written into a sentence. A number gets the language's
 * digits and separators; a text is isolated, so an IMEI, a phone number or a
 * code keeps its order in Arabic; `entity` is named in the language
 * («الدور», "the role"). Anything else leaves its `{placeholder}` as written,
 * as t() does, so a gap shows up instead of vanishing.
 */
function render(name: string, value: unknown, language: Language, catalog: Catalog): string | undefined {
  if (typeof value === 'number') return formatNumber(value, language);
  if (typeof value === 'string') {
    const entities = catalog.entities as Readonly<Record<string, string | undefined>>;
    const entity = name === 'entity' ? entities[value] : undefined;
    return entity ?? isolateText(value, DIRECTIONS[language]);
  }
  if (typeof value === 'boolean') return isolateText(String(value), DIRECTIONS[language]);
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => render(name, item, language, catalog));
    return items.every((item) => item !== undefined) ? items.join(LIST_SEPARATOR[language]) : undefined;
  }
  return undefined;
}

/**
 * An error's message and hint in a language (contracts 1.3): the catalog
 * text of its key (private.error_catalog, exported at build time), with each
 * `{name}` filled from `details`. A key the catalog lacks, as from a newer
 * server, reads as internal_error.
 *
 * The current language by default. Screens pass `useI18n().language`, so a
 * switch rewrites the error on screen.
 */
export function errorText(key: string, details: unknown, language: Language = getLanguage()): ErrorText {
  const catalog = loadedCatalog(language) ?? ar;
  const errors = catalog.errors as Readonly<Record<string, ErrorEntry | undefined>>;
  const entry = errors[key] ?? catalog.errors.internal_error;
  const values = isRecord(details) ? details : {};
  const write = (text: string): string => {
    const filled: Record<string, string> = {};
    for (const name of placeholdersOf(text)) {
      const value = render(name, values[name], language, catalog);
      if (value !== undefined) filled[name] = value;
    }
    return fill(text, filled);
  };
  return { message: write(entry.message), hint: entry.hint === undefined ? null : write(entry.hint) };
}
