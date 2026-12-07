import { useCallback, useState, type FormEvent } from 'react';
import { useRpcMutation, type Json } from '@/backend';
import {
  amountText,
  Button,
  buttonClasses,
  Field,
  formatMoney,
  Input,
  MoneyInput,
  Notice,
  readAmount,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  toAsciiDigits,
  useToast,
} from '@/design';
import { useI18n } from '@/i18n';
import { errorField, useInventoryErrorText } from './errors';
import type { UnitDetail } from './types';
import { NameParts } from './name-parts';

type Unit = UnitDetail['unit'];

/** The fields update_unit names in its errors, and which of them this sheet shows. */
const FIELDS = ['grade', 'price', 'battery_health_pct', 'supplier_warranty_until', 'notes'] as const;
type UnitField = (typeof FIELDS)[number];

export interface UnitEditSheetProps {
  unit: Unit;
  supplierUntil: string | null;
  /** A new number each time the sheet opens: the form starts again from the device as it is. */
  session: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * update_unit's sheet: a device's grade, its own price (not a new one's,
 * which is its option's), battery health, supplier warranty and notes. A
 * price or grade changed shows in the lifeline.
 */
export function UnitEditSheet({ unit, supplierUntil, session, open, onOpenChange }: UnitEditSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t('inventory.unitEdit.title')}</SheetTitle>
          <SheetDescription>
            <NameParts text={unit.label} />
          </SheetDescription>
        </SheetHeader>
        <UnitEditForm key={session} unit={unit} supplierUntil={supplierUntil} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** «87», or null for nothing; NaN for anything else. */
function readPercent(text: string): number | null {
  const value = toAsciiDigits(text).trim();
  if (value === '') return null;
  return /^\d{1,3}$/.test(value) && Number(value) <= 100 ? Number(value) : Number.NaN;
}

function UnitEditForm({ unit, supplierUntil, onDone }: { unit: Unit; supplierUntil: string | null; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const isNew = unit.condition === 'new';
  const [initial] = useState(() => ({
    grade: unit.grade ?? '',
    price: amountText(unit.price),
    battery: unit.battery_health_pct === null ? '' : String(unit.battery_health_pct),
    warranty: supplierUntil ?? '',
    notes: unit.notes ?? '',
  }));
  const [grade, setGrade] = useState(initial.grade);
  const [price, setPrice] = useState(initial.price);
  const [battery, setBattery] = useState(initial.battery);
  const [warranty, setWarranty] = useState(initial.warranty);
  const [notes, setNotes] = useState(initial.notes);
  const [sent, setSent] = useState(false);
  const mutation = useRpcMutation('update_unit');

  const nameField = useCallback(
    (field: string) => {
      const names: Record<UnitField, string> = {
        grade: t('inventory.unitEdit.grade'),
        price: t('inventory.unitEdit.price'),
        battery_health_pct: t('inventory.unitEdit.battery'),
        supplier_warranty_until: t('inventory.unitEdit.supplierWarranty'),
        notes: t('inventory.unitEdit.notes'),
      };
      return (names as Record<string, string | undefined>)[field];
    },
    [t],
  );
  const serverError = useInventoryErrorText(mutation.error, nameField);
  const serverField = errorField(mutation.error);
  const fieldError = (field: UnitField) => (serverError && serverField === field ? serverError.message : undefined);
  const generalError = serverError && !(FIELDS as readonly (string | null)[]).includes(serverField) ? serverError : null;

  const priceReading = readAmount(price);
  const priceError = isNew
    ? null
    : priceReading.kind === 'invalid'
      ? t('inventory.productForm.errors.priceInvalid')
      : priceReading.kind === 'over'
        ? t('inventory.productForm.errors.priceOver', { max: formatMoney(priceReading.max).text })
        : null;
  const percent = readPercent(battery);
  const batteryError = Number.isNaN(percent) ? t('inventory.unitEdit.batteryInvalid') : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(true);
    if (priceError || batteryError) return;
    const params: Record<string, Json> = { unit_id: unit.id, version: unit.version };
    const changes: Record<string, Json> = {};
    if (grade.trim() !== initial.grade) changes.grade = grade.trim() === '' ? null : grade.trim();
    // Left empty, a device is sold at its option's price.
    if (!isNew && price.trim() !== initial.price) changes.price = priceReading.kind === 'amount' ? priceReading.halalas : null;
    if (battery.trim() !== initial.battery) changes.battery_health_pct = percent;
    if (warranty !== initial.warranty) changes.supplier_warranty_until = warranty === '' ? null : warranty;
    if (notes.trim() !== initial.notes) changes.notes = notes.trim() === '' ? null : notes.trim();
    if (Object.keys(changes).length === 0) {
      onDone();
      return;
    }
    mutation.mutate(
      { ...params, ...changes },
      {
        onSuccess: () => {
          toast.success(t('inventory.unitEdit.save.done'));
          onDone();
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="flex flex-col gap-4">
        {generalError ? <Notice tone="bad" alert title={generalError.message} description={generalError.hint} /> : null}
        <Field label={t('inventory.unitEdit.grade')} hint={t('inventory.unitEdit.gradeHint')} error={fieldError('grade')}>
          <Input value={grade} onChange={(event) => setGrade(event.target.value)} maxLength={20} autoComplete="off" dir="auto" />
        </Field>
        {isNew ? (
          <p className="text-13 text-ink-2">{t('inventory.unitEdit.newPrice')}</p>
        ) : (
          <Field
            label={t('inventory.unitEdit.price')}
            hint={t('inventory.unitEdit.priceHint')}
            error={(sent ? priceError : null) ?? fieldError('price')}
          >
            <MoneyInput value={price} onChange={(event) => setPrice(event.target.value)} />
          </Field>
        )}
        <Field
          label={t('inventory.unitEdit.battery')}
          error={(sent ? batteryError : null) ?? fieldError('battery_health_pct')}
        >
          <Input
            value={battery}
            onChange={(event) => setBattery(event.target.value)}
            inputMode="numeric"
            dir="ltr"
            maxLength={3}
            autoComplete="off"
            className="tabular-nums"
          />
        </Field>
        <Field label={t('inventory.unitEdit.supplierWarranty')} error={fieldError('supplier_warranty_until')}>
          <Input type="date" value={warranty} onChange={(event) => setWarranty(event.target.value)} dir="ltr" />
        </Field>
        <Field label={t('inventory.unitEdit.notes')} error={fieldError('notes')}>
          <Input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} autoComplete="off" dir="auto" />
        </Field>
      </SheetBody>
      <SheetFooter>
        <SheetClose className={buttonClasses()}>{t('actions.cancel.label')}</SheetClose>
        <Button type="submit" variant="primary" loading={mutation.isPending}>
          {t('inventory.unitEdit.save.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}
