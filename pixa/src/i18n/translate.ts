import { isolateText } from './bidi';
import { ar } from './catalogs/ar';
import { formatNumber } from './format-number';
import { DIRECTIONS, type Language } from './languages';
import { isPluralForms, selectPluralForm, type Plural } from './plural';
import { replacePlaceholders } from './template';
import type { Catalog, MessageKey, ParamValue, Translate } from './types';

type Message = string | Plural;

const flattened = new WeakMap<object, ReadonlyMap<string, Message>>();

function flatten(tree: object, prefix: string, into: Map<string, Message>): Map<string, Message> {
  for (const [name, value] of Object.entries(tree as Readonly<Record<string, unknown>>)) {
    const key = prefix === '' ? name : `${prefix}.${name}`;
    if (typeof value === 'string' || isPluralForms(value)) into.set(key, value);
    else if (typeof value === 'object' && value !== null) flatten(value, key, into);
  }
  return into;
}

/** Every message of a catalog by its dotted key: 'actions.save.label' → «احفظ». */
export function messagesOf(catalog: Catalog): ReadonlyMap<string, Message> {
  let messages = flattened.get(catalog);
  if (!messages) {
    messages = flatten(catalog, '', new Map());
    flattened.set(catalog, messages);
  }
  return messages;
}

/**
 * t() for one language. A number fills its placeholder in the language's
 * digits and signs (formatNumber); a text is isolated unless it is plain
 * words in the sentence's own script (isolateText), so «iPhone 15 (256GB)»
 * or a phone number keeps its order inside Arabic. A counted phrase picks
 * its form by `count`.
 *
 * English falls back to Arabic for a key it lacks. TypeScript makes that
 * impossible; the fallback only keeps a bad cast from showing a raw key.
 */
export function createTranslator(language: Language, catalog: Catalog): Translate {
  const messages = messagesOf(catalog);
  const source = messagesOf(ar);
  const direction = DIRECTIONS[language];

  function translate(key: MessageKey, params?: Readonly<Record<string, ParamValue>>): string {
    const message = messages.get(key) ?? source.get(key);
    if (message === undefined) return key;
    const count = params?.count;
    const text =
      typeof message === 'string'
        ? message
        : selectPluralForm(language, typeof count === 'number' ? count : Number.NaN, message);
    if (!params) return text;
    return replacePlaceholders(text, (name) => {
      const value = params[name];
      if (value === undefined) return undefined;
      return typeof value === 'number' ? formatNumber(value, language) : isolateText(value, direction);
    });
  }

  return translate;
}
