import { render, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { designStrings } from '@/app/design-strings';
import { DesignProvider } from '@/design/provider';
import type { DesignStrings } from '@/design/strings';
import { createFormat, createTranslator } from '@/i18n';
import { ar } from '@/i18n/catalogs/ar';
import { FSI, LRI, PDI } from '@/i18n/bidi';

/** The design system's strings, as a test sees them: the app's own Arabic. */
export const testStrings: DesignStrings = designStrings(createTranslator('ar', ar), createFormat('ar', ar));

/**
 * Matches an accessible name or a text, ignoring the bidi isolates t() puts
 * around values that could move («اختر ⁨الفاتورة 1024⁩»):
 * `getByRole('checkbox', { name: bare('اختر الفاتورة 1024') })`.
 */
export function bare(expected: string): (text: string) => boolean {
  return (text) => [...text].filter((char) => char !== FSI && char !== LRI && char !== PDI).join('') === expected;
}

export interface DesignRenderOptions extends Omit<RenderOptions, 'wrapper'> {
  /**
   * Renders inside a router at this URL, for components that keep their state
   * in the URL (DataTable, FilterBar): `{ url: '/?q=أحمد&sort=-date' }`.
   */
  url?: string;
}

/** render(), inside the <DesignProvider> the app wraps everything in. */
export function renderWithDesign(ui: ReactElement, { url, ...options }: DesignRenderOptions = {}) {
  function Wrapper({ children }: { children: ReactNode }) {
    const designed = <DesignProvider strings={testStrings}>{children}</DesignProvider>;
    return url === undefined ? designed : <MemoryRouter initialEntries={[url]}>{designed}</MemoryRouter>;
  }
  return render(ui, { wrapper: Wrapper, ...options });
}
