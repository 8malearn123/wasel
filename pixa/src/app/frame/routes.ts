import type { RouteObject } from 'react-router';
import type { ScreenHandle } from './frame-hooks';
import { FrameRoot } from './frame-root';
import { NotFoundScreen } from './page-shell';
import { SectionRedirect, StartRedirect } from './redirects';
import { screens, type ScreenDef } from './registry';

const placeholder = async () => (await import('./screen-placeholder')).ScreenPlaceholder;

function screenRoute(screen: ScreenDef): RouteObject {
  const handle: ScreenHandle = { screen: screen.id };
  const path = screen.path.slice(1);
  if (screen.index === 'first-tab') return { path, handle, Component: SectionRedirect };
  // Every screen is its own chunk, loaded the first time it opens.
  return { path, handle, lazy: async () => ({ Component: await (screen.load ?? placeholder)() }) };
}

/**
 * The frame and every screen in it, made from the registry: `/v2` leads to
 * the member's start, each screen is a lazy route, and an address that
 * names none is «الصفحة غير موجودة» inside the frame.
 */
export const frameRoute: RouteObject = {
  Component: FrameRoot,
  children: [{ index: true, Component: StartRedirect }, ...screens.map(screenRoute), { path: '*', Component: NotFoundScreen }],
};
