import { ConfirmDialog } from '@/design';
import { useT } from '@/i18n';
import type { DemoControls } from '../session';

/**
 * «ابدأ الديمو من جديد؟» (./account.tsx): it cannot be undone, so it asks
 * first, the way back focused. Its own chunk, loaded the first time it is
 * asked for.
 */
export function StartOverDialog({
  demo,
  open,
  onOpenChange,
  onDone,
}: {
  demo: DemoControls;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After the demo has started over. */
  onDone?: () => void;
}) {
  const t = useT();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      destructive
      title={t('demo.resetConfirm.title')}
      description={t('demo.resetConfirm.description')}
      confirmLabel={t('demo.reset.label')}
      onConfirm={async () => {
        await demo.startOver();
        onDone?.();
      }}
    />
  );
}
