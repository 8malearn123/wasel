import { Plus, UserPlus } from 'lucide-react';
import { useId, useState } from 'react';
import { PixaError } from '@/backend';
import { useDemoControls } from '@/app/session';
import { Button, ConfirmDialog, EmptyState, ErrorState, PermissionGate, Spinner, useAccess, useToast } from '@/design';
import { useI18n } from '@/i18n';
import { useDeleteRole, usePermissionCatalog, useRoles } from './data';
import type { CatalogPermission, Role } from './model';
import { RoleEditor, type Editing } from './role-editor';
import { RoleSheet } from './role-sheet';

/**
 * «الفريق والأدوار» `/settings/team` (ia.md), the owner's: the members, and
 * the roles they work in (contracts 2.3).
 *
 * - The members: inviting them and their list come with M8 (`invite_member`,
 *   `list_members`). Until then the screen says so, and shows nobody.
 * - The built-in roles, read only, each with what it is for and its
 *   permissions; a copy of one starts a new role.
 * - The shop's own roles: created, edited and deleted. The database refuses
 *   to delete a role members are in (`role_in_use`), and says so.
 */
export function TeamScreen() {
  const access = useAccess();
  const roles = useRoles();
  const catalog = usePermissionCatalog(access.can('roles.manage'));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewing, setViewing] = useState<Role | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  // Each opening is a new draft.
  const [opened, setOpened] = useState(0);

  function edit(next: Editing) {
    setViewOpen(false);
    setEditing(next);
    setOpened((count) => count + 1);
    setEditorOpen(true);
  }

  function view(role: Role) {
    setViewing(role);
    setViewOpen(true);
  }

  const permissions = catalog.data?.permissions;
  return (
    <div className="flex flex-col gap-10">
      <Members />
      <Roles roles={roles} permissions={permissions} onCreate={() => edit({ kind: 'create' })} onView={view} onEdit={edit} />
      {editing === null || permissions === undefined ? null : (
        <RoleEditor
          key={opened}
          editing={editing}
          catalog={permissions}
          open={editorOpen}
          onOpenChange={setEditorOpen}
        />
      )}
      {viewing === null || permissions === undefined ? null : (
        <RoleSheet
          role={viewing}
          catalog={permissions}
          open={viewOpen}
          onOpenChange={setViewOpen}
          onCopy={() => edit({ kind: 'copy', from: viewing })}
        />
      )}
    </div>
  );
}

/** The members: an honest empty state until M8 brings the invites. */
function Members() {
  const { t } = useI18n();
  const titleId = useId();
  const demo = useDemoControls() !== null;
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <h2 id={titleId} className="text-20 font-semibold text-ink">
        {t('team.members.title')}
      </h2>
      <div className="rounded-18 bg-panel" data-slot="members-soon">
        <EmptyState
          headingLevel={3}
          icon={<UserPlus />}
          title={t('team.members.soonTitle')}
          description={
            <>
              {t('team.members.soon')}
              {demo ? <> {t('team.members.demo')}</> : null}
            </>
          }
        />
      </div>
    </section>
  );
}

interface RolesProps {
  roles: ReturnType<typeof useRoles>;
  permissions: readonly CatalogPermission[] | undefined;
  onCreate: () => void;
  onView: (role: Role) => void;
  onEdit: (editing: Editing) => void;
}

function Roles({ roles, permissions, onCreate, onView, onEdit }: RolesProps) {
  const { t, language } = useI18n();
  const titleId = useId();
  const builtInId = useId();
  const customId = useId();
  const ready = roles.data !== undefined && permissions !== undefined;
  const builtIn = roles.data?.roles.filter((role) => role.key !== null) ?? [];
  const custom = roles.data?.roles.filter((role) => role.key === null) ?? [];

  let body;
  if (roles.isError) {
    const text = PixaError.from(roles.error).describe(language);
    body = (
      <div className="rounded-18 bg-panel">
        <ErrorState
          headingLevel={3}
          title={t('team.roles.failed')}
          fix={text.hint ?? t('team.roles.failedFix')}
          action={<Button onClick={() => void roles.refetch()}>{t('actions.retry.label')}</Button>}
        />
      </div>
    );
  } else if (!ready) {
    body = (
      <div className="flex justify-center rounded-18 bg-panel py-12">
        <Spinner />
      </div>
    );
  } else {
    body = (
      <>
        <section aria-labelledby={builtInId} className="flex flex-col gap-3">
          <h3 id={builtInId} className="text-17 font-semibold text-ink">
            {t('team.roles.builtIn')}
          </h3>
          <ul className="grid gap-3 @prose:grid-cols-2">
            {builtIn.map((role) => (
              <BuiltInRole key={role.id} role={role} onView={() => onView(role)} onCopy={() => onEdit({ kind: 'copy', from: role })} />
            ))}
          </ul>
        </section>
        <section aria-labelledby={customId} className="flex flex-col gap-3">
          <h3 id={customId} className="text-17 font-semibold text-ink">
            {t('team.roles.custom')}
          </h3>
          {custom.length === 0 ? (
            <div className="rounded-18 bg-panel" data-slot="custom-roles-empty">
              <EmptyState headingLevel={3} title={t('team.roles.customEmpty')} description={t('team.roles.customEmptyFix')} />
            </div>
          ) : (
            <ul className="grid gap-3 @prose:grid-cols-2">
              {custom.map((role) => (
                <CustomRole key={role.id} role={role} onEdit={() => onEdit({ kind: 'edit', role })} />
              ))}
            </ul>
          )}
        </section>
      </>
    );
  }

  return (
    <section aria-labelledby={titleId} className="@container flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="text-20 font-semibold text-ink">
          {t('team.roles.title')}
        </h2>
        {ready ? (
          <PermissionGate permission="roles.manage" command="create_role">
            {(held) => (
              <Button variant="primary" icon={<Plus />} onClick={onCreate} {...held}>
                {t('team.roles.create.label')}
              </Button>
            )}
          </PermissionGate>
        ) : null}
      </div>
      <p className="max-w-prose text-15 text-ink-2">{t('team.roles.intro')}</p>
      {body}
    </section>
  );
}

/** A role's people and permissions, counted. */
function RoleCounts({ role }: { role: Role }) {
  const { t } = useI18n();
  return (
    <p className="flex flex-wrap gap-x-3 text-13 text-ink-2">
      <span>{t('team.roles.members', { count: role.member_count })}</span>
      <span>{t('team.roles.permissions', { count: role.permissions.length })}</span>
    </p>
  );
}

function BuiltInRole({ role, onView, onCopy }: { role: Role; onView: () => void; onCopy: () => void }) {
  const { t } = useI18n();
  if (role.key === null) return null;
  const name = t(`roles.${role.key}`);
  return (
    <li className="flex flex-col gap-3 rounded-18 bg-panel p-5" data-role={role.key}>
      <div className="flex flex-col gap-1">
        <h4 className="text-17 font-semibold text-ink">{name}</h4>
        <RoleCounts role={role} />
      </div>
      <p className="flex-1 text-15 text-ink-2">{t(`team.roles.about.${role.key}`)}</p>
      <div className="flex flex-wrap items-start gap-2">
        <Button onClick={onView} aria-label={t('team.roles.viewLabel', { role: name })}>
          {t('team.roles.view')}
        </Button>
        <PermissionGate permission="roles.manage" command="create_role">
          {(held) => (
            <Button variant="quiet" onClick={onCopy} aria-label={t('team.roles.copyLabel', { role: name })} {...held}>
              {t('team.roles.copy')}
            </Button>
          )}
        </PermissionGate>
      </div>
    </li>
  );
}

function CustomRole({ role, onEdit }: { role: Role; onEdit: () => void }) {
  const { t, language } = useI18n();
  const toast = useToast();
  const remove = useDeleteRole();

  async function deleteRole() {
    try {
      await remove.mutateAsync({ role_id: role.id });
      toast.success(t('team.roles.delete.done', { role: role.name }));
    } catch (error) {
      const text = PixaError.from(error).describe(language);
      toast.error(text.message, text.hint ?? '');
      throw error;
    }
  }

  const deleteLabel = t('team.roles.deleteLabel', { role: role.name });
  return (
    <li className="flex flex-col gap-3 rounded-18 bg-panel p-5" data-role="custom">
      <div className="flex flex-col gap-1">
        <h4 className="text-17 font-semibold text-ink">{role.name}</h4>
        <RoleCounts role={role} />
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <PermissionGate permission="roles.manage" command="update_role">
          {(held) => (
            <Button onClick={onEdit} aria-label={t('team.roles.editLabel', { role: role.name })} {...held}>
              {t('team.roles.edit')}
            </Button>
          )}
        </PermissionGate>
        <PermissionGate permission="roles.manage" command="delete_role">
          {(held) =>
            held['aria-disabled'] ? (
              <Button variant="quiet" aria-label={deleteLabel} {...held}>
                {t('team.roles.delete.label')}
              </Button>
            ) : (
              <ConfirmDialog
                destructive
                trigger={
                  <Button variant="quiet" aria-label={deleteLabel}>
                    {t('team.roles.delete.label')}
                  </Button>
                }
                title={t('team.roles.deleteTitle', { role: role.name })}
                description={t('team.roles.deleteText')}
                confirmLabel={t('team.roles.deleteConfirm')}
                onConfirm={deleteRole}
              />
            )
          }
        </PermissionGate>
      </div>
    </li>
  );
}
