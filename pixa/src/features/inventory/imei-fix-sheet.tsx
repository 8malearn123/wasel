import { CircleCheck } from 'lucide-react';
import { useCallback, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useRpcMutation, useRpcQuery, type Json } from '@/backend';
import {
  Button,
  buttonClasses,
  Field,
  imeiDigits,
  Input,
  isValidImei,
  Notice,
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
import { errorText, useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { errorField, useInventoryErrorText } from './errors';
import type { ImeiCheck, UnitDetail } from './types';

type Unit = UnitDetail['unit'];

/** A device's numbers, as correct_unit_imei takes them. */
const NUMBERS = ['imei1', 'imei2', 'serial_no'] as const;
type NumberKey = (typeof NUMBERS)[number];
type Values = Record<NumberKey, string>;

const IMEI_LENGTH = 15;

export interface ImeiFixSheetProps {
  unit: Unit;
  /** A new number each time the sheet opens: the form starts again from the device's numbers. */
  session: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * correct_unit_imei's sheet, for a number typed wrong at receiving: only for
 * a device in stock that was never sold, in the branch it is in (D33). Each
 * IMEI is checked as it is typed (check_imei): its check digit, and that no
 * other device of the shop has it. The old number stays in the lifeline.
 */
export function ImeiFixSheet({ unit, session, open, onOpenChange }: ImeiFixSheetProps) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t('inventory.imeiFix.title')}</SheetTitle>
          <SheetDescription>{t('inventory.imeiFix.description')}</SheetDescription>
        </SheetHeader>
        <ImeiFixForm key={session} unit={unit} onDone={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** A number as it is sent: an IMEI's digits, a serial number trimmed. */
function cleaned(key: NumberKey, text: string): string {
  return key === 'serial_no' ? text.trim() : imeiDigits(toAsciiDigits(text));
}

function ImeiFixForm({ unit, onDone }: { unit: Unit; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  // The numbers the device has; a dual-SIM phone has both IMEIs.
  const keys = NUMBERS.filter((key) => unit[key] !== null);
  const [values, setValues] = useState<Values>(() => ({
    imei1: unit.imei1 ?? '',
    imei2: unit.imei2 ?? '',
    serial_no: unit.serial_no ?? '',
  }));
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState(false);
  const [unchanged, setUnchanged] = useState(false);
  const mutation = useRpcMutation('correct_unit_imei');

  const nameField = useCallback(
    (field: string) =>
      field === 'imei1'
        ? t('inventory.unit.imei1')
        : field === 'imei2'
          ? t('inventory.unit.imei2')
          : field === 'serial_no'
            ? t('inventory.unit.serial')
            : field === 'reason'
              ? t('inventory.imeiFix.reason')
              : undefined,
    [t],
  );
  const serverError = useInventoryErrorText(mutation.error, nameField);
  const serverField = errorField(mutation.error);
  const fieldError = (field: string) => (serverError && serverField === field ? serverError.message : undefined);
  const generalError = serverError && !['imei1', 'imei2', 'serial_no', 'reason'].includes(serverField ?? '') ? serverError : null;

  const changes = (): Record<string, Json> => {
    const out: Record<string, Json> = {};
    for (const key of keys) {
      const now = cleaned(key, values[key]);
      if (now !== (unit[key] ?? '')) out[key] = now === '' ? null : now;
    }
    return out;
  };
  const imeiWrong = keys.some((key) => key !== 'serial_no' && !isValidImei(cleaned(key, values[key])));
  const reasonMissing = reason.trim() === '';

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(true);
    const numbers = changes();
    const nothing = Object.keys(numbers).length === 0;
    setUnchanged(nothing);
    if (nothing || imeiWrong || reasonMissing) return;
    mutation.mutate(
      { unit_id: unit.id, reason: reason.trim(), ...numbers },
      {
        onSuccess: () => {
          toast.success(t('inventory.imeiFix.submit.done'));
          onDone();
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="flex flex-col gap-4">
        {generalError ? <Notice tone="bad" alert title={generalError.message} description={generalError.hint} /> : null}
        {unchanged ? <Notice tone="bad" alert title={t('inventory.imeiFix.unchanged')} /> : null}
        {keys.map((key) =>
          key === 'serial_no' ? (
            <Field key={key} label={t('inventory.unit.serial')} error={fieldError(key)}>
              <Input
                value={values.serial_no}
                onChange={(event) => setValues({ ...values, serial_no: event.target.value })}
                dir="ltr"
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          ) : (
            <ImeiField
              key={key}
              label={key === 'imei1' ? t('inventory.unit.imei1') : t('inventory.unit.imei2')}
              value={values[key]}
              original={unit[key] ?? ''}
              unitId={unit.id}
              showInvalid={sent}
              serverError={fieldError(key)}
              onChange={(value) => setValues({ ...values, [key]: value })}
            />
          ),
        )}
        <Field
          label={t('inventory.imeiFix.reason')}
          hint={t('inventory.imeiFix.reasonHint')}
          required
          error={(sent && reasonMissing ? errorText('reason_required', null).message : undefined) ?? fieldError('reason')}
        >
          <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} autoComplete="off" dir="auto" />
        </Field>
      </SheetBody>
      <SheetFooter>
        <SheetClose className={buttonClasses()}>{t('actions.cancel.label')}</SheetClose>
        <Button type="submit" variant="primary" loading={mutation.isPending}>
          {t('inventory.imeiFix.submit.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}

interface ImeiFieldProps {
  label: string;
  value: string;
  /** The number the device has now. */
  original: string;
  unitId: string;
  /** After a send: a wrong number shows its error even before it is complete. */
  showInvalid: boolean;
  serverError: string | undefined;
  onChange: (value: string) => void;
}

/**
 * One IMEI, checked as it is typed: 15 digits with a right check digit
 * (here, at once), then check_imei for another device that has it.
 */
function ImeiField({ label, value, original, unitId, showInvalid, serverError, onChange }: ImeiFieldProps) {
  const { t, language } = useI18n();
  const digits = imeiDigits(toAsciiDigits(value));
  const changed = digits !== original;
  const complete = digits.length >= IMEI_LENGTH;
  const valid = isValidImei(digits);
  const check = useRpcQuery<ImeiCheck>('check_imei', { imei: digits }, { enabled: changed && valid, staleTime: 30_000 });
  const other = check.data?.existing_unit && check.data.existing_unit.id !== unitId ? check.data.existing_unit : null;

  let hint: ReactNode = t('inventory.imeiFix.imeiHint');
  let error: ReactNode = serverError;
  if (!changed) {
    hint = t('inventory.imeiFix.same');
  } else if ((complete || showInvalid) && !valid) {
    error = errorText('imei_invalid', { field: 'imei' }, language).message;
  } else if (valid && check.isFetching) {
    hint = t('inventory.imeiFix.checking');
  } else if (other) {
    error = (
      <span className="inline-flex flex-wrap items-center gap-x-2">
        {t('inventory.imeiFix.taken')}
        <Link to={`/inventory/units/${other.id}`} className={cn(buttonClasses({ variant: 'quiet' }), '-ms-4 text-bad')}>
          {t('inventory.imeiFix.openTaken')}
        </Link>
      </span>
    );
  } else if (valid && check.data) {
    hint = (
      <span className="inline-flex items-center gap-1 text-ok">
        <CircleCheck aria-hidden className="size-4 shrink-0" />
        {t('inventory.imeiFix.valid')}
      </span>
    );
  }

  return (
    <Field label={label} hint={<span aria-live="polite">{hint}</span>} error={error} announceError>
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        dir="ltr"
        inputMode="numeric"
        maxLength={20}
        autoComplete="off"
        spellCheck={false}
        className="tabular-nums"
      />
    </Field>
  );
}
