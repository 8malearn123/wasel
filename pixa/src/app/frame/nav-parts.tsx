import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useNavLabel } from './frame-hooks';
import type { NavLink } from './nav';
import type { ScreenDef } from './registry';

/** The owner's «+» beside a section or a tab whose add-on is not on (ia.md rule 4). Read through the link's name. */
export function PlusMark({ className }: { className?: string }) {
  return (
    <span aria-hidden data-slot="plus-mark" className={cn('flex size-5 shrink-0 items-center justify-center rounded-8 bg-surface text-ink-2', className)}>
      <Plus className="size-3" strokeWidth={2.5} />
    </span>
  );
}

const sectionTabClasses = {
  base: 'inline-flex h-11 shrink-0 items-center gap-2 rounded-12 border px-4 text-15 font-medium whitespace-nowrap transition-colors select-none',
  current: 'border-transparent bg-ink text-panel',
  other: 'border-line bg-panel text-ink-2 hover:text-ink',
};

/**
 * A section's tabs (ia.md rule 1: one level at most), as the board's chips:
 * links, the current one filled in ink. Scrolls sideways when they do not
 * fit, to the screen's edge below lg, so the chip cut there shows there is more.
 */
export function SectionTabs({ links, current, label }: { links: readonly NavLink[]; current: ScreenDef; label: string }) {
  const t = useT();
  const labelOf = useNavLabel();
  return (
    <nav aria-label={label}>
      <ul className="-mx-4 -my-1 flex gap-2 overflow-x-auto px-4 py-1 md:-mx-6 md:px-6 lg:-mx-1 lg:px-1">
        {links.map((link) => {
          const name = t(link.screen.title);
          const isCurrent = link.screen.id === current.id;
          return (
            <li key={link.screen.id} className="flex">
              <Link
                to={link.to}
                aria-current={isCurrent ? 'page' : undefined}
                aria-label={labelOf(link, name)}
                className={cn(sectionTabClasses.base, isCurrent ? sectionTabClasses.current : sectionTabClasses.other)}
              >
                {name}
                {link.plus === null ? null : <PlusMark />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
