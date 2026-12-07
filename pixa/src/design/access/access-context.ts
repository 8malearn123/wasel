import { createContext, useContext } from 'react';
import type { Access } from '@/domain/access';

/** The way out of a gate: an add-on's page for the owner to add it, and where the owner pays. */
export interface AccessLinks {
  addonHref: (addonKey: string) => string;
  subscriptionHref: string;
}

export interface AccessContextValue extends AccessLinks {
  access: Access;
}

export const AccessContext = createContext<AccessContextValue | null>(null);

function useAccessContext(): AccessContextValue {
  const value = useContext(AccessContext);
  if (!value) {
    throw new Error('PIXA design: wrap the app (or the test) in <AccessProvider session={…}>.');
  }
  return value;
}

/**
 * What the member may do in the active shop, and what the shop may use:
 * `can('pos.sell')`, `entitled('repairs')`, `isOwner`, `mode`. For the
 * frame's menu and for screens; gates are <PermissionGate> and <AddonGate>.
 */
export function useAccess(): Access {
  return useAccessContext().access;
}

export function useAccessLinks(): AccessLinks {
  const { addonHref, subscriptionHref } = useAccessContext();
  return { addonHref, subscriptionHref };
}

/**
 * The add-on an enclosing <AddonGate> already offers to the owner, over the
 * data of an add-on that ended: the actions under it then say why they are
 * held, without a second «أضف».
 */
export const OfferedAddonContext = createContext<string | null>(null);
