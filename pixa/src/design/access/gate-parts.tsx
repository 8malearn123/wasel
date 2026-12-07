import { Building2, Calculator, Gift, MessageCircle, Plus, Puzzle, Store, Wrench, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { buttonClasses, type ButtonVariant } from '../button-classes';
import { useDesignStrings } from '../strings';
import { useAccessLinks } from './access-context';

/** Each add-on's icon, as on «الإضافات» (docs/design/shots/addons-desktop.png). */
const addonIcons: Readonly<Record<string, LucideIcon>> = {
  extra_branch: Building2,
  repairs: Wrench,
  online_store: Store,
  loyalty_marketing: Gift,
  accounting: Calculator,
  message_credits: MessageCircle,
};

/** An add-on's icon, by its key (contracts 2.2), decorative: the add-on's name says what it is. A puzzle piece for any other. */
export function AddonIcon({ addonKey, className }: { addonKey: string | null; className?: string }) {
  const Icon = (addonKey === null ? undefined : addonIcons[addonKey]) ?? Puzzle;
  return <Icon aria-hidden className={className} />;
}

/** «أضف», to the add-on's page, read with the add-on's name: «أضف الصيانة». For the owner only. */
export function AddAddonLink({ addonKey, variant = 'primary' }: { addonKey: string; variant?: ButtonVariant }) {
  const strings = useDesignStrings();
  const { addonHref } = useAccessLinks();
  return (
    <Link
      to={addonHref(addonKey)}
      aria-label={strings.access.addAddon(strings.access.addonName(addonKey))}
      className={buttonClasses({ variant })}
    >
      <Plus aria-hidden className="size-5" />
      {strings.access.add}
    </Link>
  );
}

/** «ادفع الاشتراك», to where the owner pays. For the owner only. */
export function RenewLink({ variant = 'primary', className }: { variant?: ButtonVariant; className?: string }) {
  const strings = useDesignStrings();
  const { subscriptionHref } = useAccessLinks();
  return (
    <Link to={subscriptionHref} className={cn(buttonClasses({ variant }), className)}>
      {strings.access.renew}
    </Link>
  );
}
