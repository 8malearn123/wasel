import { createBrowserRouter, type RouteObject } from 'react-router';
import { HomePage } from './home-page';
import { NotFoundPage } from './not-found-page';
import { RouteErrorPage } from './route-error-page';
import { RouteLoading } from './route-loading';

export const routes: RouteObject[] = [
  {
    path: '/',
    errorElement: <RouteErrorPage />,
    // Shown while a lazy route's code loads on the first visit.
    hydrateFallbackElement: <RouteLoading />,
    children: [
      { index: true, element: <HomePage /> },
      {
        // The design system's gallery (plan 2.4): a page per part, each in its own chunk.
        path: 'dev/ui',
        lazy: async () => {
          const { GalleryPage } = await import('./dev/gallery-page');
          return { Component: GalleryPage };
        },
        children: [
          {
            index: true,
            lazy: async () => ({ Component: (await import('./dev/foundations')).Foundations }),
          },
          {
            path: 'components',
            lazy: async () => ({ Component: (await import('./dev/components-demo')).ComponentsDemo }),
          },
          {
            path: 'surfaces',
            lazy: async () => ({ Component: (await import('./dev/surfaces-demo')).SurfacesDemo }),
          },
          {
            path: 'lists',
            lazy: async () => ({ Component: (await import('./dev/lists-demo')).ListsDemo }),
          },
          {
            path: 'server-lists',
            lazy: async () => ({ Component: (await import('./dev/lists-demo')).ServerListsDemo }),
          },
          {
            path: 'overlays',
            lazy: async () => ({ Component: (await import('./dev/overlays-demo')).OverlaysDemo }),
          },
          {
            path: 'input',
            lazy: async () => ({ Component: (await import('./dev/input-demo')).InputDemo }),
          },
          {
            path: 'access',
            lazy: async () => ({ Component: (await import('./dev/access-demo')).AccessDemo }),
          },
        ],
      },
      {
        // The demo's database in this browser (plan 3.4). Its own chunk; PGlite
        // itself only ever loads in the database worker.
        path: 'dev/demo',
        lazy: async () => {
          const { DemoPage } = await import('./dev/demo-page');
          return { Component: DemoPage };
        },
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

/**
 * Vite's BASE_URL is '/v2/'. React Router needs it without the trailing slash:
 * with basename '/v2/', the URL '/v2' would not match and nothing would render.
 */
export function toRouterBasename(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function createAppRouter() {
  return createBrowserRouter(routes, {
    basename: toRouterBasename(import.meta.env.BASE_URL),
  });
}
