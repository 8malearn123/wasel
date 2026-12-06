import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { DesignProvider } from '@/design';
import { designStrings } from './design-strings';

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <DesignProvider strings={designStrings}>{children}</DesignProvider>
    </QueryClientProvider>
  );
}
