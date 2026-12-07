import { useState } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { buttonClasses, ErrorState } from '@/design';
import { useT } from '@/i18n';
import { isChunkLoadError, reloadForChunk } from './chunk-reload';
import { NotFoundPage } from './not-found-page';
import { RouteLoading } from './route-loading';

/**
 * What a route could not render. A chunk of a build a deploy replaced loads
 * the page again, once, with the loading screen meanwhile (./chunk-reload.ts);
 * anything else, or a chunk failing again right after, is «حدث خطأ غير
 * متوقع» with «أعد تحميل PIXA».
 */
export function RouteErrorPage() {
  const t = useT();
  const error = useRouteError();
  // Decided once for this error: the reload is under way, or it was tried a moment ago.
  const [reloading] = useState(() => isChunkLoadError(error) && reloadForChunk());
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  if (reloading) return <RouteLoading />;

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <ErrorState
        headingLevel={1}
        title={t('shell.routeError.title')}
        fix={t('shell.routeError.fix')}
        action={
          <a href={import.meta.env.BASE_URL} className={buttonClasses({ variant: 'primary' })}>
            {t('shell.routeError.action')}
          </a>
        }
      />
    </main>
  );
}
