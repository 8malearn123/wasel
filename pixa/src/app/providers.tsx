import { QueryClientProvider } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { createQueryClient } from '@/backend';
import { DesignProvider } from '@/design';
import { I18nProvider, useI18n } from '@/i18n';
import { designStrings } from './design-strings';

export function AppProviders({ children }: { children: ReactNode }) {
  // A refusal shows at once; only a transport failure is asked again (src/backend/query-client.ts).
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <LocalizedDesign>{children}</LocalizedDesign>
      </I18nProvider>
    </QueryClientProvider>
  );
}

/** The design system in the app's language: its direction, its words from the catalog, and its formatters. */
function LocalizedDesign({ children }: { children: ReactNode }) {
  const { direction, t, format } = useI18n();
  const strings = useMemo(() => designStrings(t, format), [t, format]);
  return (
    <DesignProvider direction={direction} strings={strings}>
      {children}
    </DesignProvider>
  );
}
