import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { statusToneClasses, type StatusTone } from './status-tone';

export interface StatusBadgeProps extends ComponentProps<'span'> {
  tone: StatusTone;
}

/**
 * The one badge for every status: «متوفر», «ينتظر الموافقة», «نفد»… The text
 * says the status; the color only repeats it (WCAG 1.4.1), in the status color
 * on its tint, never above 13px.
 */
export function StatusBadge({ tone, className, children, ...props }: StatusBadgeProps) {
  return (
    <span
      data-tone={tone}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-8 px-2 text-13 font-medium whitespace-nowrap',
        statusToneClasses[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
