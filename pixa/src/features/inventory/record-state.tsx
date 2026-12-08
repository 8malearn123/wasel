import { Button, ErrorState, PageHeader, Spinner } from '@/design';
import { useI18n, type ErrorText } from '@/i18n';

export interface RecordPendingProps {
  /** What the page is, until its record names it: «الجهاز». */
  title: string;
  back: { to: string; label: string };
  /** Why it could not load; null while it loads. */
  error: ErrorText | null;
  /** Asks again, for an error a retry can fix. */
  onRetry?: () => void;
}

/**
 * A record's page before its record is in: the page's h1 (where focus lands
 * after navigating) and the way back, over the spinner or what failed.
 */
export function RecordPending({ title, back, error, onRetry }: RecordPendingProps) {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={title} back={back} className="py-2" />
      {error ? (
        <ErrorState
          className="rounded-18 bg-panel"
          title={error.message}
          fix={error.hint ?? ''}
          action={onRetry ? <Button onClick={onRetry}>{t('actions.retry.label')}</Button> : null}
        />
      ) : (
        <div className="flex justify-center py-10">
          <Spinner size="lg" />
        </div>
      )}
    </>
  );
}
