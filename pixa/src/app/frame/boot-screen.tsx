import type { ReactNode } from 'react';
import { ErrorState } from '@/design';
import { useT } from '@/i18n';
import { LaunchScreen } from '../route-loading';
import { BrandLockup } from './brand';

/**
 * The frame until its session is in (../session-root.tsx): the session's
 * code, the demo's database opening (about 3 seconds the first time, its
 * engine and snapshot; a fifth of a second after), then `get_session`.
 * One screen for all three, so nothing flickers between them.
 */
export function BootScreen() {
  const t = useT();
  return <LaunchScreen line={t('demo.boot')} />;
}

/** The session could not start: the database would not open here (demo_unavailable), say. What happened, and the one way on. */
export function BootFailed({ title, fix, action }: { title: string; fix: string; action: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-2">
        <BrandLockup height={48} />
        <ErrorState headingLevel={1} title={title} fix={fix} action={action} />
      </div>
    </main>
  );
}
