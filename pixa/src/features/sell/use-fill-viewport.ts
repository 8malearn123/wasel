import { useLayoutEffect, useRef } from 'react';

/**
 * Lets an element fill the viewport below whatever is above it, with the
 * `h-fill-viewport` utility (base.css): it measures where the element
 * starts in the page and the padding below it, as the variables the
 * utility reads. Selling's two columns use it from md, so the cart's total
 * and «ادفع» stay in sight while its lines and the results scroll inside.
 */
export function useFillViewport<T extends HTMLElement>(enabled: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    let last = '';
    const measure = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      // Below it: its own bottom margin (negative pulls the page's padding back), then the padding of what holds it.
      let below = Number.parseFloat(getComputedStyle(element).marginBottom) || 0;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        below += Number.parseFloat(getComputedStyle(parent).paddingBottom) || 0;
        if (parent === document.body) break;
      }
      const next = `${Math.round(top)}:${Math.round(below)}`;
      if (next === last) return;
      last = next;
      element.style.setProperty('--fill-top', `${Math.round(top)}px`);
      element.style.setProperty('--fill-bottom', `${Math.round(below)}px`);
    };
    measure();
    // What is above it can change: the read-only notice, the tabs wrapping, the keyboard on a tablet.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      element.style.removeProperty('--fill-top');
      element.style.removeProperty('--fill-bottom');
    };
  }, [enabled]);
  return ref;
}
