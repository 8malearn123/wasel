import { CircleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { FieldContext, type FieldControlProps } from './field-context';

export interface FieldProps {
  label: ReactNode;
  /** Help that stays under the field: the expected format, or why it is asked. */
  hint?: ReactNode;
  /**
   * What went wrong and how to fix it, in one or two short sentences, without
   * technical terms: «رقم الجوال ناقص. اكتب 10 أرقام تبدأ بـ05». Marks the
   * control invalid.
   */
  error?: ReactNode;
  required?: boolean;
  /**
   * Read by screen readers but not shown, for a field whose purpose shows
   * otherwise: the scan field at the top of «البيع», with its icon and
   * placeholder.
   */
  hideLabel?: boolean;
  /**
   * Reads the error out the moment it appears (role="alert"), for a field
   * that shows one while focus stays put: a scan that is not an IMEI.
   */
  announceError?: boolean;
  /** The control: an <Input> (or any control that reads `useFieldControl`). */
  children: ReactNode;
  /** The control's id, when the page needs to know it. */
  id?: string;
  className?: string;
}

/** A label, a control, a hint and an error, wired together for screen readers. */
export function Field({ label, hint, error, required, hideLabel, announceError, children, id, className }: FieldProps) {
  const generated = useId();
  const controlId = id ?? `field-${generated}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const hasError = error !== undefined && error !== null && error !== false;
  const describedBy = [hasError ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined;

  const control: FieldControlProps = {
    id: controlId,
    'aria-describedby': describedBy,
    'aria-invalid': hasError ? true : undefined,
    required,
  };

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <label htmlFor={controlId} className={cn('text-13 font-medium text-ink', hideLabel && 'sr-only')}>
        {label}
      </label>
      <FieldContext value={control}>{children}</FieldContext>
      {hasError ? (
        <p id={errorId} role={announceError ? 'alert' : undefined} className="flex items-start gap-1 text-13 text-bad">
          {/* As tall as the first line, so the icon sits on it when the message wraps. */}
          <span className="flex h-5 shrink-0 items-center">
            <CircleAlert size={16} aria-hidden />
          </span>
          <span>{error}</span>
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-13 text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
