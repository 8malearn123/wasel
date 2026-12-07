import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * An element's width in px, kept up to date: for a component that lays out
 * by the room it has rather than the window's, as a container query does (a
 * DataTable beside the 240px sidebar has 720px of a 1024px window). Measured
 * before the first paint, so the component never draws its other layout
 * first. Null until then, and where the browser has no ResizeObserver
 * (jsdom): the caller falls back to the window's breakpoints.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver !== 'function') return undefined;
    // Whole pixels: a subpixel change lays nothing out again.
    const update = (next: number) => setWidth((current) => (current === Math.round(next) ? current : Math.round(next)));
    update(element.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries.at(-1);
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** One rem in px: the root's font size, which a person may have made larger. */
export function remInPx(): number {
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return 16;
  const size = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(size) && size > 0 ? size : 16;
}
