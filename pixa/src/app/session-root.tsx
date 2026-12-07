import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  BackendProvider,
  ClockProvider,
  createPort,
  PixaError,
  rpcKey,
  ShopScopeProvider,
  useErrorText,
  usePort,
  type Port,
  type RpcParams,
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
 * - <ClockProvider>, the database's clock (D25);
 * - `get_session`, the boot screen until it is in;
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
      <ClockProvider>
        <SessionGate adapter={adapter} persona={status.persona}>
          {children}
        </SessionGate>
      </ClockProvider>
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
 * `api.get_session` (contracts M0): the member's shop when they have one,
 * as the database picks it. A member of several shops gets the first of
 * them, asked for by `shop_id`, until the frame has a way to choose (with
 * sign-in, phase 5).
 *
 * Keyed, after `rpcKey`, by who the demo acts as and by each start over:
 * the new answer is told from the last one by its key, never by its time,
 * while the last one stays on screen until it lands.
 *
 * Each key holds its own persona's session, so a key is asked only while the
 * demo acts as its persona: the demo answers as whom it acts as when asked
 * (./session-adapter.ts). Acting as another reaches the queries before the
 * frame (a '*' change, which refetches the key on screen): asked then, the
 * last persona's key would keep the new one's session as theirs, and open
 * with it when the demo acts as them again. It keeps its last answer instead,
 * asked again once theirs.
 */
function useSessionQuery(adapter: SessionAdapter, persona: DemoPersona | null, run: number) {
  const port = usePort();
  return useQuery<SessionOutput, PixaError>({
    queryKey: [...rpcKey('get_session'), { persona, run }],
    queryFn: async ({ client, queryKey }) => {
      const ask = async (params?: RpcParams): Promise<SessionOutput> => {
        if (adapter.status().persona === persona) return (await port.rpc<SessionOutput>('get_session', params)).data;
        const kept = client.getQueryData<SessionOutput>(queryKey);
        if (kept !== undefined) return kept;
        // Never on screen: the frame has moved on to the persona the demo acts as.
        throw new PixaError({ key: 'internal_error', code: 'PORT', details: { reason: 'acting_as_another' }, retryable: true });
      };
      const mine = await ask();
      const first = mine.memberships[0];
      if (mine.active != null || mine.memberships.length < 2 || first === undefined) return mine;
      return await ask({ shop_id: first.shop_id });
    },
    placeholderData: keepPreviousData,
  });
}

function SessionGate({ adapter, persona, children }: { adapter: SessionAdapter; persona: DemoPersona | null; children: ReactNode }) {
  const t = useT();
  const toast = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Each start over is a new run: its session is a new answer, even as the same persona.
  const [run, setRun] = useState(0);
  const session = useSessionQuery(adapter, persona, run);
  const key = `${persona ?? ''}:${run}`;
  const error = useErrorText(session.data === undefined ? session.error : null);

  // The session on screen, and whose it is. The first one opens wherever the member asked for; each refetch
  // takes its place. A new persona's (here or in another tab) or a new run's changes hands only at '/', so no
  // screen ever shows to someone it is not for: once it is in, the frame goes to '/' with the last session
  // still on screen, and there the new one opens where its member starts, in a frame of its own (selling's
  // way out, an open sheet: nothing of the last member's stays).
  const [shown, setShown] = useState<{ key: string; session: SessionOutput } | null>(null);
  const landed = session.data !== undefined && !session.isPlaceholderData ? session.data : null;
  const takesOver = shown === null || (shown.key === key ? shown.session !== landed : pathname === '/');
  if (landed !== null && takesOver) setShown({ key, session: landed });
  const switching = landed !== null && shown !== null && shown.key !== key;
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
        setRun((current) => current + 1);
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
    <FrameSessionContext value={shown.session}>
      <BranchScope>
        <DemoControlsContext value={controls}>
          <Fragment key={shown.key}>{children}</Fragment>
        </DemoControlsContext>
      </BranchScope>
    </FrameSessionContext>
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
