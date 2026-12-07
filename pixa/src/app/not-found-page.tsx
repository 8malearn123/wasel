import { Unlink } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClasses, EmptyState } from '@/design';
import { useT } from '@/i18n';

/** That the address names nothing, and the way home. Inside the frame, or on a page of its own. */
export function NotFoundContent() {
  const t = useT();
  return (
    <EmptyState
      headingLevel={1}
      icon={<Unlink />}
      title={t('shell.notFound.title')}
      description={t('shell.notFound.description')}
      action={
        <Link to="/" className={buttonClasses()}>
          {t('shell.notFound.action')}
        </Link>
      }
    />
  );
}

/** The 404 on a page of its own, where the frame cannot show (a route that failed with 404). */
export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <NotFoundContent />
    </main>
  );
}
