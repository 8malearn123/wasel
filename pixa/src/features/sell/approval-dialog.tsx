import { ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { isPixaError, useRpcQuery } from '@/backend';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Spinner,
  toAsciiDigits,
} from '@/design';
import { useFormat, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { Approval, ApprovalNeed, Approver } from './api';
import { asParams } from './rpc';
import { useSaleErrorText } from './sale-errors';

interface ApprovalDialogProps {
  open: boolean;
  needs: readonly ApprovalNeed[];
  /** The command again with the approval; rejects with its error. */
  onApprove: (approval: Approval) => Promise<unknown>;
  onCancel: () => void;
  busy: boolean;
}

/**
 * A manager's PIN on this device (contracts 1.6), when the sale asks more
 * than the cashier may: a discount above their limit, a price change. Who
 * may approve here comes from `api.list_approvers`; a wrong PIN says how
 * many tries are left before it locks.
 */
export function ApprovalDialog({ open, needs, onApprove, onCancel, busy }: ApprovalDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onCancel())}>
      <DialogContent>{open ? <ApprovalForm needs={needs} onApprove={onApprove} onCancel={onCancel} busy={busy} /> : null}</DialogContent>
    </Dialog>
  );
}

function ApprovalForm({ needs, onApprove, onCancel, busy }: Omit<ApprovalDialogProps, 'open'>) {
  const t = useT();
  const format = useFormat();
  const query = needs.map((need) => (need.requested === null ? { perm: need.perm } : { perm: need.perm, requested: need.requested }));
  const approvers = useRpcQuery<{ approvers: Approver[] }>('list_approvers', asParams({ needs: query }), { staleTime: 0 });
  const [chosen, setChosen] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useSaleErrorText(failure);
  const list = approvers.data?.approvers ?? [];
  const selected = list.find((approver) => approver.member_id === chosen) ?? list.find((approver) => approver.locked_until === null);
  const percent = (bp: number) => format.percent(bp / 10_000);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || busy) return;
    const digits = toAsciiDigits(pin).trim();
    if (!/^\d{4,8}$/.test(digits)) return;
    setFailure(null);
    try {
      await onApprove({ approver_member_id: selected.member_id, pin: digits });
    } catch (error) {
      setFailure(error);
      setPin('');
      if (isPixaError(error) && error.key === 'approval_locked') void approvers.refetch();
    }
  }

  const attemptsLeft =
    isPixaError(failure) && failure.key === 'approval_invalid' && typeof (failure.details as { attempts_left?: unknown } | null)?.attempts_left === 'number'
      ? (failure.details as { attempts_left: number }).attempts_left
      : null;

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5" noValidate>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ShieldCheck aria-hidden className="size-6" />
          {t('sell.approval.title')}
        </DialogTitle>
        <DialogDescription>
          {needs.map((need) =>
            need.perm === 'pos.discount'
              ? need.limit !== null && need.requested !== null && need.limit > 0
                ? t('sell.approval.discount', { requested: percent(need.requested), limit: percent(need.limit) })
                : t('sell.approval.discountAny')
              : t('sell.approval.override'),
          ).join(' ')}{' '}
          {t('sell.approval.how')}
        </DialogDescription>
      </DialogHeader>

      {approvers.isPending ? (
        <div className="flex justify-center py-4">
          <Spinner size="md" />
        </div>
      ) : list.length === 0 ? (
        <div role="alert" className="rounded-12 bg-wait-tint p-4 text-15 text-ink">
          <p className="font-semibold">{t('sell.approval.none')}</p>
          <p className="text-ink-2">{t('sell.approval.noneFix')}</p>
        </div>
      ) : (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-13 font-medium text-ink-2">{t('sell.approval.approver')}</legend>
            {list.map((approver) => (
              <label key={approver.member_id} className="relative">
                <input
                  type="radio"
                  name="approver"
                  value={approver.member_id}
                  checked={selected?.member_id === approver.member_id}
                  disabled={approver.locked_until !== null}
                  onChange={() => {
                    setChosen(approver.member_id);
                    setFailure(null);
                  }}
                  className="peer sr-only"
                />
                <span
                  className={cn(
                    'flex min-h-13 cursor-pointer items-center justify-between gap-3 rounded-12 border border-line bg-panel px-4 py-2 text-15',
                    'peer-checked:border-transparent peer-checked:bg-ink peer-checked:text-panel',
                    'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                    'peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
                  )}
                >
                  <span className="font-semibold">{approver.name}</span>
                  <span className="text-13">
                    {approver.locked_until ? t('sell.approval.locked', { time: format.time(approver.locked_until) }) : approver.role_name}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <Field
            label={selected ? `${t('sell.approval.pin')} · ${selected.name}` : t('sell.approval.pin')}
            hint={t('sell.approval.pinHint')}
            error={
              failureText ? (
                <>
                  {failureText.message} {attemptsLeft !== null ? t('sell.approval.attemptsLeft', { count: attemptsLeft }) : failureText.hint}
                </>
              ) : undefined
            }
            announceError
          >
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={(event) => setPin(event.target.value)}
              autoFocus
              dir="ltr"
              className="text-center text-20 tracking-digits"
              data-slot="approval-pin"
            />
          </Field>
        </>
      )}

      <DialogFooter>
        <Button onClick={onCancel}>{t('design.goBack')}</Button>
        {list.length > 0 ? (
          <Button type="submit" variant="primary" loading={busy} aria-disabled={!selected || !/^\d{4,8}$/.test(toAsciiDigits(pin).trim()) ? true : undefined}>
            {t('sell.approval.confirm.label')}
          </Button>
        ) : null}
      </DialogFooter>
    </form>
  );
}
