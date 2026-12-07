import type { Language } from './languages';
// With its extension, as the Arabic catalog imports this file: vite.config.ts loads both.
import { LOCALES } from './locale.ts';

/** CLDR's plural categories. Arabic uses all six; English uses one and other. */
export const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;

export type PluralCategory = (typeof PLURAL_CATEGORIES)[number];

/**
 * Marks an object of plural forms, in the types and at run time, so a group
 * of keys that happens to have an `other` key (a list of reasons ending in
 * «أخرى») is never taken for one. Not enumerable: Object.keys and JSON
 * do not see it.
 */
const PLURAL = Symbol('pixa.plural');

export interface PluralMark {
  readonly [PLURAL]: true;
}

/** The forms of one counted phrase. `other` is always there; `zero` is used for exactly 0 in any language. */
export type PluralForms = Readonly<Partial<Record<PluralCategory, string>> & { other: string }>;

export type Plural<Forms extends PluralForms = PluralForms> = Forms & PluralMark;

/** Arabic needs every category: «لا أجهزة», «جهاز واحد», «جهازان», «3 أجهزة», «11 جهازًا», «100 جهاز». */
export type ArabicPluralForms = Readonly<Record<PluralCategory, string>>;

/** English: one and other, and a zero when 0 reads better in words («No devices»). */
export interface EnglishPluralForms {
  readonly zero?: string;
  readonly one: string;
  readonly other: string;
}

function mark<Forms extends PluralForms>(forms: Forms): Plural<Forms> {
  return Object.defineProperty({ ...forms }, PLURAL, { value: true }) as Plural<Forms>;
}

/** A counted phrase in the Arabic catalog. TypeScript refuses it without all six forms. */
export function pluralAr<const Forms extends ArabicPluralForms>(forms: Forms): Plural<Forms> {
  return mark(forms);
}

/** A counted phrase in the English catalog: one and other, and an optional zero. */
export function pluralEn(forms: EnglishPluralForms): Plural<EnglishPluralForms> {
  return mark(forms);
}

/** True for the forms made by pluralAr and pluralEn, false for anything else. */
export function isPluralForms(value: unknown): value is Plural {
  return typeof value === 'object' && value !== null && PLURAL in value;
}

const rules = new Map<Language, Intl.PluralRules>();

/** The CLDR category of a count: Arabic 0 → zero, 2 → two, 3–10 → few, 11–99 → many, 100 → other. */
export function pluralCategory(language: Language, count: number): PluralCategory {
  let languageRules = rules.get(language);
  if (!languageRules) {
    languageRules = new Intl.PluralRules(LOCALES[language]);
    rules.set(language, languageRules);
  }
  return languageRules.select(count);
}

/** The form for a count: `zero` for exactly 0 when the phrase has one, else the CLDR category, else `other`. */
export function selectPluralForm(language: Language, count: number, forms: PluralForms): string {
  if (count === 0 && forms.zero !== undefined) return forms.zero;
  return forms[pluralCategory(language, count)] ?? forms.other;
}
