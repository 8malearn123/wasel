import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * How far below the top of the page an element starts: the window
 * virtualizer's scrollMargin, so it knows which rows are on screen when the
 * list sits under a header and a filter bar. Measured when the page or the
 * window changes size.
 */
export function useScrollMargin(ref: RefObject<HTMLElement | null>): number {
  const [margin, setMargin] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    // React skips the render when the value did not change.
    const measure = () => setMargin(Math.round(element.getBoundingClientRect().top + window.scrollY));
    measure();
    // Content above the list (a filter bar that wraps, a summary that
    // appears) changes the page's height: watch the page, and the window.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(document.body);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref]);

  return margin;
}
