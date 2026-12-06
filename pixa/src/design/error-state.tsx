import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface ErrorStateProps {
  /** What happened, in plain words: «تعذّر تحميل الفواتير». */
  title: ReactNode;
  /**
   * How to fix it: «تأكد من الاتصال بالإنترنت، ثم أعد المحاولة». Required:
   * an error always says what to do next (plan, writing principle 5).
   */
  fix: ReactNode;
  /** Usually a Button that tries again. */
  action?: ReactNode;
  /** h2 by default: h1 when it is the whole page (404), h3 inside a section with an h2. */
  headingLevel?: 1 | 2 | 3;
  className?: string;
}

const headings = { 1: 'h1', 2: 'h2', 3: 'h3' } as const;

/**
 * The place of something that failed to load or to save. It is announced
 * when it appears (role="alert"), so it is for errors that arrive after an
 * action, not for content that loads with the page.
 */
export function ErrorState({ title, fix, action, headingLevel = 2, className }: ErrorStateProps) {
  const Heading = headings[headingLevel];
  return (
    <div role="alert" className={cn('flex flex-col items-center gap-2 px-6 py-10 text-center', className)}>
      <span className="mb-2 flex text-bad">
        <CircleAlert className="size-8" />
      </span>
      <Heading className={cn('font-semibold text-ink', headingLevel === 1 ? 'text-20' : 'text-17')}>{title}</Heading>
      <p className="max-w-prose text-15 text-ink-2">{fix}</p>
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
