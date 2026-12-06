import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import { breakpoints, colorRoles, containers, font, lineHeights, radii, typeScale } from '@/design/tokens';

/**
 * tailwind-merge, taught PIXA's theme. Its defaults treat any `text-*` it does
 * not know as a color, so `cn('text-15', 'text-ink')` would drop the size.
 * With the token names it knows `text-15` is a size and `text-ink` a color.
 */
const twMerge = extendTailwindMerge({
  override: {
    theme: {
      color: [...colorRoles, 'focus', 'scrim', 'transparent', 'current', 'inherit'],
      text: typeScale.map(({ size }) => String(size)),
      radius: Object.keys(radii),
      shadow: ['float'],
      leading: Object.keys(lineHeights),
      tracking: ['digits'],
      'font-weight': Object.keys(font.weights),
      animate: ['spin'],
      ease: ['standard'],
      breakpoint: Object.keys(breakpoints),
      container: Object.keys(containers),
    },
  },
});

/** Joins class names and lets later Tailwind classes override earlier ones (shadcn/ui's `cn`). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
