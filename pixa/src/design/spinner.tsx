import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useDesignStrings } from './strings';

/** Icon sizes in px. */
const sizes = { sm: 16, md: 20, lg: 24 } as const;

export interface SpinnerProps {
  size?: keyof typeof sizes;
  /**
   * Inside something that already says it is busy (a Button with `loading`),
   * the spinner is decoration. On its own it is a status with a name.
   */
  decorative?: boolean;
  /** Overrides the default name («loading» from DesignProvider). */
  label?: string;
  className?: string;
}

/**
 * PIXA's only loading indicator (check-design fails on a second one). It turns
 * at 1 turn per second and stands still under «reduce motion».
 */
export function Spinner({ size = 'md', decorative = false, label, className }: SpinnerProps) {
  const strings = useDesignStrings();
  const icon = (
    <LoaderCircle size={sizes[size]} strokeWidth={2} aria-hidden className={cn('shrink-0 animate-spin', className)} />
  );
  if (decorative) return icon;
  return (
    <span role="status" className="inline-flex">
      {icon}
      <span className="sr-only">{label ?? strings.loading}</span>
    </span>
  );
}
