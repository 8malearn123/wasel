import { isRouteErrorResponse, useRouteError } from 'react-router';
import { buttonClasses, ErrorState } from '@/design';
import { useT } from '@/i18n';
import { NotFoundPage } from './not-found-page';

export function RouteErrorPage() {
  const t = useT();
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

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
