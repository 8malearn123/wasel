import { render, type RenderOptions } from '@testing-library/react';
import type { ReactElement } from 'react';
import { DesignProvider } from '@/design/provider';
import type { DesignStrings } from '@/design/strings';

/** The design system's strings, as a test sees them. */
export const testStrings: DesignStrings = {
  currency: 'ريال',
  copy: 'انسخ الرقم',
  copied: 'نُسخ الرقم',
  copyFailed: 'تعذّر النسخ. الرقم محدد، فانسخه يدويًا.',
  loading: 'جارٍ التحميل',
  close: 'أغلق',
};

/** render(), inside the <DesignProvider> the app wraps everything in. */
export function renderWithDesign(ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) {
  return render(ui, {
    wrapper: ({ children }) => <DesignProvider strings={testStrings}>{children}</DesignProvider>,
    ...options,
  });
}
