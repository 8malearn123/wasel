import { Info, Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { PixaError } from '@/backend';
import { Button, ConfirmDialog, PermissionGate, useToast } from '@/design';
import { OWNER_PERMISSION, type AddonListing } from '@/domain/access';
import { useI18n } from '@/i18n';
import { useAddonChanges, useShopTrial } from './data';
import { CHANGE_COMMANDS, isOn, type AddonChange, type AddonStanding } from './model';
import { AddonPrice } from './parts';
import { addonName } from './words';

/*
 * The owner's actions on an add-on's page: «أضف» and «أزل», and for «فرع
 * إضافي» one branch more or one fewer. Each asks first, saying what follows
 * and, in the demo, that nothing is charged; then runs through
 * useAddonChanges (./data.ts), and says it is done in the button's own verb.
 *
 * Each is held as its M8 command would be (CHANGE_COMMANDS): in read-only
 * mode «أضف» and the branches wait for the payment, and «أزل» still runs
 * (D17). Message credits are bought with payments (M8): no action yet.
 */
export function AddonActions({ addon, standing }: { addon: AddonListing; standing: AddonStanding }) {
  const { t } = useI18n();
  if (addon.type === 'consumption') return <p className="text-13 text-ink-2">{t('addonPages.creditsNote')}</p>;
  // Set to end with its period: M8's resume_addon keeps it. The demo never sets this.
  if (standing.kind === 'ending') return null;
  if (addon.type === 'quantity' && isOn(standing)) return <BranchSteps addon={addon} />;
  return isOn(standing) ? <RemoveAction addon={addon} standing={standing} /> : <AddAction addon={addon} />;
}

/** Runs a change, then says so; or says why not, and keeps the question open. */
function useApply(addon: AddonListing) {
  const { language } = useI18n();
  const toast = useToast();
  const changes = useAddonChanges();
  return {
    demo: changes.demo,
    apply: async (change: AddonChange, done: string) => {
      try {
        await changes.run(addon, change);
        toast.success(done);
      } catch (error) {
        const text = PixaError.from(error).describe(language);
        toast.error(text.message, text.hint ?? '');
        throw error;
      }
    },
  };
}

interface AskProps {
  /** The command the change will run once billing is real, to hold the button as it would be. */
  command: string;
  label: string;
  icon: ReactNode;
  variant: 'primary' | 'secondary';
  title: string;
  description: string;
  /** What else the question shows: the price of what is added. */
  extra?: ReactNode;
  demo: boolean;
  onConfirm: () => Promise<void>;
}

/** A button that asks first, held where the shop cannot run its command now. */
function Ask({ command, label, icon, variant, title, description, extra, demo, onConfirm }: AskProps) {
  const { t } = useI18n();
  return (
    <PermissionGate permission={OWNER_PERMISSION} command={command}>
      {(held) =>
        held['aria-disabled'] ? (
          <Button variant={variant} icon={icon} {...held}>
            {label}
          </Button>
        ) : (
          <ConfirmDialog
            trigger={
              <Button variant={variant} icon={icon}>
                {label}
              </Button>
            }
            title={title}
            description={description}
            confirmLabel={label}
            onConfirm={onConfirm}
          >
            {extra === undefined && !demo ? null : (
              <div className="flex flex-col gap-3">
                {extra}
                {demo ? (
                  <p className="flex items-start gap-2 rounded-12 bg-surface p-3 text-13 text-ink" data-slot="demo-charge-note">
                    <Info aria-hidden className="size-5 shrink-0 text-ink-2" />
                    {t('addonPages.confirm.demo')}
                  </p>
                ) : null}
              </div>
            )}
          </ConfirmDialog>
        )
      }
    </PermissionGate>
  );
}

function AddAction({ addon }: { addon: AddonListing }) {
  const { t, format } = useI18n();
  const trial = useShopTrial();
  const { demo, apply } = useApply(addon);
  const name = addonName(t, addon.key);
  const label = t('addonPages.add.label', { addon: name });
  let description: string;
  if (addon.type === 'quantity') {
    // Never in the trial: a branch is paid from the first day (contracts 2.2).
    description = t('addonPages.confirm.addBranch', { count: Math.max(1, addon.quantity), screen: t('screens.settings.branches') });
  } else if (trial.endsAt !== null) {
    description = t('addonPages.confirm.addInTrial', { date: format.date(trial.endsAt) });
  } else {
    description = t('addonPages.confirm.addPaid');
  }
  return (
    <Ask
      command={CHANGE_COMMANDS.add}
      label={label}
      icon={<Plus />}
      variant="primary"
      title={t('addonPages.confirm.addTitle', { addon: name })}
      description={description}
      extra={<AddonPrice addon={addon} />}
      demo={demo}
      onConfirm={() => apply({ kind: 'add' }, t('addonPages.add.done', { addon: name }))}
    />
  );
}

function RemoveAction({ addon, standing }: { addon: AddonListing; standing: AddonStanding }) {
  const { t } = useI18n();
  const { demo, apply } = useApply(addon);
  const name = addonName(t, addon.key);
  const label = t('addonPages.remove.label', { addon: name });
  return (
    <Ask
      command={CHANGE_COMMANDS.remove}
      label={label}
      icon={<Minus />}
      variant="secondary"
      title={t('addonPages.confirm.removeTitle', { addon: name })}
      description={t(standing.kind === 'trial' ? 'addonPages.confirm.removeInTrial' : 'addonPages.confirm.removePaid')}
      demo={demo}
      onConfirm={() => apply({ kind: 'remove' }, t('addonPages.remove.done', { addon: name }))}
    />
  );
}

/**
 * «فرع إضافي», on: one branch more, or one fewer. Fewer than the shop's open
 * branches need is the database's to refuse (`addon_quantity_below_usage`),
 * and from the last paid branch the add-on is removed.
 */
function BranchSteps({ addon }: { addon: AddonListing }) {
  const { t } = useI18n();
  const { demo, apply } = useApply(addon);
  const more = addon.quantity + 1;
  const fewer = Math.max(0, addon.quantity - 1);
  return (
    <div className="flex flex-wrap items-start gap-2" data-slot="branch-steps">
      <Ask
        command={CHANGE_COMMANDS.quantity}
        label={t('addonPages.addBranch.label')}
        icon={<Plus />}
        variant="secondary"
        title={t('addonPages.confirm.addBranchTitle')}
        description={t('addonPages.confirm.addBranch', { count: more, screen: t('screens.settings.branches') })}
        extra={<AddonPrice addon={addon} />}
        demo={demo}
        onConfirm={() => apply({ kind: 'quantity', quantity: more }, t('addonPages.addBranch.done'))}
      />
      <Ask
        command={CHANGE_COMMANDS.quantity}
        label={t('addonPages.removeBranch.label')}
        icon={<Minus />}
        variant="secondary"
        title={t('addonPages.confirm.removeBranchTitle')}
        description={t('addonPages.confirm.removeBranch', { count: fewer })}
        demo={demo}
        onConfirm={() => apply({ kind: 'quantity', quantity: fewer }, t('addonPages.removeBranch.done'))}
      />
    </div>
  );
}
