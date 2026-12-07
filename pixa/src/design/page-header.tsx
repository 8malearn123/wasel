import { useDirection } from '@base-ui/react/direction-provider';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { buttonClasses } from './button-classes';

export interface PageHeaderProps {
  /** The page's one h1: «اليوم», «المخزون»; on a record's page, the record: «iPhone 15 Pro». */
  title: ReactNode;
  /** One short line under it: the date, a count, the branch. */
  description?: ReactNode;
  /** One short line above it, on a record's page: what kind it is. «مستعمل، الفئة A». */
  eyebrow?: ReactNode;
  /** Buttons at the end of the row, with at most one primary (direction.md rule 2). */
  actions?: ReactNode;
  /** A record's page: the way back to its list, above the title. «الأجهزة». */
  back?: { to: string; label: string };
  className?: string;
}

/**
 * The top of every page: the title on the start side, the page's actions on
 * the end side, wrapping under the title when the screen is narrow. A
 * record's page (a device, a product) adds the way back to its list above.
 */
export function PageHeader({ title, description, eyebrow, actions, back, className }: PageHeaderProps) {
  const direction = useDirection();
  // «Back» points to where reading starts: right in Arabic, left in English.
  const Back = direction === 'rtl' ? ArrowRight : ArrowLeft;
  return (
    <header className={cn('flex flex-col gap-2 py-6', className)}>
      {back ? (
        <Link to={back.to} data-slot="page-back" className={cn(buttonClasses({ variant: 'quiet' }), '-ms-3 self-start text-ink-2')}>
          <Back aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          {eyebrow ? <p className="text-13 text-ink-2">{eyebrow}</p> : null}
          <h1 className="text-28 font-semibold text-ink">{title}</h1>
          {description ? <p className="text-13 text-ink-2">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
