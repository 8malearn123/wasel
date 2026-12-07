import { useCallback, useSyncExternalStore } from 'react';
import { local, prefixed } from '@/lib/storage';
import { palette, type Theme } from './tokens';

/**
 * Light and dark themes.
 *
 * The CSS (tokens.css) follows the system by default and is forced by
 * `data-theme="light"` or `data-theme="dark"` on <html>. «system» removes the
 * attribute. The choice is kept in localStorage as `pixa2:theme`.
 *
 * index.html applies a stored choice before the first paint, so a dark choice
 * on a light system never shows one light frame. It repeats the key and the
 * two colors below; scripts/boot-script.test.ts fails when they disagree.
 */
export type ThemeChoice = Theme | 'system';

export const themeChoices: readonly ThemeChoice[] = ['light', 'dark', 'system'];

/** The choice's key in localStorage, under v2's prefix: `pixa2:theme`. */
export const THEME_STORAGE_KEY = 'theme';

/** The browser's own color for each theme (`theme-color`: the toolbar, the overscroll): the page's surface. */
export const themeColors: Readonly<Record<Theme, string>> = {
  light: palette.light.surface,
  dark: palette.dark.surface,
};
const DARK_QUERY = '(prefers-color-scheme: dark)';

function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** The stored choice, or «system» when there is none (or it is not one we know). */
export function readThemeChoice(): ThemeChoice {
  const stored = local.get(THEME_STORAGE_KEY);
  return isThemeChoice(stored) ? stored : 'system';
}

/**
 * Sets or removes data-theme on <html>, and turns the browser's own surfaces
 * with it: the canvas (`color-scheme`) and the toolbar (`theme-color`).
 * index.html does the same before the first paint; main.tsx repeats it, for a
 * page where a Content-Security-Policy blocked that script.
 */
export function applyThemeChoice(choice: ThemeChoice, root: HTMLElement = document.documentElement): void {
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);

  const page = root.ownerDocument;
  const scheme = page.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (scheme) scheme.content = choice === 'system' ? 'light dark' : choice;
  // One theme-color per system theme (media="(prefers-color-scheme: …)"); a choice overrides both.
  for (const meta of page.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const own: Theme = meta.getAttribute('media')?.includes('dark') ? 'dark' : 'light';
    meta.content = themeColors[choice === 'system' ? own : choice];
  }
}

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Applies the choice, stores it and tells every `useThemeChoice` about it. */
export function setThemeChoice(choice: ThemeChoice): void {
  applyThemeChoice(choice);
  if (choice === 'system') local.remove(THEME_STORAGE_KEY);
  else local.set(THEME_STORAGE_KEY, choice);
  emit();
}

function subscribeToChoice(listener: () => void) {
  listeners.add(listener);
  // Another tab changed the theme.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === prefixed(THEME_STORAGE_KEY)) {
      applyThemeChoice(readThemeChoice());
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function systemIsDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

function subscribeToSystem(listener: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** The theme choice and a setter that applies and stores it. */
export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(subscribeToChoice, readThemeChoice, () => 'system' as const);
  const set = useCallback((next: ThemeChoice) => setThemeChoice(next), []);
  return [choice, set];
}

/** The theme on screen now: the choice, or the system's when the choice is «system». */
export function useResolvedTheme(): Theme {
  const [choice] = useThemeChoice();
  const dark = useSyncExternalStore(subscribeToSystem, systemIsDark, () => false);
  if (choice === 'system') return dark ? 'dark' : 'light';
  return choice;
}
