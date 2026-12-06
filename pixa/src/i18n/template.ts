/** `{name}`: a placeholder. Names are letters, digits and `_`. */
const PLACEHOLDER = /\{(\w+)\}/g;

/** The placeholder names in a text, in order: '{weekday}، {day}' → ['weekday', 'day']. */
export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? '');
}

/**
 * Replaces each `{name}` with `render(name)`. A name `render` returns
 * undefined for stays as written, so a missing value shows up in testing
 * instead of vanishing.
 */
export function replacePlaceholders(text: string, render: (name: string) => string | undefined): string {
  return text.replace(PLACEHOLDER, (placeholder, name: string) => render(name) ?? placeholder);
}

/** Fills `{name}` placeholders with values as they are: date patterns, plural forms. */
export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return replacePlaceholders(text, (name) => values[name]);
}
