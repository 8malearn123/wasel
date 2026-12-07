import { Lock, ShieldAlert } from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { PixaError } from '@/backend';
import {
  Button,
  buttonClasses,
  Checkbox,
  Field,
  Input,
  RadioGroup,
  RadioItem,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  useAccess,
  useToast,
} from '@/design';
import { isAddonKey } from '@/domain/access';
import { useI18n } from '@/i18n';
import { useCreateRole, useUpdateRole } from './data';
import {
  AREA_NAMES,
  changeGrant,
  choose,
  chosenCount,
  draftOf,
  exposureOf,
  groupByArea,
  modesOf,
  PROFIT_NEEDS_COST,
  readDraft,
  type CatalogPermission,
  type DraftGrant,
  type DraftProblems,
  type GrantMode,
  type Role,
  type RoleDraft,
} from './model';
import { usePermissionName } from './words';

/** What the editor opens on: a new role, a copy of a built-in one, or one of the shop's own. */
export type Editing = { kind: 'create' } | { kind: 'copy'; from: Role } | { kind: 'edit'; role: Role };

/** The most a role's name holds (the database's `roles.name`). */
const NAME_MAX = 120;

interface RoleEditorProps {
  editing: Editing;
  catalog: readonly CatalogPermission[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The sheet that creates a role or edits one of the shop's own: its name,
 * then the permissions by area, in plain words. A sensitive one says what
 * it exposes; the owner's own are shown, locked; and one that can ask for a
 * manager's approval says how it runs: without approval, up to a limit, or
 * always with approval (contracts 1.6). A copy starts from the built-in
 * role's grants, and is created as a new role of its own.
 */
export function RoleEditor({ editing, catalog, open, onOpenChange }: RoleEditorProps) {
  const { t, language } = useI18n();
  const toast = useToast();
  const formId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const create = useCreateRole();
  const update = useUpdateRole();
  const [draft, setDraft] = useState<RoleDraft>(() => startDraft(editing, catalog));
  const [problems, setProblems] = useState<DraftProblems | null>(null);
  const [nameTaken, setNameTaken] = useState<string | null>(null);
  const areas = useMemo(() => groupByArea(catalog), [catalog]);
  const pending = create.isPending || update.isPending;

  let title: string;
  if (editing.kind === 'edit') title = t('team.editor.editTitle', { role: editing.role.name });
  else if (editing.kind === 'copy' && editing.from.key !== null) title = t('team.editor.copyTitle', { role: t(`roles.${editing.from.key}`) });
  else title = t('team.editor.createTitle');
  const action = editing.kind === 'edit' ? 'team.roles.save' : 'team.roles.create';

  function onDraft(next: RoleDraft) {
    setDraft(next);
    // Once asked to fix, the problems follow what is typed.
    if (problems !== null) {
      const read = readDraft(next, catalog);
      setProblems(read.ok ? null : read.problems);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const read = readDraft(draft, catalog);
    if (!read.ok) {
      setProblems(read.problems);
      if (read.problems.name !== undefined) nameRef.current?.focus();
      else document.getElementById(limitId(formId, Object.keys(read.problems.limits)[0] ?? ''))?.focus();
      return;
    }
    try {
      if (editing.kind === 'edit') {
        await update.mutateAsync({ role_id: editing.role.id, version: editing.role.version, name: read.name, permissions: read.permissions });
      } else {
        await create.mutateAsync({ name: read.name, permissions: read.permissions });
      }
      toast.success(t(`${action}.done`, { role: read.name }));
      onOpenChange(false);
    } catch (error) {
      const failure = PixaError.from(error);
      const text = failure.describe(language);
      if (failure.key === 'role_name_taken') {
        setNameTaken(`${text.message} ${text.hint ?? ''}`.trim());
        nameRef.current?.focus();
      } else {
        toast.error(text.message, text.hint ?? '');
      }
    }
  }

  const nameError = problems?.name === undefined ? nameTaken : t('team.editor.nameRequired');
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* Into the name first: the one field every role needs. */}
      <SheetContent data-slot="role-editor" initialFocus={nameRef}>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{t('team.editor.description')}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form id={formId} noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-6">
            <Field label={t('team.editor.name')} hint={t('team.editor.nameHint')} error={nameError ?? undefined} required>
              <Input
                ref={nameRef}
                value={draft.name}
                maxLength={NAME_MAX}
                autoComplete="off"
                onChange={(event) => {
                  setNameTaken(null);
                  onDraft({ ...draft, name: event.target.value });
                }}
              />
            </Field>
            <fieldset className="flex min-w-0 flex-col gap-5">
              <legend className="text-17 font-semibold text-ink">{t('team.editor.permissions')}</legend>
              <p className="text-13 text-ink-2">{t('team.editor.chosen', { count: chosenCount(draft, catalog) })}</p>
              {areas.map((area) => (
                <fieldset key={area.key} className="flex min-w-0 flex-col" data-area={area.key}>
                  <legend className="pb-1 text-13 font-semibold text-ink-2">{t(AREA_NAMES[area.key])}</legend>
                  <ul className="flex flex-col divide-y divide-line">
                    {area.permissions.map((permission) => (
                      <PermissionChoice
                        key={permission.key}
                        formId={formId}
                        permission={permission}
                        grant={draft.grants[permission.key]}
                        problem={problems?.limits[permission.key]}
                        onChoose={(chosen) => onDraft(choose(draft, permission.key, chosen))}
                        onChange={(change) => onDraft(changeGrant(draft, permission.key, change))}
                      />
                    ))}
                  </ul>
                </fieldset>
              ))}
              <p className="flex items-start gap-2 text-13 text-ink-2">
                <span className="flex h-5 shrink-0 items-center">
                  <Lock aria-hidden className="size-4" />
                </span>
                {t('team.editor.ownerOnlyNote')}
              </p>
            </fieldset>
          </form>
        </SheetBody>
        <SheetFooter>
          <SheetClose className={buttonClasses()}>{t('design.goBack')}</SheetClose>
          <Button type="submit" form={formId} variant="primary" loading={pending}>
            {t(`${action}.label`)}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function startDraft(editing: Editing, catalog: readonly CatalogPermission[]): RoleDraft {
  if (editing.kind === 'edit') return draftOf(editing.role.name, editing.role.permissions, catalog);
  if (editing.kind === 'copy') return draftOf('', editing.from.permissions, catalog);
  return { name: '', grants: {} };
}

/** The limit field's id, to take focus to the first one to fix. */
function limitId(formId: string, key: string): string {
  return `${formId}-limit-${key.replace('.', '-')}`;
}

interface PermissionChoiceProps {
  formId: string;
  permission: CatalogPermission;
  grant: DraftGrant | undefined;
  problem: DraftProblems['limits'][string] | undefined;
  onChoose: (chosen: boolean) => void;
  onChange: (change: Partial<DraftGrant>) => void;
}

/**
 * One permission: ticked or not, by its name; under it what it exposes, and
 * when ticked how it runs. The owner's own are locked, as no role holds them.
 */
function PermissionChoice({ formId, permission, grant, problem, onChoose, onChange }: PermissionChoiceProps) {
  const { t } = useI18n();
  const access = useAccess();
  const notesId = useId();
  const modeId = useId();
  const name = usePermissionName()(permission);
  const exposure = exposureOf(permission.key);
  const addonKey = permission.feature === null ? null : (access.feature(permission.feature)?.addon_key ?? null);
  // A permission of an add-on the shop does not have now: it works once the add-on is on.
  const needsAddon = permission.feature !== null && addonKey !== null && !access.entitled(permission.feature);
  const notes = [
    exposure === null ? null : t('team.editor.sensitive', { what: t(`team.editor.exposes.${exposure}`) }),
    permission.owner_only ? t('team.editor.ownerOnly') : null,
    needsAddon && addonKey !== null && isAddonKey(addonKey) ? t('team.editor.needsAddon', { addon: t(`addons.${addonKey}`) }) : null,
    permission.key === PROFIT_NEEDS_COST ? t('team.editor.profitNeedsCost') : null,
  ].filter((note) => note !== null);
  const chosen = grant !== undefined && !permission.owner_only;
  const modes = modesOf(permission);

  return (
    <li className="flex flex-col gap-1 py-2" data-permission={permission.key}>
      <label className="flex min-h-11 cursor-pointer items-center gap-1 has-data-disabled:cursor-not-allowed">
        <Checkbox
          checked={chosen}
          disabled={permission.owner_only}
          onCheckedChange={(checked) => onChoose(checked)}
          aria-describedby={notes.length > 0 ? notesId : undefined}
        />
        <span className="text-15 text-ink">{name}</span>
      </label>
      {notes.length === 0 ? null : (
        <div id={notesId} className="flex flex-col gap-1 ps-12">
          {notes.map((note, index) => (
            <p key={note} className="flex items-start gap-1 text-13 text-ink-2">
              {index === 0 && exposure !== null ? (
                <span className="flex h-5 shrink-0 items-center">
                  <ShieldAlert aria-hidden className="size-4" />
                </span>
              ) : null}
              {note}
            </p>
          ))}
        </div>
      )}
      {chosen && modes.length > 1 ? (
        <div className="flex flex-col gap-2 ps-12 pt-1" data-slot="grant-mode">
          <p id={modeId} className="sr-only">
            {t('team.editor.modeLabel', { permission: name })}
          </p>
          <RadioGroup<GrantMode> aria-labelledby={modeId} value={grant.mode} onValueChange={(mode) => onChange({ mode })}>
            {modes.map((mode) => (
              <RadioItem key={mode} value={mode}>
                {t(`team.editor.${mode}`)}
              </RadioItem>
            ))}
          </RadioGroup>
          {grant.mode === 'upTo' && permission.limit_unit !== null ? (
            <Field
              id={limitId(formId, permission.key)}
              label={t(permission.limit_unit === 'bp' ? 'team.editor.limitPercent' : 'team.editor.limitMoney')}
              error={problem === undefined ? undefined : t(problemKey[problem])}
              required
            >
              <Input
                value={grant.limit}
                dir="ltr"
                inputMode="decimal"
                autoComplete="off"
                className="max-w-40"
                onChange={(event) => onChange({ limit: event.target.value })}
              />
            </Field>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

const problemKey = {
  required: 'team.editor.limitRequired',
  invalid: 'team.editor.limitInvalid',
  tooHigh: 'team.editor.limitTooHigh',
} as const;
