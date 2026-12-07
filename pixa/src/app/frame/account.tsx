import { Languages, LogOut } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/design';
import { activeMembership, isSystemRole } from '@/domain/session';
import { useT } from '@/i18n';
import { useFrameSession, useFrameSignOut } from '../session';
import { useLanguageSwitch } from '../use-language-switch';
import { useLayoutRole } from './frame-hooks';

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

/**
 * The account, at the foot of the sidebar: who is signed in and their role.
 * Its menu: the language, and signing out where there is a sign-in, which
 * the demo has not (contracts, «الديمو»). The demo's tools are in its
 * toolbar (../demo/demo-bar.tsx), above every screen.
 */
export function AccountMenu() {
  const t = useT();
  const who = useWho();
  const language = useLanguageSwitch();
  const signOut = useFrameSignOut();
  return (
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
  );
}

/**
 * The account at the foot of «المزيد» (ia.md: «الحساب والخروج»): who; the
 * language; and the way out where there is a sign-in.
 */
export function AccountBlock() {
  const t = useT();
  const who = useWho();
  const language = useLanguageSwitch();
  const signOut = useFrameSignOut();
  return (
    <section aria-label={t('nav.account')} className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Avatar name={who.name} />
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-15 font-semibold text-ink">{who.name}</p>
          <p className="truncate text-13 text-ink-2">{who.where}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button icon={<Languages />} lang={language.next} loading={language.pending} onClick={language.choose}>
          {language.label}
        </Button>
        {signOut === null ? null : (
          <Button icon={<LogOut />} onClick={signOut}>
            {t('nav.signOut')}
          </Button>
        )}
      </div>
    </section>
  );
}
