import { Unlink } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClasses, EmptyState } from '@/design';
import { useT } from '@/i18n';

export function NotFoundPage() {
  const t = useT();
  return (
    <main className="grid min-h-dvh place-items-center p-6">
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
    </main>
  );
}
