import { Archive, RotateCcw } from 'lucide-react';
import { useCallback, useState, type FormEvent, type ReactNode } from 'react';
import { PixaError, useRpcMutation, type Json } from '@/backend';
import {
  amountText,
  Button,
  buttonClasses,
  ConfirmDialog,
  Field,
  formatMoney,
  Input,
  Money,
  MoneyInput,
  Notice,
  PermissionGate,
  readAmount,
  Select,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  StatusBadge,
  toAsciiDigits,
  useAccess,
  useToast,
} from '@/design';
import { errorText, useI18n } from '@/i18n';
import { FACT_SEPARATOR, optionName } from './catalog';
import { detailsInWords, errorField, useInventoryErrorText } from './errors';
import { useBranches } from './shop';
import { TAX_CATEGORIES, type ProductDetail, type TaxCategory, type Variant } from './types';
import { NameParts } from './name-parts';

export interface OptionSheetProps {
  detail: ProductDetail;
  variantId: string | null;
  /** A new number each time the sheet opens: the form starts from the option as it is. */
  session: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The fields save_variant names in its errors that this sheet shows under them. */
const FIELDS = ['color', 'storage', 'region', 'sku', 'barcode', 'price', 'tax_category', 'reorder_point'] as const;
type OptionField = (typeof FIELDS)[number];

const SKU = /^\S{1,64}$/;
const BARCODE = /^[!-~]{1,64}$/;

/**
 * One option of a product: its stock in each branch, its prices over time,
 * and (with catalog.manage) its fields to change with save_variant, or the
 * option archived (archive_catalog_item refuses one with stock).
 */
export function OptionSheet({ detail, variantId, session, open, onOpenChange }: OptionSheetProps) {
  const { t } = useI18n();
  const variant = detail.variants.find((item) => item.id === variantId) ?? null;
  const separator = FACT_SEPARATOR;
  return (
    <Sheet open={open && variant !== null} onOpenChange={onOpenChange}>
      <SheetContent>
        {variant ? (
          <>
            <SheetHeader>
              <SheetTitle>
                <NameParts text={optionName(variant, separator) ?? t('inventory.product.onlyOption')} />
              </SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-2">
                <span dir="auto">{detail.product.name}</span>
                {variant.archived ? <StatusBadge tone="neutral">{t('inventory.option.archived')}</StatusBadge> : null}
              </SheetDescription>
            </SheetHeader>
            <OptionContent key={session} detail={detail} variant={variant} onDone={() => onOpenChange(false)} />
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** «87», or null for nothing; NaN for anything else. */
function readCount(text: string): number | null {
  const value = toAsciiDigits(text).trim();
  if (value === '') return null;
  return /^\d{1,7}$/.test(value) && Number(value) <= 1_000_000 ? Number(value) : Number.NaN;
}

function OptionContent({ detail, variant, onDone }: { detail: ProductDetail; variant: Variant; onDone: () => void }) {
  const { t, language } = useI18n();
  const toast = useToast();
  const access = useAccess();
  const manage = access.can('catalog.manage');
  const [initial] = useState(() => ({
    color: variant.color ?? '',
    storage: variant.storage ?? '',
    region: variant.region ?? '',
    sku: variant.sku ?? '',
    barcode: variant.barcode ?? '',
    price: amountText(variant.price),
    tax: variant.tax_category,
    reorder: variant.reorder_point === null ? '' : String(variant.reorder_point),
  }));
  const [values, setValues] = useState(initial);
  const [sent, setSent] = useState(false);
  const save = useRpcMutation<{ variant_id: string; version: number }>('save_variant');
  const archive = useRpcMutation('archive_catalog_item');

  const nameField = useCallback(
    (field: string) => {
      const names: Record<OptionField, string> = {
        color: t('inventory.option.fields.color'),
        storage: t('inventory.option.fields.storage'),
        region: t('inventory.option.fields.region'),
        sku: t('inventory.option.fields.sku'),
        barcode: t('inventory.option.fields.barcode'),
        price: t('inventory.option.fields.price'),
        tax_category: t('inventory.option.fields.tax'),
        reorder_point: t('inventory.option.fields.reorderPoint'),
      };
      return (names as Record<string, string | undefined>)[field];
    },
    [t],
  );
  const serverError = useInventoryErrorText(save.error, nameField);
  const serverField = errorField(save.error);
  const fieldError = (field: OptionField) => (serverError && serverField === field ? serverError.message : undefined);
  const generalError = serverError && !(FIELDS as readonly (string | null)[]).includes(serverField) ? serverError : null;

  const price = readAmount(values.price);
  const reorder = readCount(values.reorder);
  const errors: Partial<Record<OptionField, string>> = {};
  if (price.kind === 'empty') errors.price = t('inventory.productForm.errors.priceRequired');
  if (price.kind === 'invalid') errors.price = t('inventory.productForm.errors.priceInvalid');
  if (price.kind === 'over') errors.price = t('inventory.productForm.errors.priceOver', { max: formatMoney(price.max).text });
  if (values.sku.trim() !== '' && !SKU.test(values.sku.trim())) errors.sku = t('inventory.productForm.errors.codeFormat');
  if (values.barcode.trim() !== '' && !BARCODE.test(values.barcode.trim())) errors.barcode = t('inventory.productForm.errors.codeFormat');
  if (Number.isNaN(reorder)) errors.reorder_point = t('inventory.option.reorderInvalid');
  const shown = (field: OptionField) => (sent ? errors[field] : undefined) ?? fieldError(field);

  const set = (patch: Partial<typeof values>) => setValues({ ...values, ...patch });
  const optional = (text: string) => (text.trim() === '' ? null : text.trim());

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(true);
    if (Object.keys(errors).length > 0) return;
    const changes: Record<string, Json> = {};
    for (const key of ['color', 'storage', 'region', 'sku', 'barcode'] as const) {
      if (values[key].trim() !== initial[key]) changes[key] = optional(values[key]);
    }
    if (values.price.trim() !== initial.price && price.kind === 'amount') changes.price = price.halalas;
    if (values.tax !== initial.tax) changes.tax_category = values.tax;
    if (values.reorder.trim() !== initial.reorder) changes.reorder_point = reorder;
    if (Object.keys(changes).length === 0) {
      onDone();
      return;
    }
    save.mutate(
      { product_id: detail.product.id, variant_id: variant.id, version: variant.version, ...changes },
      {
        onSuccess: () => {
          toast.success(t('inventory.option.save.done'));
          onDone();
        },
      },
    );
  };

  const setArchived = async (archived: boolean) => {
    try {
      await archive.mutateAsync({ entity: 'variant', id: variant.id, archived });
      toast.success(archived ? t('inventory.option.archive.done') : t('inventory.option.restore.done'));
      onDone();
    } catch (error) {
      const pixa = PixaError.from(error);
      const text = errorText(pixa.key, detailsInWords(pixa.details, t), language);
      toast.error(text.message, text.hint ?? '');
      throw error;
    }
  };

  const label = variant.label;
  const archiveAction = (
    <PermissionGate permission="catalog.manage" command="archive_catalog_item" feature="inventory">
      {(held) =>
        variant.archived ? (
          <Button icon={<RotateCcw />} {...held} loading={archive.isPending} onClick={() => void setArchived(false).catch(() => undefined)}>
            {t('inventory.option.restore.label')}
          </Button>
        ) : (
          <ConfirmDialog
            trigger={
              <Button icon={<Archive />} {...held}>
                {t('inventory.option.archive.label')}
              </Button>
            }
            title={t('inventory.option.archiveConfirm.title', { label })}
            description={t('inventory.option.archiveConfirm.description')}
            confirmLabel={t('inventory.option.archive.label')}
            onConfirm={() => setArchived(true)}
          />
        )
      }
    </PermissionGate>
  );

  const facts = <OptionFacts detail={detail} variant={variant} />;
  if (!manage) {
    return (
      <>
        <SheetBody className="flex flex-col gap-6">
          <OptionFields variant={variant} />
          {facts}
        </SheetBody>
        <SheetFooter>
          <SheetClose className={buttonClasses()}>{t('actions.close.label')}</SheetClose>
        </SheetFooter>
      </>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          {generalError ? <Notice tone="bad" alert title={generalError.message} description={generalError.hint} /> : null}
          <Field label={t('inventory.option.fields.price')} hint={t('inventory.option.hints.price')} error={shown('price')}>
            <MoneyInput value={values.price} onChange={(event) => set({ price: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('inventory.option.fields.storage')} error={shown('storage')}>
              <Input value={values.storage} onChange={(event) => set({ storage: event.target.value })} dir="ltr" maxLength={60} autoComplete="off" />
            </Field>
            <Field label={t('inventory.option.fields.color')} error={shown('color')}>
              <Input value={values.color} onChange={(event) => set({ color: event.target.value })} dir="auto" maxLength={60} autoComplete="off" />
            </Field>
          </div>
          <Field label={t('inventory.option.fields.region')} hint={t('inventory.option.hints.region')} error={shown('region')}>
            <Input value={values.region} onChange={(event) => set({ region: event.target.value })} dir="auto" maxLength={60} autoComplete="off" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('inventory.option.fields.sku')} error={shown('sku')}>
              <Input
                value={values.sku}
                onChange={(event) => set({ sku: event.target.value })}
                dir="ltr"
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <Field label={t('inventory.option.fields.barcode')} error={shown('barcode')}>
              <Input
                value={values.barcode}
                onChange={(event) => set({ barcode: event.target.value })}
                dir="ltr"
                inputMode="numeric"
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('inventory.option.fields.tax')} error={shown('tax_category')}>
              <Select value={values.tax} onChange={(event) => set({ tax: event.target.value as TaxCategory })}>
                {TAX_CATEGORIES.map((code) => (
                  <option key={code} value={code}>
                    {t(`inventory.taxCategories.${code}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('inventory.option.fields.reorderPoint')} error={shown('reorder_point')}>
              <Input
                value={values.reorder}
                onChange={(event) => set({ reorder: event.target.value })}
                inputMode="numeric"
                dir="ltr"
                maxLength={7}
                autoComplete="off"
                className="tabular-nums"
              />
            </Field>
          </div>
        </div>
        {facts}
      </SheetBody>
      <SheetFooter className="sm:justify-between">
        {archiveAction}
        <Button type="submit" variant="primary" loading={save.isPending}>
          {t('inventory.option.save.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}

function FactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2 last:border-b-0">
      <dt className="text-13 text-ink-2">{label}</dt>
      <dd className="min-w-0 text-15 text-ink">{children}</dd>
    </div>
  );
}

/** The option's fields, read only, for a member without catalog.manage. */
function OptionFields({ variant }: { variant: Variant }) {
  const { t } = useI18n();
  return (
    <dl className="flex flex-col">
      <FactRow label={t('inventory.option.fields.price')}>
        <Money halalas={variant.price} decimals="always" />
      </FactRow>
      {variant.sku ? (
        <FactRow label={t('inventory.option.fields.sku')}>
          <span dir="ltr">{variant.sku}</span>
        </FactRow>
      ) : null}
      {variant.barcode ? (
        <FactRow label={t('inventory.option.fields.barcode')}>
          <span dir="ltr">{variant.barcode}</span>
        </FactRow>
      ) : null}
      <FactRow label={t('inventory.option.fields.tax')}>{t(`inventory.taxCategories.${variant.tax_category}`)}</FactRow>
    </dl>
  );
}

/** Its stock in each branch, its cost for cost.view, and its prices over time. */
function OptionFacts({ detail, variant }: { detail: ProductDetail; variant: Variant }) {
  const { t, format } = useI18n();
  const access = useAccess();
  const branches = useBranches();
  const separator = FACT_SEPARATOR;
  const rows = detail.stock.filter((row) => row.variant_id === variant.id);
  const prices = detail.price_history.filter((entry) => entry.variant_id === variant.id);
  const cost = access.can('cost.view') ? variant.avg_cost : null;
  const costRow =
    cost !== null ? (
      <FactRow label={t('inventory.option.fields.cost')}>
        <Money halalas={cost} decimals="always" />
      </FactRow>
    ) : null;
  return (
    <>
      {detail.product.tracking !== 'none' ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-15 font-semibold text-ink">{t('inventory.option.stock')}</h3>
          <dl className="flex flex-col">
            {rows.map((row) => {
              const extra = [
                row.reserved > 0 ? `${t('inventory.option.buckets.reserved')} ${format.number(row.reserved)}` : null,
                row.faulty > 0 ? `${t('inventory.option.buckets.faulty')} ${format.number(row.faulty)}` : null,
                row.in_transit > 0 ? `${t('inventory.option.buckets.inTransit')} ${format.number(row.in_transit)}` : null,
              ].filter(Boolean);
              return (
                <FactRow key={row.branch_id} label={branches.name(row.branch_id)}>
                  <span className="tabular-nums">
                    {[`${t('inventory.option.buckets.onHand')} ${format.number(row.on_hand)}`, ...extra].join(separator)}
                  </span>
                </FactRow>
              );
            })}
            {rows.length === 0 ? (
              <FactRow label={t('inventory.option.buckets.onHand')}>
                <span className="tabular-nums">{format.number(0)}</span>
              </FactRow>
            ) : null}
            {costRow}
          </dl>
        </section>
      ) : costRow ? (
        <dl className="flex flex-col">{costRow}</dl>
      ) : null}
      {prices.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-15 font-semibold text-ink">{t('inventory.option.priceHistory')}</h3>
          <ol className="flex flex-col">
            {prices.map((entry) => (
              <li key={`${entry.at}-${entry.price}`} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-b border-line py-2 last:border-b-0">
                <Money halalas={entry.price} decimals="always" className="text-15 font-semibold text-ink" />
                <span className="text-13 text-ink-2">
                  {entry.by
                    ? t('inventory.option.priceSet', { by: entry.by, when: format.date(entry.at) })
                    : format.date(entry.at)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </>
  );
}
