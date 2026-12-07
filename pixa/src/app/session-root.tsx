import { Fragment, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  ActorProvider,
  BackendProvider,
  ClockProvider,
  createPort,
  ShopScopeProvider,
  useActor,
  useClockQuery,
  useErrorText,
  useRpcQuery,
  type PixaError,
  type Port,
} from '@/backend';
import { DEMO_PERSONAS } from '@/backend/adapters/pglite/client';
import { Button, useToast } from '@/design';
import type { SessionOutput } from '@/domain/session';
import { useT } from '@/i18n';
import { BootFailed, BootScreen } from './frame/boot-screen';
import { DemoControlsContext, FrameSessionContext, useActiveBranch, useFrameSession, type DemoControls, type DemoPersona } from './session';
import { sessionAdapter, type SessionAdapter } from './session-adapter';

/*
 * The frame's session (./session.ts), wired to the backend port as
 * src/backend/README.md sets it up. A lazy module, loaded with the frame:
 * the demo's adapter starts the database worker, so it never loads with
 * the entry chunk (npm run check:bundle). From the top:
 *
 * - <BackendProvider>, always, so starting over reaches the cache while the
 *   database reopens;
 * - the boot screen while the database opens the first time, or why it
 *   could not (demo_unavailable), with «أعد التحميل»;
 * - <ActorProvider> with who the demo acts as now, whose `get_session` and
 *   clock are asked for, the boot screen until they are in;
 * - <ActorProvider> again, with the actor of the session on screen: the
 *   frame's answers are all theirs (src/backend/README.md, «The actor»);
 * - <ClockProvider>, the database's clock (D25);
 * - <ShopScopeProvider> with the shop and the member's branch, only one that
 *   takes commands;
 * - the frame, with the demo's controls (acting as another persona, starting
 *   over), which open where the member now starts once their session is in.
 */

/** The demo's personas, in the order it shows them. */
const PERSONAS = Object.keys(DEMO_PERSONAS) as DemoPersona[];

const ports = new WeakMap<SessionAdapter, Port>();

/** One port per adapter, for the life of the tab: it listens to the adapter's changes. */
function portOf(adapter: SessionAdapter): Port {
  let port = ports.get(adapter);
  if (port === undefined) {
    port = createPort(adapter);
    ports.set(adapter, port);
  }
  return port;
}

export function SessionRoot({ children }: { children: ReactNode }) {
  const t = useT();
  const adapter = sessionAdapter();
  const status = useSyncExternalStore(adapter.onStatus, adapter.status);
  // Once open, the frame stays while the demo starts over: the database reopens under it, and every answer refreshes.
  const [opened, setOpened] = useState(status.state === 'ready');
  if (!opened && status.state === 'ready') setOpened(true);
  // Why it could not open: demo_unavailable, from the adapter (any other failure reads as internal_error).
  const error = useErrorText(status.state === 'failed' ? (status.error ?? status.state) : null);

  let content: ReactNode;
  if (error !== null) {
    content = <BootFailed title={error.message} fix={error.hint ?? ''} action={<ReloadButton label={t('demo.reload')} />} />;
  } else if (!opened) {
    content = <BootScreen />;
  } else {
    content = (
      <ActorProvider actor={status.actor}>
        <SessionGate adapter={adapter} persona={status.persona}>
          {children}
        </SessionGate>
      </ActorProvider>
    );
  }
  return <BackendProvider port={portOf(adapter)}>{content}</BackendProvider>;
}

function ReloadButton({ label }: { label: string }) {
  return (
    <Button variant="primary" onClick={() => window.location.reload()}>
      {label}
    </Button>
  );
}

/**
 * `api.get_session` (contracts M0), as the demo acts now (<ActorProvider>):
 * the member's shop when they have one, as the database picks it. A member
 * of several shops gets the first of them, asked for by `shop_id`, until the
 * frame has a way to choose (with sign-in, phase 5).
 */
function useSession(): { data: SessionOutput | undefined; error: PixaError | null } {
  const mine = useRpcQuery<SessionOutput>('get_session');
  const first = mine.data?.memberships[0];
  const pick = mine.data != null && mine.data.active == null && mine.data.memberships.length > 1 && first !== undefined;
  const picked = useRpcQuery<SessionOutput>('get_session', { shop_id: first?.shop_id ?? null }, { enabled: pick });
  return pick ? picked : mine;
}

function SessionGate({ adapter, persona, children }: { adapter: SessionAdapter; persona: DemoPersona | null; children: ReactNode }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Who the demo acts as now: another persona, or the same once the demo started over, is another actor.
  const actor = useActor();
  const session = useSession();
  // Their clock comes in with their session, so the frame never counts their days by another run's.
  const clock = useClockQuery();
  const error = useErrorText(session.data === undefined ? session.error : null);

  // The session on screen, and whose it is. The first one opens wherever the member asked for; each refetch
  // takes its place. A new actor's (another persona, here or in another tab, or a start over) changes hands
  // only at '/', so no screen ever shows to someone it is not for: once it is in, the frame goes to '/' with
  // the last session still on screen, and there the new one opens where its member starts, in a frame of its
  // own (selling's way out, an open sheet: nothing of the last member's stays).
  const [shown, setShown] = useState<{ actor: string | null; session: SessionOutput } | null>(null);
  const landed = session.data !== undefined && (clock.data !== undefined || clock.isError) ? session.data : null;
  const takesOver = shown === null || (shown.actor === actor ? shown.session !== landed : pathname === '/');
  if (landed !== null && takesOver) setShown({ actor, session: landed });
  const switching = landed !== null && shown !== null && shown.actor !== actor;
  useLayoutEffect(() => {
    if (switching) void navigate('/');
  }, [switching, navigate]);

  const controls = useMemo<DemoControls>(
    () => ({
      persona,
      personas: PERSONAS,
      actAs: (next) => {
        if (next === persona) return;
        adapter.setPersona(next);
        toast.success(t(`demo.actingAs.${next}`));
      },
      startOver: async () => {
        await adapter.reset();
        toast.success(t('demo.reset.done'));
      },
    }),
    [adapter, persona, t, toast],
  );

  if (error !== null) {
    return <BootFailed title={error.message} fix={error.hint ?? ''} action={<ReloadButton label={t('demo.reload')} />} />;
  }
  if (shown === null) return <BootScreen />;
  return (
    // The frame's answers are its session's actor's, until the next one takes over.
    <ActorProvider actor={shown.actor}>
      <ClockProvider>
        <FrameSessionContext value={shown.session}>
          <BranchScope>
            <DemoControlsContext value={controls}>
              <Fragment key={shown.actor}>{children}</Fragment>
            </DemoControlsContext>
          </BranchScope>
        </FrameSessionContext>
      </ClockProvider>
    </ActorProvider>
  );
}

/**
 * Where every member call runs (contracts 1.2): the active shop, and the
 * branch the member works in, only while it takes commands; the port's
 * envelope carries both (src/backend/README.md, «Scope»).
 */
function BranchScope({ children }: { children: ReactNode }) {
  const session = useFrameSession();
  const { branch } = useActiveBranch();
  return (
    <ShopScopeProvider shopId={session.active?.shop_id ?? null} branchId={branch?.operable ? branch.id : null}>
      {children}
    </ShopScopeProvider>
  );
}
