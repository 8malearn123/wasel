import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  /** A lucide icon, drawn large in ink-2 with nothing behind it (direction.md rule 7). */
  icon?: ReactNode;
  /** What is missing, as a fact: «لا توجد فواتير اليوم». */
  title: ReactNode;
  /** What will appear here, and how to get there. */
  description?: ReactNode;
  /** Usually one Button: the way to the first item. */
  action?: ReactNode;
  /** h2 by default: h1 when it is the whole page (404), h3 inside a section with an h2. */
  headingLevel?: 1 | 2 | 3;
  className?: string;
}

const headings = { 1: 'h1', 2: 'h2', 3: 'h3' } as const;

/** The place of a list or a table that has nothing in it yet. Sits inside a panel or a page. */
export function EmptyState({ icon, title, description, action, headingLevel = 2, className }: EmptyStateProps) {
  const Heading = headings[headingLevel];
  return (
    <div className={cn('flex flex-col items-center gap-2 px-6 py-10 text-center', className)}>
      {icon ? <span className="mb-2 flex text-ink-2 *:size-8">{icon}</span> : null}
      <Heading className={cn('font-semibold text-ink', headingLevel === 1 ? 'text-20' : 'text-17')}>{title}</Heading>
      {description ? <p className="max-w-prose text-15 text-ink-2">{description}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
