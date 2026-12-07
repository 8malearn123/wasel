import { Clock, Store } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useRpcMutation } from '@/backend';
import { Button, buttonClasses, EmptyState, Field, Input, NumPad, PermissionGate, useToast } from '@/design';
import { useT } from '@/i18n';
import type { OpenedShift } from './api';
import { useSaleErrorText } from './sale-errors';
import type { Till } from './use-till';

/** Where «الوردية» lives (the registry's `sell.shift`). */
export const SHIFT_PATH = '/sell/shift';

/**
 * Before the first sale: the drawer has no open shift, so the screen says so
 * and opens one a step away, with the cash in the drawer counted (contracts
 * M2, `open_shift`). A sale needs it whatever the tender (contracts 1.12).
 */
export function ShiftGate({ till }: { till: Till }) {
  const t = useT();
  const toast = useToast();
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState('');
  const open = useRpcMutation<OpenedShift>('open_shift');
  const error = useSaleErrorText(open.error);

  if (till.registerId === null) {
    return (
      <EmptyState icon={<Store />} title={t('sell.shiftGate.noRegisters')} description={t('sell.shiftGate.noRegistersFix')} />
    );
  }

  if (till.shift && till.shift.status !== 'open') {
    return (
      <EmptyState
        icon={<Clock />}
        title={t('sell.shiftGate.counted', { no: till.shift.shift_no, register: till.registerName })}
        description={t('sell.shiftGate.countedFix', { screen: t('screens.sell.shift') })}
        action={
          <Link to={SHIFT_PATH} className={buttonClasses({ variant: 'primary' })}>
            {t('sell.shiftGate.toShift', { screen: t('screens.sell.shift') })}
          </Link>
        }
      />
    );
  }

  const registerId = till.registerId;
  function submit(event: FormEvent, held: boolean) {
    event.preventDefault();
    if (open.isPending || held) return;
    const params: { register_id: string; opening_counted: number; note?: string } = { register_id: registerId, opening_counted: counted };
    if (note.trim() !== '') params.note = note.trim();
    open.mutate(params, {
      onSuccess: (shift) => {
        toast.success(t('sell.shiftGate.open.done', { no: shift.shift_no }));
        till.refetch();
      },
    });
  }

  return (
    <section aria-labelledby="shift-gate-title" className="mx-auto flex w-full max-w-dialog flex-col gap-5 rounded-18 bg-panel p-5 md:p-6">
      <div className="flex flex-col gap-2">
        <h2 id="shift-gate-title" className="text-20 font-semibold text-ink">
          {t('sell.shiftGate.title', { register: till.registerName })}
        </h2>
        <p className="text-15 text-ink-2">{t('sell.shiftGate.description')}</p>
      </div>
      <PermissionGate
        permission="shift.open"
        command="open_shift"
        feature="pos"
        fallback={
          <div className="flex flex-col gap-1 rounded-12 bg-wait-tint p-4 text-15 text-ink" role="note">
            <p className="font-semibold">{t('sell.shiftGate.cannotOpen')}</p>
            <p className="text-ink-2">{t('sell.shiftGate.cannotOpenFix')}</p>
          </div>
        }
      >
        {(held) => (
          <form onSubmit={(event) => submit(event, held['aria-disabled'] === true)} className="flex flex-col gap-5" noValidate>
            <NumPad
              value={counted}
              onValueChange={setCounted}
              label={t('sell.shiftGate.float')}
              hint={t('sell.shiftGate.floatHint')}
            />
            <Field label={t('sell.shiftGate.note')} hint={t('sell.shiftGate.noteHint')}>
              <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} />
            </Field>
            {error ? (
              <p role="alert" className="rounded-12 bg-bad-tint p-4 text-15 text-ink">
                <span className="font-semibold">{error.message}</span> {error.hint}
              </p>
            ) : null}
            <Button type="submit" variant="primary" size="lg" block loading={open.isPending} {...held}>
              {t('sell.shiftGate.open.label')}
            </Button>
          </form>
        )}
      </PermissionGate>
    </section>
  );
}
