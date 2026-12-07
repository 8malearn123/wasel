import { useEffect } from 'react';
import { useMatches } from 'react-router';
import { useAccess } from '@/design';
import { roleOf } from '@/domain/session';
import { useT } from '@/i18n';
import { useFrameSession } from '../session';
import type { NavLink } from './nav';
import { screenById, type LayoutRole, type ScreenDef } from './registry';

/** What the frame puts in each screen's route `handle`. */
export interface ScreenHandle {
  screen: string;
}

function isScreenHandle(handle: unknown): handle is ScreenHandle {
  return typeof handle === 'object' && handle !== null && typeof (handle as { screen?: unknown }).screen === 'string';
}

/** The registry's screen at this address, or null: the start, or an address that names none. */
export function useCurrentScreen(): ScreenDef | null {
  const handle = useMatches().at(-1)?.handle;
  return isScreenHandle(handle) ? (screenById(handle.screen) ?? null) : null;
}

/** How the frame lays out for the member: their built-in role, or `custom` (ia.md). Never for access. */
export function useLayoutRole(): LayoutRole {
  const session = useFrameSession();
  const { isOwner } = useAccess();
  return roleOf(session, isOwner);
}

/** The browser tab's title: «المخزون · PIXA», from the screen's one name. */
export function useDocumentTitle(screen: string): void {
  const t = useT();
  useEffect(() => {
    document.title = t('frame.documentTitle', { screen });
  }, [t, screen]);
}

/** The name a link is read by: with «، إضافة غير مفعّلة» when it carries the owner's «+»; else its own text. */
export function useNavLabel(): (link: NavLink, name: string) => string | undefined {
  const t = useT();
  return (link, name) => (link.plus === null ? undefined : t('frame.notAdded', { section: name }));
}
