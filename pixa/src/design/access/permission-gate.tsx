import { Lock } from 'lucide-react';
import { useContext, useId, type ReactNode } from 'react';
import { decideCommand, type CommandDecision } from '@/domain/access';
import { useDesignStrings } from '../strings';
import { OfferedAddonContext, useAccess } from './access-context';
import { AddAddonLink } from './gate-parts';

/** What an action is given while the shop cannot run its command: spread it on the <Button>. */
export interface HeldActionProps {
  'aria-disabled'?: true;
  /** The reason under it. */
  'aria-describedby'?: string;
}

export interface ActionGrant {
  /** The command will ask for a manager's approval (contracts 1.6). */
  approval: boolean;
  /** Up to this limit without approval, in the permission's unit; null for none. */
  limit: number | null;
}

interface ViewGateProps {
  /** The permission it needs (contracts 2.3): `cost.view`. */
  permission: string;
  command?: never;
  feature?: never;
  /** What a member without the permission sees instead. Nothing by default. */
  fallback?: ReactNode;
  children: ReactNode;
}

interface ActionGateProps {
  /** The permission it needs (contracts 2.3): `pos.sell`. Without it, nothing shows. */
  permission?: string;
  /** The command it runs: `complete_sale`. In read-only mode only the commands of READ_ONLY_ALLOWED run. */
  command: string;
  /** The feature the command needs (contracts 2.1). Once its add-on ends, only the wind-down commands run. */
  feature?: string;
  /** What a member without the permission sees instead. Nothing by default. */
  fallback?: ReactNode;
  /** The action, given what holds it (spread on the button) and whether it will ask for approval. */
  children: (held: HeldActionProps, grant: ActionGrant) => ReactNode;
}

export type PermissionGateProps = ViewGateProps | ActionGateProps;

/**
 * What the member may see or do. Without the permission it shows nothing,
 * as ia.md wants: the screen does not offer what the server would refuse.
 *
 * Given the `command` an action runs, it also holds the action when the shop
 * cannot run it now, in read-only mode or after its add-on ended: the button
 * stays on screen, disabled, with a short reason under it. The way out is
 * said once per screen, not under every button: in read-only mode by
 * <ReadOnlyNotice>, over an ended add-on by <AddonGate>; elsewhere the owner
 * gets «أضف» under the button.
 *
 *   <PermissionGate permission="pos.sell" command="complete_sale" feature="pos">
 *     {(held) => <Button variant="primary" {...held}>ابدأ البيع</Button>}
 *   </PermissionGate>
 */
export function PermissionGate(props: PermissionGateProps) {
  const access = useAccess();
  const reasonId = useId();
  const decision = decideCommand(access, props);
  if (decision.kind === 'hidden') return props.fallback ?? null;
  if (props.command === undefined) return props.children;
  if (decision.kind === 'allowed') return props.children({}, { approval: decision.approval, limit: decision.limit });
  return (
    <div className="flex flex-col items-start gap-2" data-slot="held-action">
      {props.children({ 'aria-disabled': true, 'aria-describedby': reasonId }, { approval: false, limit: null })}
      <HeldReason id={reasonId} decision={decision} />
    </div>
  );
}

/**
 * Why the action is held, in one line, and the owner's «أضف» when nothing
 * above it offers the add-on already.
 */
function HeldReason({ id, decision }: { id: string; decision: Extract<CommandDecision, { kind: 'blocked' }> }) {
  const strings = useDesignStrings();
  const offered = useContext(OfferedAddonContext);
  let reason = strings.access.notInShop;
  let way: ReactNode = null;
  if (decision.reason === 'read_only') {
    reason = strings.access.heldReadOnly;
  } else if (decision.owner && decision.addonKey !== null) {
    reason = strings.access.heldNeedsAddon(strings.access.addonName(decision.addonKey));
    if (offered !== decision.addonKey) way = <AddAddonLink addonKey={decision.addonKey} variant="secondary" />;
  }

  return (
    <div className="flex flex-col items-start gap-2" data-slot="held-reason">
      <p id={id} className="flex items-start gap-1 text-13 text-ink-2">
        {/* As tall as the first line, so the icon sits on it when the reason wraps. */}
        <span className="flex h-5 shrink-0 items-center">
          <Lock size={16} aria-hidden />
        </span>
        {reason}
      </p>
      {way}
    </div>
  );
}
