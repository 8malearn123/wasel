import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useDesignStrings } from '../strings';
import { useAccess } from './access-context';
import { RenewLink } from './gate-parts';

/**
 * Read-only mode (contracts 1.9, D17), said once per screen: why, and the
 * owner's way to pay. The frame shows it at the top of every screen; the
 * actions it holds then say only «متوقف في وضع القراءة» (<PermissionGate>).
 * Nothing in full mode.
 */
export function ReadOnlyNotice({ className }: { className?: string }) {
  const strings = useDesignStrings();
  const access = useAccess();
  if (access.mode !== 'read_only') return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-4 rounded-18 bg-wait-tint p-4', className)} data-slot="read-only-notice">
      <Lock aria-hidden className="size-6 shrink-0 text-wait" />
      {/* 14rem before the link: on a phone the link goes under the words, not beside them. */}
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p className="text-15 font-semibold text-ink">{strings.access.readOnly}</p>
        <p className="text-13 text-ink-2">
          {access.isOwner ? strings.access.readOnlyFixOwner : strings.access.readOnlyFixTeam}
        </p>
      </div>
      {access.isOwner ? <RenewLink /> : null}
    </div>
  );
}
