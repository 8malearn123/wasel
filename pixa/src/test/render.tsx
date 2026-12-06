import { render, type RenderOptions } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { designStrings } from '@/app/design-strings';
import { DesignProvider } from '@/design/provider';
import type { DesignStrings } from '@/design/strings';

/** The design system's strings, as a test sees them: the app's own Arabic. */
export const testStrings: DesignStrings = designStrings;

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
