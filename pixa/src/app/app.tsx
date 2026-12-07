import { RouterProvider } from 'react-router/dom';
import { AppProviders } from './providers';
import { PwaUpdates } from './pwa-updates';
import { createAppRouter } from './router';

const router = createAppRouter();

export function App() {
  return (
    <AppProviders>
      <RouterProvider router={router} />
      <PwaUpdates />
    </AppProviders>
  );
}
