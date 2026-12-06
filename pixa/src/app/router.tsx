import { createBrowserRouter, type RouteObject } from 'react-router';
import { HomePage } from './home-page';
import { NotFoundPage } from './not-found-page';
import { RouteErrorPage } from './route-error-page';

export const routes: RouteObject[] = [
  {
    path: '/',
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <HomePage /> },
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
