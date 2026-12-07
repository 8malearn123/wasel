import { Navigate } from 'react-router';
import { useAccess } from '@/design';
import { useT } from '@/i18n';
import { useCurrentScreen, useLayoutRole } from './frame-hooks';
import { sectionLanding, startPath } from './nav';
import { Forbidden } from './page-shell';

/** `/v2`: where the member starts (ia.md, «يبدأ في»). */
export function StartRedirect() {
  const access = useAccess();
  const role = useLayoutRole();
  return <Navigate replace to={startPath(role, access)} />;
}

/** A section's own address (`/inventory`): its first tab the member can open, or why they cannot. */
export function SectionRedirect() {
  const t = useT();
  const access = useAccess();
  const screen = useCurrentScreen();
  if (screen === null) return null;
  const landing = sectionLanding(screen.section, access);
  return landing === null ? <Forbidden title={t(screen.title)} /> : <Navigate replace to={landing} />;
}
