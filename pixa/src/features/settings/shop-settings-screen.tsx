import { useQuery } from '@tanstack/react-query';
import { ImageIcon, Upload } from 'lucide-react';
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch, type FieldError, type FieldErrors, type Resolver } from 'react-hook-form';
import { useDemoControls } from '@/app/session';
import { PixaError, useErrorText, usePort, useRpcMutation, useRpcQuery } from '@/backend';
import { Button, Checkbox, ErrorState, Field, Input, PermissionGate, Spinner, useAccess, useToast } from '@/design';
import { decideCommand } from '@/domain/access';
import { ADDRESS_FIELDS, ADDRESS_FORMATS, ADDRESS_REQUIRED, type AddressField, type ShopOutput, type ShopProfile } from '@/domain/shop';
import { useT } from '@/i18n';
import { dataUrlOf, isLogoType, logoPath, logoProblem, sha256Hex } from './logo';
import {
  checkShopForm,
  fieldKey,
  FORMAT_FIELDS,
  formValues,
  normalize,
  problemOf,
  profileChanges,
  type FormatField,
  type Problem,
  type Problems,
  type ShopFormField,
  type ShopFormValues,
} from './shop-form';

/**
 * «الإعدادات ← المحل» (/settings/shop): the shop's profile as its invoices
 * show it, through `api.get_shop` and `api.update_shop_profile` (contracts
 * M0): its name and legal name, its logo, VAT and CR, and its national
 * address. The screen checks what the database checks first, and puts what
 * the database still refuses under the field it names. «احفظ», then «حُفظ».
 */
export function ShopSettingsScreen() {
  const t = useT();
  const shop = useRpcQuery<ShopOutput>('get_shop');
  const error = useErrorText(shop.data === undefined ? shop.error : null);
  // The form keeps what it was opened with (and the version it saves against) while the profile refetches.
  if (shop.data !== undefined) return <ShopForm profile={shop.data.profile} />;
  if (error !== null) {
    return (
      <div className="rounded-18 bg-panel">
        <ErrorState
          title={error.message}
          fix={error.hint ?? ''}
          action={<Button onClick={() => void shop.refetch()}>{t('actions.retry.label')}</Button>}
        />
      </div>
    );
  }
  return (
    <div className="flex justify-center rounded-18 bg-panel py-10">
      <Spinner size="lg" />
    </div>
  );
}

/** The words of a problem under its field. */
function useProblemText(): (field: ShopFormField, problem: Problem) => string {
  const t = useT();
  return useCallback(
    (field, problem) => {
      const key = fieldKey(field);
      const label = t(`shopSettings.fields.${key}`);
      if (problem === 'vat_required') return t('shopSettings.errors.vatRequired');
      if (problem === 'too_long') return t('shopSettings.errors.tooLong', { field: label });
      if (problem === 'format' && (FORMAT_FIELDS as readonly string[]).includes(key)) return t(`shopSettings.errors.${key as FormatField}`);
      return t('shopSettings.errors.required', { field: label });
    },
    [t],
  );
}

/** The problems as react-hook-form's errors: `address.building_no` under `address`. */
function fieldErrors(problems: Problems, text: (field: ShopFormField, problem: Problem) => string): FieldErrors<ShopFormValues> {
  const errors: Record<string, FieldError | Record<string, FieldError>> = {};
  const address: Record<string, FieldError> = {};
  for (const [field, problem] of Object.entries(problems) as [ShopFormField, Problem][]) {
    const error: FieldError = { type: problem, message: text(field, problem) };
    if (field.startsWith('address.')) address[fieldKey(field)] = error;
    else errors[field] = error;
  }
  if (Object.keys(address).length > 0) errors.address = address;
  return errors;
}

/** A new logo to send with the form, or the one there is to drop. */
type LogoChange = { kind: 'file'; file: File; sha256: string; path: string; preview: string } | { kind: 'remove' };

function ShopForm({ profile }: { profile: ShopProfile }) {
  const t = useT();
  const toast = useToast();
  const access = useAccess();
  const files = usePort().files;
  const text = useProblemText();
  // What the database has now: the version the next save asks for, and the logo on file.
  const version = useRef(profile.version);
  const [logoOnFile, setLogoOnFile] = useState(profile.logo_url);
  const [logo, setLogo] = useState<LogoChange | null>(null);
  // The picture recorded by a save the database then refused: the next one sets it, without a second record.
  const attached = useRef<{ path: string; id: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const resolver = useMemo<Resolver<ShopFormValues>>(
    () => (values) => {
      const normalized = normalize(values);
      const problems = checkShopForm(normalized);
      if (Object.keys(problems).length === 0) return { values: normalized, errors: {} };
      return { values: {}, errors: fieldErrors(problems, text) };
    },
    [text],
  );
  const form = useForm<ShopFormValues>({ defaultValues: formValues(profile), resolver });
  const { errors } = form.formState;
  const vatRegistered = useWatch({ control: form.control, name: 'vat_registered' });
  // Read-only mode holds the command: the fields wait with it (PermissionGate says why, under «احفظ»).
  const editable = decideCommand(access, { permission: 'shop.settings', command: 'update_shop_profile' }).kind === 'allowed';

  const attach = useRpcMutation<{ attachment_id: string }>('create_attachment');
  const update = useRpcMutation<{ shop: ShopProfile; version: number }>('update_shop_profile');

  async function save(values: ShopFormValues) {
    setSaving(true);
    try {
      let logoChange: { logo_attachment_id: string | null } | null = null;
      if (logo?.kind === 'remove') logoChange = { logo_attachment_id: null };
      if (logo?.kind === 'file' && files !== null) {
        if (attached.current?.path !== logo.path) {
          // The file first, where the record will say it is; then the record (contracts create_attachment).
          await files.put(logo.path, logo.file);
          const { attachment_id } = await attach.mutateAsync({
            kind: 'logo',
            entity_type: 'shop',
            entity_id: profile.id,
            storage_path: logo.path,
            sha256: logo.sha256,
            mime: logo.file.type,
            bytes: logo.file.size,
          });
          attached.current = { path: logo.path, id: attachment_id };
        }
        logoChange = { logo_attachment_id: attached.current.id };
      }
      const saved = await update.mutateAsync({ version: version.current, ...profileChanges(values), ...logoChange });
      attached.current = null;
      version.current = saved.version;
      setLogoOnFile(saved.shop.logo_url);
      setLogo(null);
      form.reset(formValues(saved.shop));
      toast.success(t('actions.save.done'));
    } catch (caught) {
      const error = PixaError.from(caught);
      const found = problemOf(error, values);
      if (found !== null) {
        form.setError(found.field, { type: 'server', message: text(found.field, found.problem) }, { shouldFocus: true });
      } else {
        const said = error.describe();
        toast.error(said.message, said.hint ?? undefined);
      }
    } finally {
      setSaving(false);
    }
  }

  const fieldError = (field: ShopFormField): string | undefined => {
    if (!field.startsWith('address.')) return errors[field as 'trade_name']?.message;
    return errors.address?.[fieldKey(field) as AddressField]?.message;
  };

  return (
    <form noValidate onSubmit={(event) => void form.handleSubmit(save)(event)} className="flex max-w-prose flex-col gap-6" data-slot="shop-settings">
      <p className="text-15 text-ink-2">{t('shopSettings.lead')}</p>
      <fieldset disabled={!editable} className="flex min-w-0 flex-col gap-6">
        <FormPanel title={t('shopSettings.sections.shop')}>
          <Field label={t('shopSettings.fields.trade_name')} hint={t('shopSettings.hints.trade_name')} error={fieldError('trade_name')} required>
            <Input {...form.register('trade_name')} autoComplete="organization" />
          </Field>
          <Field label={t('shopSettings.fields.legal_name')} hint={t('shopSettings.hints.legal_name')} error={fieldError('legal_name')}>
            <Input {...form.register('legal_name')} />
          </Field>
          {files === null ? null : (
            <LogoField
              shopId={profile.id}
              shopName={profile.trade_name}
              onFile={logoOnFile}
              change={logo}
              onChange={setLogo}
              disabled={!editable}
            />
          )}
        </FormPanel>

        <FormPanel title={t('shopSettings.sections.tax')}>
          <Controller
            control={form.control}
            name="vat_registered"
            render={({ field }) => (
              <label className="flex cursor-pointer items-center gap-1 text-15 text-ink">
                <Checkbox
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked)}
                  onBlur={field.onBlur}
                  disabled={!editable}
                  data-slot="vat-registered"
                />
                {t('shopSettings.fields.vat_registered')}
              </label>
            )}
          />
          {vatRegistered ? (
            <Field label={t('shopSettings.fields.vat_number')} hint={t('shopSettings.hints.vat_number')} error={fieldError('vat_number')} required>
              <Input {...form.register('vat_number')} dir="ltr" inputMode="numeric" autoComplete="off" />
            </Field>
          ) : null}
          <Field label={t('shopSettings.fields.cr_number')} hint={t('shopSettings.hints.cr_number')} error={fieldError('cr_number')}>
            <Input {...form.register('cr_number')} dir="ltr" inputMode="numeric" autoComplete="off" />
          </Field>
        </FormPanel>

        <FormPanel title={t('shopSettings.sections.address')} description={t('shopSettings.hints.address')}>
          <div className="grid gap-4 sm:grid-cols-2">
            {ADDRESS_FIELDS.map((field) => {
              const numeric = field !== 'short_address' && field in ADDRESS_FORMATS;
              const hint = field in ADDRESS_FORMATS ? t(`shopSettings.hints.${field as keyof typeof ADDRESS_FORMATS}`) : undefined;
              return (
                <Field
                  key={field}
                  label={t(`shopSettings.fields.${field}`)}
                  hint={hint}
                  error={fieldError(`address.${field}`)}
                  required={(ADDRESS_REQUIRED as readonly string[]).includes(field)}
                >
                  <Input
                    {...form.register(`address.${field}`)}
                    dir={field in ADDRESS_FORMATS ? 'ltr' : undefined}
                    inputMode={numeric ? 'numeric' : undefined}
                    autoComplete="off"
                  />
                </Field>
              );
            })}
          </div>
        </FormPanel>
      </fieldset>

      <div className="flex justify-end">
        <PermissionGate permission="shop.settings" command="update_shop_profile">
          {(held) => (
            <Button type="submit" variant="primary" loading={saving} {...held}>
              {t('actions.save.label')}
            </Button>
          )}
        </PermissionGate>
      </div>
    </form>
  );
}

/** One group of the form: a panel with its heading, and a line under it when the group needs one. */
function FormPanel({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-4 rounded-18 bg-panel p-4 md:p-6">
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="text-17 font-semibold text-ink">
          {title}
        </h2>
        {description === undefined ? null : <p className="text-13 text-ink-2">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** A file kept by the adapter (its FileStore), as a data URL for an <img>: per path, which names one file for good. */
function useStoredImage(path: string | null): string | null {
  const port = usePort();
  const files = port.files;
  const { data } = useQuery({
    queryKey: ['file', path],
    queryFn: async () => {
      const blob = path === null || files === null ? null : await files.get(path);
      return blob === null ? null : await dataUrlOf(blob);
    },
    enabled: path !== null && files !== null,
    staleTime: Infinity,
    // In this browser, or the Storage's signed URL with the server (phase 5): the hooks' own rule.
    networkMode: port.networkMode,
  });
  return data ?? null;
}

/**
 * The logo: what is on file (or the picture just chosen), «اختر صورة» and
 * «أزل الشعار». The picture is checked here (PNG, JPG or WebP, up to 1 MB)
 * and sent with the form.
 */
function LogoField({
  shopId,
  shopName,
  onFile,
  change,
  onChange,
  disabled,
}: {
  shopId: string;
  shopName: string;
  onFile: string | null;
  change: LogoChange | null;
  onChange: (change: LogoChange | null) => void;
  disabled: boolean;
}) {
  const t = useT();
  const demo = useDemoControls() !== null;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const stored = useStoredImage(onFile);
  const [error, setError] = useState<string | null>(null);
  const preview = change === null ? stored : change.kind === 'file' ? change.preview : null;
  const showing = preview !== null || (change === null && onFile !== null);

  async function choose(file: File | undefined) {
    if (file === undefined) return;
    const problem = logoProblem(file);
    if (problem !== null || !isLogoType(file.type)) {
      setError(problem === 'size' ? t('shopSettings.errors.logoSize') : t('shopSettings.errors.logoType'));
      return;
    }
    setError(null);
    const sha256 = await sha256Hex(file);
    onChange({ kind: 'file', file, sha256, path: logoPath(shopId, sha256, file.type), preview: await dataUrlOf(file) });
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-hint`} className="flex flex-col gap-2" data-slot="logo-field">
      <span id={`${id}-label`} className="text-13 font-medium text-ink">
        {t('shopSettings.fields.logo')}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-12 border border-line bg-surface">
          {preview === null ? (
            <ImageIcon aria-hidden className="size-6 text-ink-2" />
          ) : (
            <img src={preview} alt={t('shopSettings.logo.alt', { shop: shopName })} className="size-full object-contain" />
          )}
        </span>
        {preview === null && !showing ? <span className="text-13 text-ink-2">{t('shopSettings.logo.none')}</span> : null}
        <Button icon={<Upload />} onClick={() => input.current?.click()} aria-disabled={disabled || undefined}>
          {t('shopSettings.logo.choose')}
        </Button>
        {showing ? (
          <Button
            variant="quiet"
            aria-disabled={disabled || undefined}
            onClick={() => {
              setError(null);
              // A picture just chosen goes back to what is on file; what is on file goes.
              onChange(change?.kind === 'file' && onFile === null ? null : { kind: 'remove' });
            }}
          >
            {t('shopSettings.logo.remove')}
          </Button>
        ) : null}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          data-slot="logo-input"
          onChange={(event) => {
            void choose(event.target.files?.[0]);
            // The same picture chosen again is a change again.
            event.target.value = '';
          }}
        />
      </div>
      {error === null ? null : (
        <p role="alert" className="text-13 text-bad">
          {error}
        </p>
      )}
      <p id={`${id}-hint`} className="text-13 text-ink-2">
        {t('shopSettings.hints.logo')}
        {demo ? ` ${t('shopSettings.hints.logoDemo')}` : null}
      </p>
    </div>
  );
}
