import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface NoticeProps {
  /**
   * - bad: what failed, after an action: «عدّل شخص آخر هذا السجل قبلك».
   * - wait: what holds the page back: «هذا الصنف مؤرشف».
   * - neutral: what to know before acting: «يُصحَّح الرقم في فرع الجهاز».
   */
  tone?: 'bad' | 'wait' | 'neutral';
  /** What happened, in one sentence. */
  title: ReactNode;
  /** How to fix it, or what it means. */
  description?: ReactNode;
  /** One button or link at its end. */
  action?: ReactNode;
  /** Read out the moment it appears (role="alert"): an error that arrives after an action. */
  alert?: boolean;
  className?: string;
}

const toneClasses = {
  bad: { box: 'bg-bad-tint', icon: 'text-bad' },
  wait: { box: 'bg-wait-tint', icon: 'text-wait' },
  neutral: { box: 'bg-surface', icon: 'text-ink-2' },
} as const;

const icons = { bad: CircleAlert, wait: TriangleAlert, neutral: Info } as const;

/**
 * A message inside a page or a sheet, on its tone's tint: an error under a
 * form, a state that holds the page, a condition before acting. The page's
 * own errors are <ErrorState>'s; a field's, <Field>'s.
 */
export function Notice({ tone = 'neutral', title, description, action, alert = false, className }: NoticeProps) {
  const Icon = icons[tone];
  return (
    <div
      role={alert ? 'alert' : undefined}
      data-slot="notice"
      data-tone={tone}
      className={cn('flex flex-wrap items-center gap-3 rounded-12 p-3', toneClasses[tone].box, className)}
    >
      <Icon aria-hidden className={cn('size-5 shrink-0 self-start', toneClasses[tone].icon)} />
      {/* 12rem before the action: on a phone the action goes under the words, not beside them. */}
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
        <p className="text-15 font-semibold text-ink">{title}</p>
        {description ? <p className="text-13 text-ink-2">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
