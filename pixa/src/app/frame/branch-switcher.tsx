import { ChevronDown, MapPin } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  StatusBadge,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonClasses,
  useToast,
} from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { useActiveBranch } from '../session';

/**
 * The branch every screen works in (ia.md rule 5): at the head of the
 * sidebar, or of the top bar on phones and tablets. Shown only when the
 * member has two branches or more. A branch over the shop's quota says
 * «متوقف» and cannot be chosen (contracts 1.9; pickBranch).
 *
 * `compact`: the icon alone, for the compact sidebar; its name in a tooltip.
 */
export function BranchSwitcher({ compact = false, className }: { compact?: boolean; className?: string }) {
  const t = useT();
  const toast = useToast();
  const { branch, branches, choose } = useActiveBranch();
  if (branch === null || branches.length < 2) return null;
  const label = t('frame.branch.current', { branch: branch.name });

  function onChoose(id: unknown) {
    const chosen = branches.find((candidate) => candidate.id === id);
    if (chosen === undefined || chosen.id === branch?.id) return;
    choose(chosen.id);
    toast.success(t('frame.branch.switched', { branch: chosen.name }));
  }

  const trigger = (
    <DropdownMenuTrigger
      aria-label={label}
      data-slot="branch-switcher"
      className={cn(
        compact
          ? buttonClasses({ variant: 'quiet', iconOnly: true })
          : 'flex h-11 min-w-0 cursor-pointer items-center gap-2 rounded-12 px-3 text-15 font-semibold text-ink transition-colors hover:bg-ink/5',
        className,
      )}
    >
      <MapPin aria-hidden className="size-5 shrink-0 text-ink-2" />
      {compact ? null : (
        <>
          <span className="truncate">{branch.name}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-2" />
        </>
      )}
    </DropdownMenuTrigger>
  );

  return (
    <DropdownMenu>
      {compact ? (
        <Tooltip>
          <TooltipTrigger render={trigger} />
          <TooltipContent side="inline-end">{label}</TooltipContent>
        </Tooltip>
      ) : (
        trigger
      )}
      {/* Beside the compact sidebar, not over its links. */}
      <DropdownMenuContent side={compact ? 'inline-end' : 'bottom'} align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('frame.branch.choose')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={branch.id} onValueChange={onChoose}>
            {branches.map((candidate) => (
              // One choice, then the menu has done its work; the toast says where the member is now.
              <DropdownMenuRadioItem key={candidate.id} value={candidate.id} disabled={!candidate.operable} closeOnClick>
                <span className="flex items-center gap-2">
                  {candidate.name}
                  {candidate.operable ? null : <StatusBadge tone="wait">{t('frame.branch.paused')}</StatusBadge>}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
