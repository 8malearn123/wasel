import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { buttonClasses, type ButtonSize, type ButtonVariant } from './button-classes';
import { Spinner } from './spinner';

interface CommonProps extends Omit<ComponentProps<'button'>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * Busy: the spinner takes the icon's place and clicks are ignored. The
   * button keeps its label and stays focusable (aria-disabled, not disabled),
   * so keyboard and screen reader users do not lose their place.
   */
  loading?: boolean;
  /**
   * Held: it looks disabled and ignores clicks, but stays focusable, so a
   * screen reader still reaches it and the reason it points to
   * (aria-describedby). <PermissionGate> sets it with the reason.
   */
  'aria-disabled'?: boolean | 'true' | 'false';
}

export interface ButtonProps extends CommonProps {
  children: ReactNode;
  /** A lucide icon before the label, e.g. `<Plus size={20} />`. */
  icon?: ReactNode;
  /** Full width, for the main action of a sheet or a narrow screen. */
  block?: boolean;
}

/** The attributes and click handler every PIXA button shares. */
function buttonBehavior({
  loading,
  type = 'button',
  onClick,
  'aria-disabled': ariaDisabled,
}: Pick<CommonProps, 'loading' | 'type' | 'onClick' | 'aria-disabled'>) {
  const held = loading || ariaDisabled === true || ariaDisabled === 'true';
  return {
    // A button inside a form submits it by default; PIXA's buttons only submit when asked.
    type,
    'aria-busy': loading || undefined,
    'aria-disabled': held || undefined,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      if (held) {
        event.preventDefault();
        return;
      }
      onClick?.(event);
    },
  };
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  block = false,
  type,
  onClick,
  'aria-disabled': ariaDisabled,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      {...buttonBehavior({ loading, type, onClick, 'aria-disabled': ariaDisabled })}
      className={cn(buttonClasses({ variant, size, block }), className)}
    >
      {loading ? <Spinner size={size === 'lg' ? 'md' : 'sm'} decorative /> : icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends CommonProps {
  /** The button's name, read by screen readers (it has no visible text). */
  label: string;
  /** A lucide icon, e.g. `<Copy size={20} />`. */
  icon: ReactNode;
}

/** A square button with only an icon: 44px or 52px, like every touch target. */
export function IconButton({
  variant = 'quiet',
  size = 'md',
  loading = false,
  label,
  icon,
  type,
  onClick,
  'aria-disabled': ariaDisabled,
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      {...buttonBehavior({ loading, type, onClick, 'aria-disabled': ariaDisabled })}
      aria-label={label}
      className={cn(buttonClasses({ variant, size, iconOnly: true }), className)}
    >
      {loading ? <Spinner size={size === 'lg' ? 'md' : 'sm'} decorative /> : icon}
    </button>
  );
}
