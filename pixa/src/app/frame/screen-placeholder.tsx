import { useParams } from 'react-router';
import { EmptyState } from '@/design';
import { useT } from '@/i18n';
import { useCurrentScreen } from './frame-hooks';

/**
 * A screen not built yet (plan 2.5): its name, and that it comes in a later
 * stage. The frame around it already gives it its title, tabs and gates.
 * Its own chunk, shared by every screen that has none yet.
 */
export function ScreenPlaceholder() {
  const t = useT();
  const params = useParams();
  const screen = useCurrentScreen();
  if (screen === null) return null;
  const Icon = screen.icon;
  const title = t(screen.paramTitle?.(params) ?? screen.title);
  return (
    <div data-slot="screen-placeholder" className="rounded-18 bg-panel">
      <EmptyState icon={<Icon />} title={t('frame.placeholder.title', { screen: title })} description={t('frame.placeholder.description')} />
    </div>
  );
}
