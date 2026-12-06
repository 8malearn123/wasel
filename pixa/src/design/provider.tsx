import { DirectionProvider } from '@base-ui/react/direction-provider';
import { LucideProvider } from 'lucide-react';
import type { ReactNode } from 'react';
import { DesignStringsContext, type DesignStrings } from './strings';
import { ToastProvider } from './toast';
import { TooltipProvider } from './ui/tooltip';

export interface DesignProviderProps {
  /** Text direction for keyboard behavior in menus and tabs. PIXA is Arabic-first. */
  direction?: 'rtl' | 'ltr';
  strings: DesignStrings;
  children: ReactNode;
}

/**
 * Everything the design system needs once, at the root of the app: the text
 * direction for Base UI, the design system's few strings, the tooltips' shared
 * delay, the toasts' region, and Lucide's defaults (20px icons at a 1.75
 * stroke, as on the board).
 */
export function DesignProvider({ direction = 'rtl', strings, children }: DesignProviderProps) {
  return (
    <DirectionProvider direction={direction}>
      <DesignStringsContext.Provider value={strings}>
        <LucideProvider size={20} strokeWidth={1.75}>
          <TooltipProvider>
            <ToastProvider>{children}</ToastProvider>
          </TooltipProvider>
        </LucideProvider>
      </DesignStringsContext.Provider>
    </DirectionProvider>
  );
}
