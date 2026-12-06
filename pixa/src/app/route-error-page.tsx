import { isRouteErrorResponse, useRouteError } from 'react-router';
import { NotFoundPage } from './not-found-page';

export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

  return (
    <main role="alert" className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <h1 className="text-xl font-medium">حدث خطأ غير متوقع</h1>
        <a href={import.meta.env.BASE_URL} className="underline underline-offset-4">
          إعادة تحميل PIXA
        </a>
      </div>
    </main>
  );
}
