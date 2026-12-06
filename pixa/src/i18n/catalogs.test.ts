import { describe, expect, it } from 'vitest';
import { ar } from './catalogs/ar';
import { en } from './catalogs/en';
import { isPluralForms, PLURAL_CATEGORIES, type Plural } from './plural';
import { placeholdersOf } from './template';
import { messagesOf } from './translate';

const arabic = messagesOf(ar);
const english = messagesOf(en);

function formsOf(message: string | Plural | undefined): string[] {
  if (message === undefined) return [];
  if (typeof message === 'string') return [message];
  return PLURAL_CATEGORIES.flatMap((category) => message[category] ?? []);
}

/** A message's placeholders. In a counted phrase, every form's, except `count`: «جهاز واحد» says it in words. */
function placeholderSet(message: string | Plural | undefined): string[] {
  const names = new Set(formsOf(message).flatMap(placeholdersOf));
  if (message !== undefined && isPluralForms(message)) names.delete('count');
  return [...names].sort();
}

const ARABIC_LETTER = /\p{Script=Arabic}/u;

describe('the catalogs', () => {
  it('have exactly the same keys in English as in Arabic', () => {
    expect([...english.keys()].sort()).toEqual([...arabic.keys()].sort());
  });

  it('hold each message under its dotted key', () => {
    expect(arabic.get('nav.inventory')).toBe('المخزون');
    expect(english.get('nav.inventory')).toBe('Inventory');
    expect(english.get('actions.save.done')).toBe('Saved');
    // A group is not a message.
    expect(arabic.has('actions.save')).toBe(false);
  });

  it('keep every placeholder of the Arabic text in English', () => {
    for (const [key, source] of arabic) {
      expect(placeholderSet(english.get(key)), key).toEqual(placeholderSet(source));
    }
  });

  it('count a phrase in English where Arabic counts it', () => {
    for (const [key, source] of arabic) {
      expect(isPluralForms(english.get(key)), key).toBe(isPluralForms(source));
    }
  });

  it('give every Arabic counted phrase all six forms, with {count} where a number is written', () => {
    for (const [key, message] of arabic) {
      if (!isPluralForms(message)) continue;
      expect(Object.keys(message).sort(), key).toEqual([...PLURAL_CATEGORIES].sort());
      for (const category of ['few', 'many', 'other'] as const) {
        expect(message[category], `${key}.${category}`).toContain('{count}');
      }
    }
  });

  it('give every English counted phrase one and other, with {count} in other', () => {
    for (const [key, message] of english) {
      if (!isPluralForms(message)) continue;
      expect(Object.keys(message), key).toEqual(expect.arrayContaining(['one', 'other']));
      expect(message.other, key).toContain('{count}');
    }
  });

  it('write English in English: no Arabic letters but the name of Arabic itself', () => {
    for (const [key, message] of english) {
      if (key === 'language.ar') continue;
      for (const form of formsOf(message)) expect(form, key).not.toMatch(ARABIC_LETTER);
    }
  });

  it('have no empty or padded text, and only well-formed placeholders', () => {
    for (const messages of [arabic, english]) {
      for (const [key, message] of messages) {
        for (const form of formsOf(message)) {
          expect(form.trim(), key).toBe(form);
          expect(form, key).not.toBe('');
          // Every brace belongs to a {name}.
          expect(form.replace(/\{\w+\}/g, ''), key).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it('never use Arabic-Indic digits: PIXA writes 0–9', () => {
    for (const [key, message] of arabic) {
      for (const form of formsOf(message)) expect(form, key).not.toMatch(/[٠-٩۰-۹]/);
    }
  });
});
