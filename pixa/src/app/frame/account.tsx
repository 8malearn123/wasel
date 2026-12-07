import { Languages, LogOut, RotateCcw } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/design';
import { activeMembership, isSystemRole } from '@/domain/session';
import { useT } from '@/i18n';
import { useDemoControls, useFrameSession, useFrameSignOut, type DemoControls } from '../session';
import { useLanguageSwitch } from '../use-language-switch';
import { useLayoutRole } from './frame-hooks';

// Asked for rarely: it loads the first time.
const StartOverDialog = lazy(async () => ({ default: (await import('./start-over-dialog')).StartOverDialog }));

/**
 * The member's name and role as the frame shows them: a built-in role by its
 * name, a custom one by the shop's. `where`: the role, then the shop it is
 * in, the one line that says which shop the frame is working in.
 */
function useWho(): { name: string; role: string; where: string } {
  const t = useT();
  const session = useFrameSession();
  const layoutRole = useLayoutRole();
  const membership = activeMembership(session);
  const role = membership?.role ?? '';
  const roleName = layoutRole === 'owner' ? t('roles.owner') : isSystemRole(role) ? t(`roles.${role}`) : role;
  return {
    name: session.user.name,
    role: roleName,
    where: membership === undefined ? roleName : `${roleName} · ${membership.shop_name}`,
  };
}

/** The first letter of a name, for its circle. */
function initial(name: string): string {
  return Array.from(name.trim())[0] ?? '';
}

function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-15 font-semibold text-ink">
      {initial(name)}
    </span>
  );
}

/** Starting the demo over, once asked: null until then, so its dialog loads only when it is wanted. */
function useStartOver(demo: DemoControls | null, onDone?: () => void) {
  const [open, setOpen] = useState<boolean | null>(null);
  const dialog =
    demo === null || open === null ? null : (
      <Suspense fallback={null}>
        <StartOverDialog demo={demo} open={open} onOpenChange={setOpen} onDone={onDone} />
      </Suspense>
    );
  return { ask: () => setOpen(true), dialog };
}

/**
 * The account, at the foot of the sidebar: who is signed in and their role.
 * Its menu, in the demo, acts as another of the demo's personas (the one
 * acting now ticked) and starts the demo over; then the language; and
 * signing out where there is a sign-in, which the demo has not (contracts,
 * «الديمو»).
 */
export function AccountMenu() {
  const t = useT();
  const who = useWho();
  const language = useLanguageSwitch();
  const signOut = useFrameSignOut();
  const demo = useDemoControls();
  const startOver = useStartOver(demo);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-12 px-2 text-start transition-colors hover:bg-ink/5">
          <Avatar name={who.name} />
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-15 font-semibold text-ink">{who.name}</span>
            <span className="truncate text-13 text-ink-2">{who.where}</span>
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start">
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              {who.name} · {who.role}
            </DropdownMenuLabel>
            {demo === null ? null : (
              <>
                <DropdownMenuRadioGroup
                  value={demo.persona}
                  onValueChange={(persona: unknown) => {
                    if (typeof persona === 'string' && isSystemRole(persona)) demo.actAs(persona);
                  }}
                >
                  {demo.personas.map((persona) => (
                    // One choice, then the menu has done its work: the frame opens where that persona starts.
                    <DropdownMenuRadioItem key={persona} value={persona} closeOnClick>
                      {t(`demo.tryAs.${persona}`)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuItem icon={<RotateCcw />} onClick={startOver.ask}>
                  {t('demo.reset.label')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem icon={<Languages />} lang={language.next} onClick={language.choose}>
              {language.label}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {signOut === null ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem icon={<LogOut />} onClick={signOut}>
                {t('nav.signOut')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Outside the menu, which closes as it opens. */}
      {startOver.dialog}
    </>
  );
}

/**
 * The account at the foot of «المزيد» (ia.md: «الحساب والخروج»): who; in
 * the demo, its personas (the one acting now pressed) and starting over;
 * the language; and the way out where there is a sign-in. `onLeave`: the
 * demo is about to open somewhere else, so «المزيد» closes.
 */
export function AccountBlock({ onLeave }: { onLeave?: () => void }) {
  const t = useT();
  const who = useWho();
  const language = useLanguageSwitch();
  const signOut = useFrameSignOut();
  const demo = useDemoControls();
  const startOver = useStartOver(demo, onLeave);
  return (
    <section aria-label={t('nav.account')} className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Avatar name={who.name} />
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-15 font-semibold text-ink">{who.name}</p>
          <p className="truncate text-13 text-ink-2">{who.where}</p>
        </div>
      </div>
      {demo === null ? null : (
        <div role="group" aria-label={t('demo.title')} className="flex flex-wrap gap-2">
          {demo.personas.map((persona) => (
            <Button
              key={persona}
              aria-pressed={demo.persona === persona}
              onClick={() => {
                if (persona === demo.persona) return;
                onLeave?.();
                demo.actAs(persona);
              }}
              className="aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-panel"
            >
              {t(`demo.tryAs.${persona}`)}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {demo === null ? null : (
          <Button icon={<RotateCcw />} onClick={startOver.ask}>
            {t('demo.reset.label')}
          </Button>
        )}
        <Button icon={<Languages />} lang={language.next} loading={language.pending} onClick={language.choose}>
          {language.label}
        </Button>
        {signOut === null ? null : (
          <Button icon={<LogOut />} onClick={signOut}>
            {t('nav.signOut')}
          </Button>
        )}
      </div>
      {startOver.dialog}
    </section>
  );
}
