import type { ar } from './catalogs/ar';
import type { Plural, PluralCategory, PluralForms, PluralMark } from './plural';

/**
 * The types behind the catalogs and t(). Everything is derived from the
 * Arabic catalog, the source:
 *
 * - `MessageKey`: every key, as a dotted path ('shell.notFound.title').
 * - `MessageParams<K>`: what a key needs, from the `{name}` placeholders in
 *   its Arabic text; a counted phrase needs `count`.
 * - `Catalog`: the shape every other language must have. Exactly the same
 *   keys, a counted phrase where Arabic has one, and each string keeps the
 *   placeholders of its Arabic text. A missing or extra key, or a lost
 *   `{name}`, fails `tsc`.
 */
export type SourceCatalog = typeof ar;

/** A value for a placeholder. Numbers are written with the language's digits and separators. */
export type ParamValue = string | number;

/** The placeholder names in a string: '{count} أجهزة في {branch}' → 'count' | 'branch'. */
export type Placeholders<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholders<Rest>
  : never;

type Join<Prefix extends string, Key extends string> = Prefix extends '' ? Key : `${Prefix}.${Key}`;

type KeysOf<Tree, Prefix extends string = ''> = {
  [Key in keyof Tree & string]: Tree[Key] extends string | PluralMark
    ? Join<Prefix, Key>
    : KeysOf<Tree[Key], Join<Prefix, Key>>;
}[keyof Tree & string];

/** Every key in the catalogs. */
export type MessageKey = KeysOf<SourceCatalog>;

type ValueAt<Tree, Key extends string> = Key extends `${infer Head}.${infer Rest}`
  ? Head extends keyof Tree
    ? ValueAt<Tree[Head], Rest>
    : never
  : Key extends keyof Tree
    ? Tree[Key]
    : never;

/** The Arabic text (or counted phrase) at a key. */
export type MessageValue<Key extends MessageKey> = ValueAt<SourceCatalog, Key>;

type PluralPlaceholders<Value> = Placeholders<Value[Extract<keyof Value, PluralCategory>] & string>;

type ParamsFor<Value> = Value extends PluralMark
  ? { readonly [Name in 'count' | PluralPlaceholders<Value>]: Name extends 'count' ? number : ParamValue }
  : Value extends string
    ? { readonly [Name in Placeholders<Value>]: ParamValue }
    : never;

/** What t() needs for a key: `{}` for plain text, `{ count }` and more for a counted phrase. */
export type MessageParams<Key extends MessageKey> = ParamsFor<MessageValue<Key>>;

/** A key whose text has no placeholders: t(key). */
export type KeyWithoutParams = {
  [Key in MessageKey]: keyof MessageParams<Key> extends never ? Key : never;
}[MessageKey];

/** A key whose text has placeholders, or is counted: t(key, params). */
export type KeyWithParams = Exclude<MessageKey, KeyWithoutParams>;

/**
 * Looks up a key in the current language and fills its placeholders:
 * `t('nav.inventory')`, `t('counts.devices', { count: 3 })`.
 */
export interface Translate {
  <Key extends KeyWithoutParams>(key: Key): string;
  <Key extends KeyWithParams>(key: Key, params: MessageParams<Key>): string;
}

type UnionToIntersection<Union> = (Union extends unknown ? (value: Union) => void : never) extends (
  value: infer Intersection,
) => void
  ? Intersection
  : never;

/** A string that contains each of `Names` as `{name}`, in any order. Plain `string` when there are none. */
type WithPlaceholders<Names extends string> = [Names] extends [never]
  ? string
  : UnionToIntersection<Names extends unknown ? `${string}{${Names}}${string}` : never>;

type Localized<Value> = Value extends PluralMark
  ? Plural<PluralForms>
  : Value extends string
    ? WithPlaceholders<Placeholders<Value>>
    : { readonly [Key in keyof Value]: Localized<Value[Key]> };

/** The shape of a catalog in any language: the Arabic keys, each string keeping its placeholders. */
export type Catalog = Localized<SourceCatalog>;
