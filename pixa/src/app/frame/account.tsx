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
import { cn } from '@/lib/utils';
import { useFrameSession, useFrameSignOut } from '../session';
import { useLanguageSwitch } from '../use-language-switch';
import { useLayoutRole } from './frame-hooks';

/** The member's name and role as the frame shows them: a built-in role by its name, a custom one by the shop's. */
function useWho(): { name: string; role: string } {
  const t = useT();
  const session = useFrameSession();
  const layoutRole = useLayoutRole();
  const role = activeMembership(session)?.role ?? '';
  return {
    name: session.user.name,
    role: layoutRole === 'owner' ? t('roles.owner') : isSystemRole(role) ? t(`roles.${role}`) : role,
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
 * The account, at the foot of the sidebar: who is signed in and their role;
 * its menu switches the language and signs out (where there is a sign-in).
 */
export function AccountMenu({ compact }: { compact: boolean }) {
  const t = useT();
  const who = useWho();
  const language = useLanguageSwitch();
  const signOut = useFrameSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={compact ? who.name : undefined}
        className={cn(
          'flex cursor-pointer items-center gap-3 rounded-12 text-start transition-colors hover:bg-ink/5',
          compact ? 'size-14 justify-center' : 'min-h-14 w-full px-2',
        )}
      >
        <Avatar name={who.name} />
        {compact ? null : (
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-15 font-semibold text-ink">{who.name}</span>
            <span className="truncate text-13 text-ink-2">{who.role}</span>
          </span>
        )}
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

/** The account at the foot of «المزيد»: who, the language, and the way out (ia.md: «الحساب والخروج»). */
export function AccountBlock() {
  const t = useT();
  const who = useWho();
  const language = useLanguageSwitch();
  const signOut = useFrameSignOut();
  return (
    <section aria-label={t('nav.account')} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar name={who.name} />
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-15 font-semibold text-ink">{who.name}</p>
          <p className="truncate text-13 text-ink-2">{who.role}</p>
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
