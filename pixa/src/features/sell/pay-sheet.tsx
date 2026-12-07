import { useQueryClient } from '@tanstack/react-query';
import { Banknote, CreditCard, Landmark, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { isPixaError, useRpcMutation } from '@/backend';
import {
  Button,
  ChoiceChips,
  Field,
  IconButton,
  Input,
  Money,
  MoneySurface,
  NumPad,
  PermissionGate,
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Spinner,
} from '@/design';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { CARD_NETWORKS, type Approval, type CompletedSale, type PlannedPayment, type Tender } from './api';
import { ApprovalDialog } from './approval-dialog';
import { cartLineInputs, type Cart } from './cart';
import { entriesFor, missingReference, newEntry, planInput, planOrder, salePayments, type PayMode, type TenderEntry } from './payments';
import { asParams } from './rpc';
import { useSaleErrorText } from './sale-errors';
import { usePricedCart } from './use-priced-cart';

/** Typing on the NumPad asks the database again after this pause, not on every key. */
const PLAN_DEBOUNCE_MS = 150;

const TENDER_ICONS: Record<Tender, typeof Banknote> = { cash: Banknote, card: CreditCard, bank_transfer: Landmark };

interface PaySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: PayMode;
  cart: Cart;
  registerId: string;
  shiftId: string;
  onCompleted: (sale: CompletedSale) => void;
}

/**
 * «الدفع»: the tenders as the customer pays, split if need be; what remains
 * and the change, always in sight, from the database (price_cart's
 * `payment`); then «أكمل البيع», one sale per press (an idempotency key per
 * request, and a press while one is on its way does nothing).
 */
export function PaySheet({ open, onOpenChange, ...props }: PaySheetProps) {
  // While a sale is on its way the sheet stays: its outcome shows here, or as the sale done.
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onOpenChange={(next) => (next || !busy ? onOpenChange(next) : undefined)}>
      <SheetContent data-slot="pay-sheet">{open ? <PayForm {...props} onBusyChange={setBusy} /> : null}</SheetContent>
    </Sheet>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

function PayForm({
  mode,
  cart,
  registerId,
  shiftId,
  onCompleted,
  onBusyChange,
}: Omit<PaySheetProps, 'open' | 'onOpenChange'> & { onBusyChange: (busy: boolean) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [entries, setEntries] = useState<TenderEntry[]>(() => entriesFor(mode));
  const [activeId, setActiveId] = useState(() => entries[0]?.id ?? '');
  const asked = useDebounced(entries, PLAN_DEBOUNCE_MS);
  // As the database plans them: amounts first, then cash, then the rest (payments.ts).
  const order = useMemo(() => planOrder(asked), [asked]);
  const priced = usePricedCart(cart, planInput(order));
  const settled = asked === entries && priced.current !== undefined && !priced.pending;
  const plan = priced.current?.payment;
  const totals = priced.shown?.totals;
  const shownPlan = priced.shown?.payment;
  /** What the plan gave an entry, by its place in the plan's order. */
  const plannedOf = (id: string): PlannedPayment | undefined => {
    const index = order.findIndex((entry) => entry.id === id);
    return index < 0 ? undefined : shownPlan?.payments[index];
  };

  const complete = useRpcMutation<CompletedSale>('complete_sale');
  const inFlight = useRef(false);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useSaleErrorText(failure);

  const payments = settled ? salePayments(order, plan) : undefined;
  const missing = missingReference(order, plan);
  const balanced = plan !== undefined && plan.remaining === 0 && plan.over === 0;
  const ready = settled && balanced && payments !== undefined && missing === undefined;
  const needs = priced.current?.approvals_needed ?? [];

  function update(id: string, change: Partial<TenderEntry>) {
    setFailure(null);
    setEntries((current) => current.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));
  }

  function add(tender: Tender) {
    setFailure(null);
    const entry = newEntry(tender);
    setEntries((current) => [...current, entry]);
    setActiveId(entry.id);
  }

  function remove(id: string) {
    setFailure(null);
    const next = entries.filter((entry) => entry.id !== id);
    setEntries(next);
    if (activeId === id) setActiveId(next.at(-1)?.id ?? '');
  }

  async function run(approval?: Approval): Promise<void> {
    if (inFlight.current || !ready || !payments || !priced.current) return;
    inFlight.current = true;
    onBusyChange(true);
    setFailure(null);
    const params: Record<string, unknown> = {
      register_id: registerId,
      shift_id: shiftId,
      lines: cartLineInputs(cart),
      payments,
      invoice: { subtype: 'simplified' },
      expected_amount_due: priced.current.totals.amount_due,
    };
    if (cart.docDiscount) params.doc_discount = cart.docDiscount;
    if (cart.parkedCartId) params.parked_cart_id = cart.parkedCartId;
    if (approval) params.approval = approval;
    try {
      const sale = await complete.mutateAsync(asParams(params));
      setApprovalOpen(false);
      onCompleted(sale);
    } catch (error) {
      const key = isPixaError(error) ? error.key : '';
      if (approval && (key === 'approval_invalid' || key === 'approval_locked' || key === 'approver_not_permitted')) {
        // Said in the dialog, which stays open for another PIN or another manager.
        throw error;
      }
      setApprovalOpen(false);
      setFailure(error);
      if (key === 'price_changed' || key === 'insufficient_stock' || key === 'unit_not_available') {
        void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[1] === 'price_cart' });
      }
    } finally {
      inFlight.current = false;
      onBusyChange(false);
    }
  }

  function press() {
    if (inFlight.current || !ready) return;
    if (needs.length > 0) {
      setApprovalOpen(true);
      return;
    }
    void run();
  }

  /** Enter completes the sale from the sheet's own fields: not from its buttons, nor from the approval dialog over it. */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || approvalOpen) return;
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLTextAreaElement) return;
    event.preventDefault();
    press();
  }

  const active = entries.find((entry) => entry.id === activeId);
  const activePlan = active ? plannedOf(active.id) : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <SheetHeader>
        <SheetTitle>{t('sell.pay.title')}</SheetTitle>
      </SheetHeader>
      <SheetBody className="flex flex-col gap-5">
        <MoneySurface as="div" className="flex flex-col gap-3 p-4" aria-live="polite" aria-busy={!settled}>
          <div className="flex items-end justify-between gap-3">
            <span className="pb-1 text-15 text-on-navy-2">{t('sell.pay.due')}</span>
            {totals ? <Money halalas={totals.amount_due} className="text-28 font-semibold" data-slot="pay-due" /> : <Spinner size="md" decorative />}
          </div>
          {shownPlan ? (
            <dl className="grid grid-cols-2 gap-3 border-t border-navy-3 pt-3">
              <div className="flex flex-col gap-1">
                <dt className="text-13 text-on-navy-2">{t('sell.pay.paid')}</dt>
                <dd>
                  <Money halalas={shownPlan.paid} className="text-17 font-semibold" />
                </dd>
              </div>
              {shownPlan.change > 0 ? (
                <div className="flex flex-col gap-1">
                  <dt className="text-13 text-on-navy-2">{t('sell.pay.change')}</dt>
                  <dd>
                    <Money halalas={shownPlan.change} className="text-17 font-semibold text-on-navy-up" data-slot="pay-change" />
                  </dd>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <dt className="text-13 text-on-navy-2">{t('sell.pay.remaining')}</dt>
                  <dd>
                    <Money halalas={shownPlan.remaining} className="text-17 font-semibold" data-slot="pay-remaining" />
                  </dd>
                </div>
              )}
            </dl>
          ) : null}
        </MoneySurface>

        <ul className="flex flex-col gap-2" data-slot="tenders">
          {entries.map((entry) => {
            const Icon = TENDER_ICONS[entry.tender];
            const planned = plannedOf(entry.id);
            const name = t(`sell.pay.tender.${entry.tender}`);
            const current = entry.id === activeId;
            return (
              <li key={entry.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveId(entry.id)}
                  aria-pressed={current}
                  aria-label={t('sell.pay.edit', { tender: name })}
                  className={cn(
                    'flex min-h-13 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-12 border px-4 text-start transition-colors',
                    current ? 'border-ink bg-panel' : 'border-line bg-panel hover:bg-surface',
                  )}
                >
                  <Icon aria-hidden className="size-5 shrink-0 text-ink-2" />
                  <span className="min-w-0 flex-1 truncate text-15 font-semibold text-ink">
                    {name}
                    {entry.tender === 'card' ? <span className="font-normal text-ink-2"> · {t(`sell.pay.networks.${entry.cardNetwork}`)}</span> : null}
                  </span>
                  {planned ? <Money halalas={planned.amount} className="text-15 font-semibold text-ink" /> : null}
                </button>
                {entries.length > 1 ? (
                  <IconButton label={t('sell.pay.remove', { tender: name })} icon={<X className="size-5" />} onClick={() => remove(entry.id)} />
                ) : null}
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-2">
          <span className="text-13 font-medium text-ink-2" id="add-tender">
            {t('sell.pay.add')}
          </span>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="add-tender">
            {(['cash', 'card', 'bank_transfer'] as const).map((tender) => (
              <Button key={tender} icon={<Plus className="size-5" aria-hidden />} onClick={() => add(tender)} disabled={entries.length >= 10}>
                {t(`sell.pay.tender.${tender}`)}
              </Button>
            ))}
          </div>
        </div>

        {active ? <EntryEditor key={active.id} entry={active} planned={activePlan} onChange={(change) => update(active.id, change)} missing={missing?.id === active.id} /> : null}

        <p className="text-13 text-ink-2">{t('sell.pay.b2b')}</p>
      </SheetBody>
      <SheetFooter className="flex-col sm:flex-col sm:justify-start">
        {failureText ? (
          <p role="alert" className="rounded-12 bg-bad-tint p-3 text-15 text-ink" data-slot="pay-error">
            <span className="font-semibold">{failureText.message}</span> {failureText.hint}
          </p>
        ) : null}
        {plan && plan.over > 0 ? (
          <p className="text-15 text-bad" role="status">
            {t('sell.pay.over')}
          </p>
        ) : shownPlan && shownPlan.remaining > 0 ? (
          <p className="flex items-center justify-between gap-3 text-15 text-ink" role="status">
            <span>{t('sell.pay.remaining')}</span>
            <Money halalas={shownPlan.remaining} className="text-17 font-semibold" />
          </p>
        ) : null}
        <PermissionGate permission="pos.sell" command="complete_sale" feature="pos">
          {(held) => (
            <Button
              variant="primary"
              size="lg"
              block
              loading={complete.isPending}
              onClick={press}
              aria-disabled={held['aria-disabled'] ?? (!ready || undefined)}
              aria-describedby={held['aria-describedby']}
              aria-keyshortcuts="Enter"
              data-slot="complete-sale"
            >
              {!settled && !complete.isPending ? <Spinner size="sm" decorative /> : null}
              {t('sell.pay.complete.label')}
            </Button>
          )}
        </PermissionGate>
      </SheetFooter>
      <ApprovalDialog
        open={approvalOpen}
        needs={needs}
        busy={complete.isPending}
        onApprove={(approval) => run(approval)}
        onCancel={() => setApprovalOpen(false)}
      />
    </div>
  );
}

function EntryEditor({
  entry,
  planned,
  onChange,
  missing,
}: {
  entry: TenderEntry;
  planned: PlannedPayment | undefined;
  onChange: (change: Partial<TenderEntry>) => void;
  missing: boolean;
}) {
  const t = useT();
  const name = t(`sell.pay.tender.${entry.tender}`);
  const value = entry.entered ?? 0;
  const setValue = (next: number) => onChange({ entered: next > 0 ? next : null });

  if (entry.tender === 'cash') {
    return (
      <NumPad
        label={t('sell.pay.handed')}
        value={value}
        onValueChange={setValue}
        due={planned && planned.due > 0 ? planned.due : undefined}
        autoFocus
        id="pay-cash"
      />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {entry.tender === 'card' ? (
        <ChoiceChips
          label={t('sell.pay.network')}
          value={entry.cardNetwork}
          onValueChange={(cardNetwork) => onChange({ cardNetwork })}
          options={CARD_NETWORKS.map((network) => ({ value: network, label: t(`sell.pay.networks.${network}`) }))}
        />
      ) : (
        <Field label={t('sell.pay.reference')} hint={t('sell.pay.referenceHint')} error={missing ? t('sell.pay.referenceRequired') : undefined}>
          <Input value={entry.reference} maxLength={100} onChange={(event) => onChange({ reference: event.target.value })} dir="ltr" autoComplete="off" />
        </Field>
      )}
      <NumPad
        label={t('sell.pay.amount', { tender: name })}
        hint={entry.entered === null ? t('sell.pay.theRestHint') : undefined}
        value={value}
        onValueChange={setValue}
        quickAmounts={planned && planned.due > 0 ? [planned.due] : []}
      />
    </div>
  );
}
