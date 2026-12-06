import { Unlink } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClasses, EmptyState } from '@/design';

export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        headingLevel={1}
        icon={<Unlink />}
        title="الصفحة غير موجودة"
        description="ربما تغيّر الرابط أو حُذفت الصفحة."
        action={
          <Link to="/" className={buttonClasses()}>
            العودة إلى الرئيسية
          </Link>
        }
      />
    </main>
  );
}
