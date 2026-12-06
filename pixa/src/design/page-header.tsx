import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  /** The page's one h1: «اليوم», «المخزون». */
  title: ReactNode;
  /** One short line under it: the date, a count, the branch. */
  description?: ReactNode;
  /** Buttons at the end of the row, with at most one primary (direction.md rule 2). */
  actions?: ReactNode;
  className?: string;
}

/**
 * The top of every page: the title on the start side, the page's actions on
 * the end side, wrapping under the title when the screen is narrow.
 */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-6', className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-28 font-semibold text-ink">{title}</h1>
        {description ? <p className="text-13 text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
