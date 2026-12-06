import { Spinner } from '@/design';

/** The whole screen while a page's code loads. */
export function RouteLoading() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-ink-2">
      <Spinner size="lg" />
    </main>
  );
}
