import { RotateCcw, X } from 'lucide-react';
import { Button, ChipInput, Field, formatMoney, IconButton, MoneyInput, type AmountReading } from '@/design';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { FACT_SEPARATOR } from './catalog';
import { draftName, MAX_OPTIONS, normalizeStorage, STORAGE_SUGGESTIONS, type OptionsDraft, type OptionsPlan } from './options';
import type { ProductKind } from './types';
import { NameParts } from './name-parts';

export interface OptionsBuilderProps {
  kind: ProductKind;
  value: OptionsDraft;
  onChange: (next: OptionsDraft) => void;
  /** planOptions(value, the product's options): computed once by the form, which sends it. */
  plan: OptionsPlan;
  /** After a send: the prices and the count say what is wrong. */
  showErrors: boolean;
}

/**
 * A product's options from a few words: its colors and, for a device, its
 * storages, then one price per storage. Six colors and three storages are
 * 18 options, each shown before they are added, each removable. Options
 * the product has already are marked and left out.
 */
export function OptionsBuilder({ kind, value, onChange, plan, showErrors }: OptionsBuilderProps) {
  const { t } = useI18n();
  const separator = FACT_SEPARATOR;
  const set = (patch: Partial<OptionsDraft>) => onChange({ ...value, ...patch });

  const priceError = (reading: AmountReading | undefined): string | undefined => {
    if (!showErrors || reading === undefined) return undefined;
    switch (reading.kind) {
      case 'empty':
        return t('inventory.productForm.errors.priceRequired');
      case 'invalid':
        return t('inventory.productForm.errors.priceInvalid');
      case 'over':
        return t('inventory.productForm.errors.priceOver', { max: formatMoney(reading.max).text });
      case 'amount':
        return undefined;
    }
  };
  const count = plan.add.length;
  const countError = !showErrors
    ? null
    : count === 0
      ? t('inventory.productForm.errors.noOptions')
      : count > MAX_OPTIONS
        ? t('inventory.productForm.errors.tooMany', { count })
        : null;
  const named = plan.add.some((option) => option.storage !== null || option.color !== null) || plan.existing.length > 0;

  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="sr-only">{t('inventory.productForm.options')}</legend>
      <div className="flex flex-col gap-1">
        <p className="text-17 font-semibold text-ink" aria-hidden>
          {t('inventory.productForm.options')}
        </p>
        <p className="text-13 text-ink-2">{t('inventory.productForm.optionsHint')}</p>
      </div>
      <Field label={t('inventory.productForm.colors')}>
        <ChipInput
          values={value.colors}
          onValuesChange={(colors) => set({ colors })}
          label={t('inventory.productForm.colors')}
          placeholder={t('inventory.productForm.colorsPlaceholder')}
          dir="auto"
          max={MAX_OPTIONS}
        />
      </Field>
      {kind === 'device' ? (
        <Field label={t('inventory.productForm.storages')}>
          <ChipInput
            values={value.storages}
            onValuesChange={(storages) => set({ storages })}
            label={t('inventory.productForm.storages')}
            placeholder={t('inventory.productForm.storagesPlaceholder')}
            suggestions={STORAGE_SUGGESTIONS}
            normalize={normalizeStorage}
            dir="ltr"
            max={MAX_OPTIONS}
          />
        </Field>
      ) : null}

      {/* One price per storage, or one for all. */}
      <div className={cn('grid gap-4', value.storages.length > 1 && 'grid-cols-2')}>
        {value.storages.length > 0 ? (
          value.storages.map((storage) => (
            <Field
              key={storage}
              label={t('inventory.productForm.priceOf', { storage })}
              error={priceError(plan.prices.get(storage))}
            >
              <MoneyInput
                value={value.prices.byStorage[storage] ?? ''}
                onChange={(event) =>
                  set({ prices: { ...value.prices, byStorage: { ...value.prices.byStorage, [storage]: event.target.value } } })
                }
              />
            </Field>
          ))
        ) : (
          <Field label={t('inventory.productForm.price')} error={priceError(plan.prices.get(''))}>
            <MoneyInput value={value.prices.all} onChange={(event) => set({ prices: { ...value.prices, all: event.target.value } })} />
          </Field>
        )}
      </div>

      {named ? (
        <div className="flex flex-col gap-2">
          <p className="text-13 font-medium text-ink">
            {t('inventory.productForm.preview')}
            {separator}
            {t('inventory.products.optionCount', { count })}
          </p>
          <ul className="flex flex-wrap gap-2" aria-label={t('inventory.productForm.preview')}>
            {plan.add.map((option) => {
              const name = draftName(option, separator) ?? t('inventory.product.onlyOption');
              return (
                <li key={option.key} className="flex h-11 items-center gap-1 rounded-12 bg-surface ps-3 text-15 text-ink">
                  <span>
                    <NameParts text={name} />
                  </span>
                  <IconButton
                    variant="quiet"
                    label={t('inventory.productForm.removeOption', { label: name })}
                    icon={<X />}
                    onClick={() => set({ removed: [...value.removed, option.key] })}
                  />
                </li>
              );
            })}
            {plan.existing.map((option) => (
              <li key={option.key} className="flex h-11 items-center gap-2 rounded-12 border border-line px-3 text-15 text-ink-2">
                <span>
                  <NameParts text={draftName(option, separator) ?? t('inventory.product.onlyOption')} />
                </span>
                <span className="text-12">{t('inventory.productForm.exists')}</span>
              </li>
            ))}
          </ul>
          {plan.removed.length > 0 ? (
            <Button variant="quiet" className="-ms-4 self-start" icon={<RotateCcw />} onClick={() => set({ removed: [] })}>
              {t('inventory.productForm.restoreRemoved', { count: plan.removed.length })}
            </Button>
          ) : null}
        </div>
      ) : null}
      {countError ? <p className="text-13 text-bad">{countError}</p> : null}
    </fieldset>
  );
}
