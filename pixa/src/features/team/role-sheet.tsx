import { ShieldAlert } from 'lucide-react';
import { useId, useMemo } from 'react';
import {
  Button,
  buttonClasses,
  Money,
  PermissionGate,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/design';
import { useI18n } from '@/i18n';
import { AREA_NAMES, exposureOf, groupByArea, type CatalogPermission, type Role, type RoleGrant } from './model';
import { usePermissionName } from './words';

interface RoleSheetProps {
  role: Role;
  catalog: readonly CatalogPermission[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Starts a new role from this one's grants. */
  onCopy: () => void;
}

/**
 * A built-in role's permissions, read only (`system_role_readonly`): by
 * area, each with how it runs (with a manager's approval, or without it up
 * to a limit) and what a sensitive one exposes. Its one action is the copy.
 */
export function RoleSheet({ role, catalog, open, onOpenChange, onCopy }: RoleSheetProps) {
  const { t } = useI18n();
  const grants = useMemo(() => new Map(role.permissions.map((grant) => [grant.key, grant])), [role]);
  const areas = useMemo(
    () =>
      groupByArea(catalog.filter((permission) => grants.has(permission.key))).map((area) => ({
        ...area,
        permissions: area.permissions.filter((permission) => grants.has(permission.key)),
      })),
    [catalog, grants],
  );
  const titleId = useId();
  const name = role.key === null ? role.name : t(`roles.${role.key}`);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent data-slot="role-sheet">
        <SheetHeader>
          <SheetTitle id={titleId}>{t('team.roles.viewTitle', { role: name })}</SheetTitle>
          <SheetDescription>{t('team.roles.viewDescription')}</SheetDescription>
        </SheetHeader>
        {/* Text alone, often longer than the sheet: a stop for the keyboard, to scroll it. */}
        <SheetBody
          tabIndex={0}
          role="region"
          aria-labelledby={titleId}
          className="flex flex-col gap-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          {role.key === null ? null : <p className="text-15 text-ink">{t(`team.roles.about.${role.key}`)}</p>}
          {areas.map((area) => (
            <Area key={area.key} title={t(AREA_NAMES[area.key])} permissions={area.permissions} grants={grants} />
          ))}
        </SheetBody>
        <SheetFooter>
          <SheetClose className={buttonClasses()}>{t('design.goBack')}</SheetClose>
          <PermissionGate permission="roles.manage" command="create_role">
            {(held) => (
              <Button variant="primary" onClick={onCopy} {...held}>
                {t('team.roles.copy')}
              </Button>
            )}
          </PermissionGate>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Area({
  title,
  permissions,
  grants,
}: {
  title: string;
  permissions: readonly CatalogPermission[];
  grants: ReadonlyMap<string, RoleGrant>;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col">
      <h3 id={titleId} className="pb-1 text-13 font-semibold text-ink-2">
        {title}
      </h3>
      <ul className="flex flex-col divide-y divide-line">
        {permissions.map((permission) => (
          <Grant key={permission.key} permission={permission} grant={grants.get(permission.key)} />
        ))}
      </ul>
    </section>
  );
}

function Grant({ permission, grant }: { permission: CatalogPermission; grant: RoleGrant | undefined }) {
  const { t, format } = useI18n();
  const name = usePermissionName()(permission);
  const exposure = exposureOf(permission.key);
  let how = null;
  if (grant?.mode === 'approval') {
    how = t('team.editor.withApproval');
  } else if (grant?.limit != null && permission.limit_unit !== null) {
    how = (
      <>
        {t('team.editor.limitUpTo')}{' '}
        {permission.limit_unit === 'bp' ? format.percent(grant.limit / 10_000) : <Money halalas={grant.limit} />}
      </>
    );
  }
  return (
    <li className="flex flex-col gap-1 py-3" data-permission={permission.key}>
      <p className="text-15 text-ink">{name}</p>
      {how === null ? null : <p className="text-13 text-ink">{how}</p>}
      {exposure === null ? null : (
        <p className="flex items-start gap-1 text-13 text-ink-2">
          <span className="flex h-5 shrink-0 items-center">
            <ShieldAlert aria-hidden className="size-4" />
          </span>
          {t('team.editor.sensitive', { what: t(`team.editor.exposes.${exposure}`) })}
        </p>
      )}
    </li>
  );
}
