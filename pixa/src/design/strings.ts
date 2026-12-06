import { createContext, useContext } from 'react';

/**
 * The few words the design system needs inside its own components (an
 * accessible name, a «copied» confirmation). Components hard-code no
 * user-facing text: the app passes these through <DesignProvider>, and plan
 * 2.6 fills them from the translation catalog.
 */
export interface DesignStrings {
  /** Read after every amount, for the Riyal sign: «ريال». */
  currency: string;
  /** The copy button's name (ImeiChip). */
  copy: string;
  /** Announced when the copy worked. */
  copied: string;
  /** Announced when the browser refused to copy; says how to do it by hand. */
  copyFailed: string;
  /** The name of a Spinner that stands on its own. */
  loading: string;
  /** The close button of dialogs and sheets. */
  close: string;
}

export const DesignStringsContext = createContext<DesignStrings | null>(null);

export function useDesignStrings(): DesignStrings {
  const strings = useContext(DesignStringsContext);
  if (!strings) {
    throw new Error('PIXA design: wrap the app (or the test) in <DesignProvider strings={…}>.');
  }
  return strings;
}
