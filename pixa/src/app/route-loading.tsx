import { useEffect, useState } from 'react';
import { Spinner } from '@/design';
import { useT } from '@/i18n';
import { BrandLockup } from './frame/brand';

/** How long a launch can take before the screen says it is still working. */
const PATIENCE_MS = 500;

/**
 * Whether this page has been loading for PATIENCE_MS. Counted from the
 * navigation (performance.now()), not from the screen's mount, so every
 * launch screen of one load agrees: the code's, the database's, the session's.
 */
function usePastPatience(): boolean {
  const [past, setPast] = useState(() => performance.now() >= PATIENCE_MS);
  useEffect(() => {
    if (past) return;
    const timer = setTimeout(() => setPast(true), PATIENCE_MS - performance.now());
    return () => clearTimeout(timer);
  }, [past]);
  return past;
}

/**
 * The whole screen while the app opens: PIXA's mark at once, then, if it
 * takes longer than half a second, the one loader and `line`, what it is
 * waiting for. A quick start shows the mark alone, never a flash of both.
 */
export function LaunchScreen({ line }: { line?: string }) {
  const t = useT();
  const late = usePastPatience();
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-6">
        <BrandLockup height={48} />
        {/* Here from the start, filled later: a status that appears already filled is not always read out. */}
        <p role="status" className="flex min-h-6 items-center gap-2 text-15 text-ink-2">
          {late ? (
            <>
              <Spinner decorative />
              {line ?? <span className="sr-only">{t('design.loading')}</span>}
            </>
          ) : null}
        </p>
      </div>
    </main>
  );
}

/** The whole screen while a page's code loads. */
export function RouteLoading() {
  return <LaunchScreen />;
}
