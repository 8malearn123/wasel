import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRpcMutation, type Json } from '@/backend';
import {
  Button,
  buttonClasses,
  ChipInput,
  Field,
  Input,
  Notice,
  Select,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  toAsciiDigits,
  useToast,
} from '@/design';
import { useI18n } from '@/i18n';
import { FACT_SEPARATOR, identitiesFor, isTac, PATH_SEPARATOR, trackingsFor } from './catalog';
import { errorField, useInventoryErrorText } from './errors';
import { OptionsBuilder } from './options-builder';
import { allPriced, draftName, EMPTY_OPTIONS, MAX_OPTIONS, planOptions, type OptionsDraft } from './options';
import { PRODUCT_KINDS, type Identity, type Product, type ProductKind, type Tracking } from './types';
import { useCategories } from './use-categories';

export type ProductFormMode = { kind: 'create' } | { kind: 'edit'; product: Product };

export interface ProductFormSheetProps {
  mode: ProductFormMode;
  /** A new number each time the sheet opens: the form starts again. */
  session: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After create_product: the new product's id. */
  onCreated?: (productId: string) => void;
}

/** A SKU: no spaces, up to 64 characters (save_variant's rule). A barcode: printable ASCII. */
const SKU = /^\S{1,64}$/;
const BARCODE = /^[!-~]{1,64}$/;

/**
 * A product's sheet: a new one with its options (create_product), or its
 * own fields (update_product). Its options are added and changed on its
 * page afterwards (save_variant).
 */
export function ProductFormSheet({ mode, session, open, onOpenChange, onCreated }: ProductFormSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{mode.kind === 'create' ? t('inventory.productForm.createTitle') : t('inventory.productForm.editTitle')}</SheetTitle>
        </SheetHeader>
        <ProductForm key={session} mode={mode} onDone={() => onOpenChange(false)} onCreated={onCreated} />
      </SheetContent>
    </Sheet>
  );
}

/** «12» months, or null for none; NaN for anything else. */
function readMonths(text: string): number | null {
  const value = toAsciiDigits(text).trim();
  if (value === '') return null;
  return /^\d{1,3}$/.test(value) && Number(value) <= 120 ? Number(value) : Number.NaN;
}

function ProductForm({
  mode,
  onDone,
  onCreated,
}: {
  mode: ProductFormMode;
  onDone: () => void;
  onCreated?: (productId: string) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const categories = useCategories();
  const editing = mode.kind === 'edit' ? mode.product : null;
  const separator = FACT_SEPARATOR;

  const [kind, setKind] = useState<ProductKind>(editing?.kind ?? 'device');
  const [name, setName] = useState(editing?.name ?? '');
  const [brand, setBrand] = useState(editing?.brand ?? '');
  const [model, setModel] = useState(editing?.model ?? '');
  const [categoryId, setCategoryId] = useState(editing?.category_id ?? '');
  const [tracking, setTracking] = useState<Tracking>(editing?.tracking ?? 'serialized');
  const [identity, setIdentity] = useState<Identity>('imei');
  const [warranty, setWarranty] = useState(editing?.warranty_months == null ? '' : String(editing.warranty_months));
  const [tacs, setTacs] = useState<string[]>(editing?.tac_codes ?? []);
  const [tacRefused, setTacRefused] = useState<string | null>(null);
  const [options, setOptions] = useState<OptionsDraft>(EMPTY_OPTIONS);
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [sent, setSent] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  const create = useRpcMutation<{ product_id: string; variant_ids: string[] }>('create_product');
  const update = useRpcMutation<{ product_id: string; version: number }>('update_product');
  const mutation = editing ? update : create;

  const plan = useMemo(() => planOptions(options), [options]);
  // One plain option (an accessory, a charger): its SKU and barcode are asked here.
  const single = !editing && plan.add.length === 1 && options.colors.length === 0 && options.storages.length === 0;

  const nameField = useCallback(
    (field: string): string | undefined => {
      const names: Record<string, string> = {
        name: t('inventory.productForm.name'),
        brand: t('inventory.productForm.brand'),
        model: t('inventory.productForm.model'),
        category_id: t('inventory.productForm.category'),
        tracking: t('inventory.productForm.tracking'),
        warranty_months: t('inventory.productForm.warranty'),
        identity: t('inventory.productForm.identity'),
        price: t('inventory.productForm.price'),
        sku: t('inventory.productForm.sku'),
        barcode: t('inventory.productForm.barcode'),
      };
      if (field.startsWith('tac_codes')) return t('inventory.productForm.tac');
      const option = /^variants\[(\d+)\](?:\.(\w+))?$/.exec(field);
      if (option) {
        const draft = plan.add[Number(option[1])];
        const parts = [draft ? draftName(draft, separator) : null, option[2] ? names[option[2]] : null];
        return parts.filter(Boolean).join(separator) || t('inventory.productForm.options');
      }
      return names[field];
    },
    [t, plan.add, separator],
  );
  const serverError = useInventoryErrorText(mutation.error, nameField);
  const serverField = errorField(mutation.error);

  const kinds = editing ? [editing.kind] : PRODUCT_KINDS;
  const trackings = trackingsFor(kind);
  const identities = identitiesFor(kind, tracking);
  const months = readMonths(warranty);

  const errors = {
    name: name.trim() === '' ? t('inventory.productForm.errors.nameRequired') : null,
    warranty: Number.isNaN(months) ? t('inventory.productForm.errors.warrantyInvalid') : null,
    sku: single && sku.trim() !== '' && !SKU.test(sku.trim()) ? t('inventory.productForm.errors.codeFormat') : null,
    barcode: single && barcode.trim() !== '' && !BARCODE.test(barcode.trim()) ? t('inventory.productForm.errors.codeFormat') : null,
    options: !editing && (plan.add.length === 0 || plan.add.length > MAX_OPTIONS || !allPriced(plan)),
  };
  const invalid = Object.values(errors).some(Boolean);
  const shown = (error: string | null, field: string) => (sent ? error : null) ?? (serverError && serverField === field ? serverError.message : null);
  // Errors a field shows under it; the rest show at the end of the form.
  const ownFields = ['name', 'warranty_months', ...(single ? ['variants[0].sku', 'variants[0].barcode'] : [])];
  const generalError = serverError && !ownFields.includes(serverField ?? '') ? serverError : null;

  // After a send that the form refuses: to the first field that says why.
  useEffect(() => {
    if (attempt === 0) return;
    const fields = Array.from(formRef.current?.elements ?? []);
    const first = fields.find((element) => element.getAttribute('aria-invalid') === 'true');
    if (first instanceof HTMLElement) first.focus();
  }, [attempt]);

  const chooseKind = (next: ProductKind) => {
    const nextTracking = trackingsFor(next)[0] ?? 'none';
    setKind(next);
    setTracking(nextTracking);
    setIdentity(identitiesFor(next, nextTracking)[0] ?? 'none');
  };
  const chooseTracking = (next: Tracking) => {
    setTracking(next);
    setIdentity(identitiesFor(kind, next)[0] ?? 'none');
  };

  const optional = (text: string) => (text.trim() === '' ? null : text.trim());

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(true);
    if (invalid) {
      setAttempt(attempt + 1);
      return;
    }
    if (editing) {
      const params: Record<string, Json> = { product_id: editing.id, version: editing.version };
      if (name.trim() !== editing.name) params.name = name.trim();
      if (optional(brand) !== editing.brand) params.brand = optional(brand);
      if (optional(model) !== editing.model) params.model = optional(model);
      if ((categoryId || null) !== editing.category_id) params.category_id = categoryId || null;
      if (tracking !== editing.tracking) params.tracking = tracking;
      if (months !== editing.warranty_months) params.warranty_months = months;
      if (tacs.join() !== editing.tac_codes.join()) params.tac_codes = tacs;
      if (Object.keys(params).length === 2) {
        onDone();
        return;
      }
      update.mutate(params, {
        onSuccess: () => {
          toast.success(t('inventory.productForm.save.done'));
          onDone();
        },
      });
      return;
    }
    const variants = plan.add.map((option) => ({
      ...(option.color !== null ? { color: option.color } : {}),
      ...(option.storage !== null ? { storage: option.storage } : {}),
      identity,
      price: option.reading.kind === 'amount' ? option.reading.halalas : 0,
      ...(single && sku.trim() !== '' ? { sku: sku.trim() } : {}),
      ...(single && barcode.trim() !== '' ? { barcode: barcode.trim() } : {}),
    }));
    const productName = name.trim();
    create.mutate(
      {
        kind,
        name: productName,
        brand: optional(brand),
        model: optional(model),
        category_id: categoryId || null,
        tracking,
        warranty_months: months,
        tac_codes: kind === 'device' ? tacs : [],
        variants,
      },
      {
        onSuccess: (data) => {
          toast.success(t('inventory.productForm.create.done', { name: productName }));
          onDone();
          onCreated?.(data.product_id);
        },
      },
    );
  };

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="flex flex-col gap-4">
        {kinds.length > 1 ? (
          <Field label={t('inventory.productForm.kind')}>
            <Select value={kind} onChange={(event) => chooseKind(event.target.value as ProductKind)}>
              {kinds.map((value) => (
                <option key={value} value={value}>
                  {t(`inventory.kinds.${value}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={t('inventory.productForm.name')} hint={t('inventory.productForm.nameHint')} required error={shown(errors.name, 'name')}>
          <Input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" dir="auto" maxLength={200} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('inventory.productForm.brand')}>
            <Input value={brand} onChange={(event) => setBrand(event.target.value)} autoComplete="off" dir="auto" maxLength={100} />
          </Field>
          <Field label={t('inventory.productForm.model')}>
            <Input value={model} onChange={(event) => setModel(event.target.value)} autoComplete="off" dir="auto" maxLength={100} />
          </Field>
        </div>
        <Field label={t('inventory.productForm.category')}>
          <Select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
            <option value="">{t('inventory.productForm.noCategory')}</option>
            {categories.tree.map((node) => (
              <option key={node.id} value={node.id}>
                {node.path.join(PATH_SEPARATOR)}
              </option>
            ))}
            {/* A category archived since: still the product's until changed. */}
            {categoryId !== '' && !categories.tree.some((node) => node.id === categoryId) ? (
              <option value={categoryId}>{categories.path(categoryId) ?? ''}</option>
            ) : null}
          </Select>
        </Field>
        {trackings.length > 1 ? (
          <Field label={t('inventory.productForm.tracking')} hint={t('inventory.productForm.trackingHint')}>
            <Select value={tracking} onChange={(event) => chooseTracking(event.target.value as Tracking)}>
              {trackings.map((value) => (
                <option key={value} value={value}>
                  {t(`inventory.tracking.${value}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {!editing && identities.length > 1 ? (
          <Field label={t('inventory.productForm.identity')} hint={t('inventory.productForm.identityHint')}>
            <Select value={identity} onChange={(event) => setIdentity(event.target.value as Identity)}>
              {identities.map((value) => (
                <option key={value} value={value}>
                  {t(`inventory.identity.${value}`)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label={t('inventory.productForm.warranty')} error={shown(errors.warranty, 'warranty_months')}>
          <Input
            value={warranty}
            onChange={(event) => setWarranty(event.target.value)}
            inputMode="numeric"
            dir="ltr"
            maxLength={3}
            autoComplete="off"
            className="tabular-nums"
          />
        </Field>
        {kind === 'device' ? (
          <Field
            label={t('inventory.productForm.tac')}
            hint={t('inventory.productForm.tacHint')}
            error={tacRefused ? t('inventory.productForm.errors.tacInvalid', { value: tacRefused }) : null}
          >
            <ChipInput
              values={tacs}
              onValuesChange={(values) => {
                setTacs(values);
                setTacRefused(null);
              }}
              label={t('inventory.productForm.tac')}
              normalize={(value) => {
                const digits = toAsciiDigits(value).replace(/\s+/g, '');
                return isTac(digits) ? digits : null;
              }}
              onRefuse={setTacRefused}
              inputMode="numeric"
              dir="ltr"
              max={50}
            />
          </Field>
        ) : null}

        {editing ? null : (
          <OptionsBuilder kind={kind} value={options} onChange={setOptions} plan={plan} showErrors={sent} />
        )}
        {single ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('inventory.productForm.sku')} error={shown(errors.sku, 'variants[0].sku')}>
              <Input value={sku} onChange={(event) => setSku(event.target.value)} dir="ltr" autoComplete="off" spellCheck={false} maxLength={64} />
            </Field>
            <Field label={t('inventory.productForm.barcode')} error={shown(errors.barcode, 'variants[0].barcode')}>
              <Input
                value={barcode}
                onChange={(event) => setBarcode(event.target.value)}
                dir="ltr"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                maxLength={64}
              />
            </Field>
          </div>
        ) : null}
        {generalError ? <Notice tone="bad" alert title={generalError.message} description={generalError.hint} /> : null}
      </SheetBody>
      <SheetFooter>
        <SheetClose className={buttonClasses()}>{t('actions.cancel.label')}</SheetClose>
        <Button type="submit" variant="primary" loading={mutation.isPending}>
          {editing ? t('inventory.productForm.save.label') : t('inventory.productForm.create.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}
