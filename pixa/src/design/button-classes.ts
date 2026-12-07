import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';
export type ButtonSize = 'md' | 'lg';

/**
 * - primary: the next action, in orange with ink-dark text. One per area.
 * - secondary: every other button, white with a `line` border.
 * - quiet: text only, for low-key actions in toolbars and rows.
 *
 * Inside a money surface (`money:`) secondary and quiet turn navy: the only
 * place a navy button may appear (direction.md rule 2).
 *
 * Primary brightens under the pointer, in both themes. Faded instead (`act/90`)
 * it took the dark panel's color, and its text fell to 4.2:1.
 */
export const buttonVariantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-act text-on-act not-money:hover:brightness-110',
  secondary:
    'border border-line bg-panel text-ink not-money:hover:bg-surface money:border-transparent money:bg-navy-2 money:text-on-navy money:hover:bg-navy-3',
  quiet: 'bg-transparent text-ink hover:bg-ink/5 money:text-on-navy money:hover:bg-on-navy/10',
};

/** Touch targets: 44px (md) and 52px (lg), never smaller (brief.md). */
export const buttonSizeClasses: Record<ButtonSize, string> = {
  md: 'h-11 gap-2 px-4 text-15',
  lg: 'h-13 gap-2 px-5 text-17',
};

export const iconButtonSizeClasses: Record<ButtonSize, string> = {
  md: 'size-11',
  lg: 'size-13',
};

// Held (aria-disabled, not busy) looks like disabled; busy keeps its look, with the spinner.
const baseClasses =
  'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-12 font-semibold whitespace-nowrap select-none transition active:scale-98 disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 aria-disabled:cursor-not-allowed aria-disabled:active:scale-100 aria-disabled:not-aria-busy:opacity-50';

/** A button's classes, for elements that look like a button but are not one (a link). */
export function buttonClasses({
  variant = 'secondary',
  size = 'md',
  iconOnly = false,
  block = false,
}: { variant?: ButtonVariant; size?: ButtonSize; iconOnly?: boolean; block?: boolean } = {}): string {
  return cn(
    baseClasses,
    buttonVariantClasses[variant],
    iconOnly ? iconButtonSizeClasses[size] : buttonSizeClasses[size],
    block && 'w-full',
  );
}
