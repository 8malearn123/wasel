import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export interface MoneySurfaceProps extends HTMLAttributes<HTMLElement> {
  /** The element: a section (default), a div, or an aside (the sale's ticket). */
  as?: 'section' | 'div' | 'aside';
}

/**
 * «الدرج»: the navy surface, and the only navy on the screen. It holds money
 * and nothing else: the drawer, the cart and its total, the subscription bill
 * (direction.md rule 1: one per screen).
 *
 * Inside it the focus ring turns `on-navy`, and Button, Tabs, StatTile and
 * ImeiChip switch to their navy forms through the `money:` variant.
 */
export function MoneySurface({ as: Element = 'section', className, ...props }: MoneySurfaceProps) {
  return <Element data-surface="money" className={cn('rounded-22 bg-navy p-5 text-on-navy', className)} {...props} />;
}
