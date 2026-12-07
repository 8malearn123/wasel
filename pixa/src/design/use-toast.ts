import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import { useMemo, type ReactNode } from 'react';

/** How long a success note stays. Errors stay until closed: they hold instructions. */
const SUCCESS_MS = 4000;

export type ToastType = 'success' | 'error';

let nextId = 0;

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastApi {
  /**
   * The action, done, in the words of its button: «احفظ» → «حُفظ», «أقفل
   * الوردية» → «أُقفلت الوردية». It leaves after four seconds; with `stay`,
   * when closed or replaced (news that waits on the member, as a new version).
   */
  success: (title: string, options?: { description?: ReactNode; action?: ToastAction; stay?: boolean }) => void;
  /**
   * What happened, and how to fix it. No apology, no error code. It stays
   * until it is closed or replaced, so there is time to read it.
   */
  error: (title: string, fix: ReactNode, options?: { action?: ToastAction }) => void;
  /** Closes the toast on screen, if there is one. */
  dismiss: () => void;
}

/**
 * Shows toasts (toast.tsx draws them). Needs the ToastProvider that
 * DesignProvider puts at the root.
 *
 *   const toast = useToast();
 *   toast.success('حُفظ');
 *   toast.error('تعذّر حفظ المنتج', 'تأكد من الاتصال، ثم احفظ مرة أخرى.');
 */
export function useToast(): ToastApi {
  const manager = ToastPrimitive.useToastManager();
  return useMemo<ToastApi>(() => {
    function show(type: ToastType, title: string, description: ReactNode, timeout: number, action?: ToastAction) {
      nextId += 1;
      const id = `pixa-toast-${nextId}`;
      // One at a time: the new note replaces the last (as Material's snackbar
      // does), rather than queueing behind it and bringing it back later.
      manager.close();
      manager.add({
        id,
        title,
        description,
        type,
        timeout,
        // The action does its work, then the toast has said what it had to.
        actionProps: action
          ? {
              children: action.label,
              onClick: () => {
                action.onClick();
                manager.close(id);
              },
            }
          : undefined,
      });
    }
    return {
      success: (title, options) => show('success', title, options?.description, options?.stay ? 0 : SUCCESS_MS, options?.action),
      error: (title, fix, options) => show('error', title, fix, 0, options?.action),
      dismiss: () => manager.close(),
    };
  }, [manager]);
}
