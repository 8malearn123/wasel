import { useEffect, useEffectEvent } from 'react';
import { useToast } from '@/design';
import { useT } from '@/i18n';

/** How often an open tab asks for a new version: a till stays open all day. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * v2's service worker (scripts/pwa.ts), registered once the page has loaded,
 * in production builds only. When a new version has installed, a note says
 * so: «نسخة جديدة من PIXA جاهزة», with «حدّث», which switches to it and
 * reloads. Never on its own: a sale in progress is not reloaded under the
 * cashier's hands. The note stays until then, or until another replaces it;
 * the next visit says it again.
 */
export function PwaUpdates() {
  const t = useT();
  const toast = useToast();
  const offer = useEffectEvent((update: () => void) => {
    toast.success(t('frame.update.ready'), {
      stay: true,
      action: { label: t('frame.update.action'), onClick: update },
    });
  });

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    void import('virtual:pwa-register').then(({ registerSW }) => {
      if (stopped) return;
      const update = registerSW({
        onNeedRefresh: () => offer(() => void update(true)),
        onRegisteredSW: (_url, registration) => {
          if (registration === undefined || stopped) return;
          timer = setInterval(() => {
            if (navigator.onLine) registration.update().catch(() => undefined);
          }, CHECK_EVERY_MS);
        },
      });
    });
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  return null;
}
