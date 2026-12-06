import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog';
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { useDesignStrings } from './strings';
import { dialogBackdropClasses, dialogPopupClasses, dialogViewportClasses } from './ui/dialog';

export interface ConfirmDialogProps {
  /** The question, naming what it acts on: «أقفل وردية فهد؟». */
  title: ReactNode;
  /**
   * The consequence, in a sentence: what changes, and what can no longer be
   * undone. «تعدّ الدرج بعد الإقفال، ولا تُفتح الوردية بعده.» Required: a
   * confirmation that does not say what happens next is a speed bump.
   */
  description: ReactNode;
  /**
   * The exact action, as on the button that opened it: «أقفل الوردية»,
   * «احذف المنتج». Never «موافق» or «نعم».
   */
  confirmLabel: string;
  /** The way back. «تراجع» by default. */
  cancelLabel?: string;
  /**
   * The action destroys something that cannot be brought back. The confirm
   * button is then a plain (secondary) button, not orange, and focus starts
   * on the way back (README, «ConfirmDialog»).
   */
  destructive?: boolean;
  /**
   * Runs the action. When it returns a promise, the button shows that it is
   * busy and the dialog stays open until it settles: it closes on success,
   * and stays open on failure, so the page can say what went wrong.
   */
  onConfirm: () => void | Promise<unknown>;
  /** The button that opens it, when the page does not control `open`. */
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** More about the action (a count, an amount) between the text and the buttons. */
  children?: ReactNode;
  className?: string;
}

/** Labels that confirm nothing in particular. */
const vagueLabels = new Set(['موافق', 'نعم', 'تأكيد', 'أكّد', 'ok', 'yes', 'confirm']);

/**
 * «Are you sure?» for actions that are hard or impossible to undo: closing a
 * shift, deleting a product, refunding a sale. It is an alert dialog: it
 * interrupts, it must be answered, and a click outside does not dismiss it.
 *
 *   <ConfirmDialog
 *     trigger={<Button>أقفل الوردية</Button>}
 *     title="أقفل وردية فهد؟"
 *     description="تعدّ الدرج بعد الإقفال، ولا تُفتح الوردية بعده."
 *     confirmLabel="أقفل الوردية"
 *     onConfirm={closeShift}
 *   />
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  onConfirm,
  trigger,
  open,
  onOpenChange,
  children,
  className,
}: ConfirmDialogProps) {
  const strings = useDesignStrings();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const isOpen = open ?? uncontrolledOpen;

  if (import.meta.env.DEV && vagueLabels.has(confirmLabel.trim().toLowerCase())) {
    console.warn(`ConfirmDialog: «${confirmLabel}» does not name the action. Use the action's own verb, as on the button that opened it.`);
  }

  function setOpen(next: boolean) {
    // While the action runs, the dialog cannot be dismissed.
    if (!next && pending) return;
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  async function confirm() {
    const result = onConfirm();
    if (!(result instanceof Promise)) {
      setOpen(false);
      return;
    }
    setPending(true);
    try {
      await result;
      setPending(false);
      if (open === undefined) setUncontrolledOpen(false);
      onOpenChange?.(false);
    } catch {
      // The page reports the failure (a toast that says how to fix it); the dialog stays.
      setPending(false);
    }
  }

  return (
    <AlertDialogPrimitive.Root open={isOpen} onOpenChange={(next) => setOpen(next)}>
      {trigger ? <AlertDialogPrimitive.Trigger data-slot="confirm-dialog-trigger" render={trigger} /> : null}
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Backdrop data-slot="confirm-dialog-backdrop" className={dialogBackdropClasses} />
        <AlertDialogPrimitive.Viewport className={dialogViewportClasses}>
          <AlertDialogPrimitive.Popup
            data-slot="confirm-dialog"
            data-destructive={destructive || undefined}
            // A destructive action starts on the way back (APG alert dialog); any other on the action.
            initialFocus={destructive ? cancelRef : confirmRef}
            className={cn(dialogPopupClasses, className)}
          >
            <div className="flex flex-col gap-2">
              <AlertDialogPrimitive.Title className="text-20 font-semibold">{title}</AlertDialogPrimitive.Title>
              <AlertDialogPrimitive.Description className="text-15 text-ink-2">{description}</AlertDialogPrimitive.Description>
            </div>
            {children}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <AlertDialogPrimitive.Close
                disabled={pending}
                render={<Button ref={cancelRef}>{cancelLabel ?? strings.cancel}</Button>}
              />
              <Button
                ref={confirmRef}
                variant={destructive ? 'secondary' : 'primary'}
                loading={pending}
                onClick={() => void confirm()}
              >
                {confirmLabel}
              </Button>
            </div>
          </AlertDialogPrimitive.Popup>
        </AlertDialogPrimitive.Viewport>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
