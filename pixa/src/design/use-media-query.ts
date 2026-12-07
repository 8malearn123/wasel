import { useCallback, useSyncExternalStore } from 'react';
import { breakpoints } from './tokens';

/**
 * Whether a media query matches now, kept up to date. Read synchronously on
 * the first render (the app renders only in the browser), so a component that
 * lays out differently on a phone never flashes its desktop form first.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  const read = () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  return useSyncExternalStore(subscribe, read, () => false);
}

export type Breakpoint = keyof typeof breakpoints;

/** The media query for «this breakpoint and wider», as Tailwind's `md:` means it. */
export function minWidthQuery(breakpoint: Breakpoint): string {
  return `(min-width: ${breakpoints[breakpoint] / 16}rem)`;
}

/** True from the breakpoint up: `useBreakpoint('md')` is false on a phone. */
export function useBreakpoint(breakpoint: Breakpoint): boolean {
  return useMediaQuery(minWidthQuery(breakpoint));
}
