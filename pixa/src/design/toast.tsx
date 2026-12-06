import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { buttonClasses } from './button-classes';
import { useDesignStrings } from './strings';

/*
 * Toast, on Base UI's: a short note after an action that does not take
 * focus. One at a time (a new one replaces the last), in a polite live region
 * that F6 reaches from the keyboard. On phones and tablets it sits above the
 * tab bar and the home indicator; from lg, at the bottom on the inline end
 * (the left, in Arabic). Pages show one with useToast() (use-toast.ts).
 */

/** Holds the toasts and draws them. DesignProvider renders it once. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <ToastPrimitive.Provider limit={1}>
      {children}
      <Toaster />
    </ToastPrimitive.Provider>
  );
}

function Toaster() {
  const strings = useDesignStrings();
  const { toasts } = ToastPrimitive.useToastManager();
  return (
    <ToastPrimitive.Portal>
      <ToastPrimitive.Viewport
        data-slot="toast-viewport"
        aria-label={strings.notifications}
        className="fixed inset-x-4 bottom-above-tab-bar z-60 grid justify-items-center outline-none lg:start-auto lg:end-6 lg:bottom-6 lg:w-96"
      >
        {/* All in one grid cell: the note leaving fades out where the new one fades in, with no jump. */}
        {toasts.map((toast) => (
          <ToastPrimitive.Root
            key={toast.id}
            toast={toast}
            data-slot="toast"
            className="col-start-1 row-start-1 flex w-full max-w-dialog items-start gap-3 self-end rounded-18 bg-panel py-2 ps-4 pe-2 text-ink shadow-float transition duration-sheet data-ending-style:translate-y-2 data-ending-style:opacity-0 data-limited:hidden data-starting-style:translate-y-2 data-starting-style:opacity-0"
          >
            <span className="flex pt-2">
              {toast.type === 'error' ? (
                <CircleAlert className="text-bad" aria-hidden />
              ) : (
                <CircleCheck className="text-ok" aria-hidden />
              )}
            </span>
            <ToastPrimitive.Content className="flex min-w-0 flex-1 flex-col gap-1 py-2">
              <ToastPrimitive.Title className="text-15 font-semibold" />
              <ToastPrimitive.Description className="text-13 text-ink-2" />
              <ToastPrimitive.Action className={cn(buttonClasses({ variant: 'secondary' }), 'mt-2 self-start')} />
            </ToastPrimitive.Content>
            {/* Base UI hides the close button from screen readers until the stack is
                hovered or focused, for stacks of toasts. There is only ever one here, and an
                error stays until it is closed: its close button is always a real control. */}
            <ToastPrimitive.Close
              aria-label={strings.close}
              aria-hidden={false}
              className={buttonClasses({ variant: 'quiet', iconOnly: true })}
            >
              <X />
            </ToastPrimitive.Close>
          </ToastPrimitive.Root>
        ))}
      </ToastPrimitive.Viewport>
    </ToastPrimitive.Portal>
  );
}
