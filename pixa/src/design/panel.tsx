import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** Its heading: «سيرة الجهاز». The section is named by it. */
  title?: ReactNode;
  /** 2 under the page's h1 (the default), 3 inside another section. */
  headingLevel?: 2 | 3;
  /** Buttons at the end of the heading's row, with at most one primary. */
  actions?: ReactNode;
}

/**
 * One part of a page on its white panel: a heading, its actions, and what it
 * holds. A record's page is a few of them on the surface: «سيرة الجهاز»,
 * «التفاصيل».
 */
export function Panel({ title, headingLevel = 2, actions, className, children, ...props }: PanelProps) {
  const headingId = useId();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section
      aria-labelledby={title ? headingId : undefined}
      className={cn('flex min-w-0 flex-col gap-4 rounded-18 bg-panel p-5', className)}
      {...props}
    >
      {title || actions ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {title ? (
            <Heading id={headingId} className="text-17 font-semibold text-ink">
              {title}
            </Heading>
          ) : null}
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}
