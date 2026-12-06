import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <p className="text-sm text-neutral-500">404</p>
        <h1 className="text-xl font-medium">الصفحة غير موجودة</h1>
        <Link to="/" className="underline underline-offset-4">
          العودة إلى الرئيسية
        </Link>
      </div>
    </main>
  );
}
