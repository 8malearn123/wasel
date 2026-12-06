import { isRouteErrorResponse, useRouteError } from 'react-router';
import { buttonClasses, ErrorState } from '@/design';
import { NotFoundPage } from './not-found-page';

export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <ErrorState
        headingLevel={1}
        title="حدث خطأ غير متوقع"
        fix="أعد تحميل PIXA. وإن تكرر الخطأ، فأخبرنا بما كنت تفعله قبله."
        action={
          <a href={import.meta.env.BASE_URL} className={buttonClasses({ variant: 'primary' })}>
            إعادة تحميل PIXA
          </a>
        }
      />
    </main>
  );
}
