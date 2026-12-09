import { Minus, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  amountText,
  Button,
  ChoiceChips,
  Field,
  formatImei,
  IconButton,
  Input,
  Money,
  MoneyInput,
  parseAmount,
  readAmount,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  toAsciiDigits,
} from '@/design';
import { useFormat, useT } from '@/i18n';
import type { LineDiscount, PosContext } from './api';
import { MAX_QTY, type CartLine } from './cart';

/** A discount as typed: an amount in riyals (a <MoneyInput>'s text), or a percent. */
interface DiscountDraft {
  kind: LineDiscount['kind'];
  text: string;
  reason: string;
}

function draftOf(discount: LineDiscount | null): DiscountDraft {
  if (!discount) return { kind: 'percent', text: '', reason: '' };
  return {
    kind: discount.kind,
    text: discount.kind === 'percent' ? String(discount.value / 100) : amountText(discount.value),
    reason: discount.reason ?? '',
  };
}

/** A typed amount in halalas: null for none, undefined when it is no amount. */
function typedAmount(text: string): number | null | undefined {
  const reading = readAmount(text);
  if (reading.kind === 'empty') return null;
  return reading.kind === 'amount' ? reading.halalas : undefined;
}

/** The draft as `LineDiscount`: null for none, undefined when it cannot be read. */
function readDiscount(draft: DiscountDraft): LineDiscount | null | undefined {
  const text = toAsciiDigits(draft.text).trim();
  if (text === '') return null;
  let value: number | null | undefined;
  if (draft.kind === 'percent') {
    // A percent to two decimals reads as an amount does: its hundredths are basis points, the
    // contracts' unit for a percent (12.5 is 1250). The percent sign, Latin or Arabic (U+066A), may follow.
    const bp = parseAmount(text.replace(/[%٪]/g, '').trim(), 'halalas');
    value = bp !== null && bp <= 10_000 ? bp : null;
  } else {
    value = typedAmount(text);
  }
  if (value === null || value === undefined || value <= 0) return undefined;
  const reason = draft.reason.trim();
  return reason === '' ? { kind: draft.kind, value } : { kind: draft.kind, value, reason };
}

function DiscountFields({
  draft,
  onChange,
  limitBp,
  invalid,
}: {
  draft: DiscountDraft;
  onChange: (draft: DiscountDraft) => void;
  limitBp: number | null | undefined;
  invalid: boolean;
}) {
  const t = useT();
  const format = useFormat();
  const limit =
    limitBp === undefined || limitBp === null
      ? undefined
      : limitBp > 0
        ? t('sell.line.limit', { limit: format.percent(limitBp / 10_000) })
        : t('sell.line.limitNone');
  return (
    <div className="flex flex-col gap-4">
      <ChoiceChips
        label={t('sell.line.discount')}
        value={draft.kind}
        onValueChange={(kind) => onChange({ ...draft, kind, text: '' })}
        options={(['percent', 'amount'] as const).map((kind) => ({ value: kind, label: t(`sell.line.discountKind.${kind}`) }))}
      />
      <Field
        label={draft.kind === 'percent' ? t('sell.line.discountPercent') : t('sell.line.discountAmount')}
        hint={limit}
        error={invalid ? t('sell.line.discountInvalid') : undefined}
      >
        {draft.kind === 'amount' ? (
          <MoneyInput value={draft.text} onChange={(event) => onChange({ ...draft, text: event.target.value })} />
        ) : (
          <Input
            inputMode="decimal"
            autoComplete="off"
            value={draft.text}
            onChange={(event) => onChange({ ...draft, text: event.target.value })}
            dir="ltr"
            className="text-end tabular-nums"
          />
        )}
      </Field>
      <Field label={t('sell.line.reason')} hint={t('sell.line.reasonHint')}>
        <Input value={draft.reason} maxLength={500} onChange={(event) => onChange({ ...draft, reason: event.target.value })} />
      </Field>
    </div>
  );
}

interface LineSheetProps {
  line: CartLine | null;
  /** The price on the shelf, from what the till sells (list_sellables). */
  shelfPrice: number | undefined;
  context: PosContext | undefined;
  onClose: () => void;
  onApply: (line: CartLine, change: { qty: number; discount: LineDiscount | null; priceOverride: number | null }) => void;
  onRemove: (line: CartLine) => void;
}

/** A line's quantity, discount and price, and the way to remove it. */
export function LineSheet({ line, shelfPrice, context, onClose, onApply, onRemove }: LineSheetProps) {
  return (
    <Sheet open={line !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent>{line ? <LineForm key={line.id} line={line} shelfPrice={shelfPrice} context={context} onApply={onApply} onRemove={onRemove} /> : null}</SheetContent>
    </Sheet>
  );
}

function LineForm({ line, shelfPrice, context, onApply, onRemove }: Omit<LineSheetProps, 'line' | 'onClose'> & { line: CartLine }) {
  const t = useT();
  const [qty, setQty] = useState(String(line.qty));
  const [discount, setDiscount] = useState(() => draftOf(line.discount));
  const [price, setPrice] = useState(line.priceOverride === null ? '' : amountText(line.priceOverride));
  const [tried, setTried] = useState(false);
  const overrides = context?.my_limits.price_override ?? null;

  const qtyValue = Number(toAsciiDigits(qty).trim());
  const qtyValid = line.serialized || (Number.isInteger(qtyValue) && qtyValue >= 1 && qtyValue <= MAX_QTY);
  const discountValue = readDiscount(discount);
  const priceValue = typedAmount(price);
  const priceValid = priceValue !== undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (!qtyValid || discountValue === undefined || !priceValid) return;
    onApply(line, { qty: line.serialized ? 1 : qtyValue, discount: discountValue, priceOverride: priceValue ?? null });
  }

  const subtitle = line.imei ? formatImei(line.imei) : line.serialNo;
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <SheetHeader>
        <SheetTitle>{line.label}</SheetTitle>
        {subtitle ? (
          <SheetDescription>
            <span dir="ltr">{subtitle}</span>
          </SheetDescription>
        ) : null}
      </SheetHeader>
      <SheetBody className="flex flex-col gap-6">
        {line.serialized ? null : (
          <Field label={t('sell.line.qty')} error={tried && !qtyValid ? t('sell.line.qtyInvalid') : undefined}>
            <div className="flex items-center gap-2">
              <IconButton
                variant="secondary"
                label={t('sell.cart.decrease', { label: line.label })}
                icon={<Minus className="size-5" />}
                onClick={() => setQty(String(Math.max(1, (qtyValid ? qtyValue : line.qty) - 1)))}
              />
              <Input inputMode="numeric" value={qty} onChange={(event) => setQty(event.target.value)} className="w-24 text-center" dir="ltr" />
              <IconButton
                variant="secondary"
                label={t('sell.cart.increase', { label: line.label })}
                icon={<Plus className="size-5" />}
                onClick={() => setQty(String(Math.min(MAX_QTY, (qtyValid ? qtyValue : line.qty) + 1)))}
              />
            </div>
          </Field>
        )}
        <DiscountFields draft={discount} onChange={setDiscount} limitBp={context?.my_limits.discount_bp} invalid={tried && discountValue === undefined} />
        {overrides === null ? null : (
          <Field
            label={t('sell.line.price')}
            hint={
              <span className="flex flex-col gap-1">
                {shelfPrice === undefined ? null : (
                  <span className="inline-flex items-center gap-1">
                    {t('sell.line.priceHint')} <Money halalas={shelfPrice} />
                  </span>
                )}
                {overrides === 'approval' ? <span>{t('sell.line.priceApproval')}</span> : null}
              </span>
            }
            error={tried && !priceValid ? t('sell.line.priceInvalid') : undefined}
          >
            <MoneyInput value={price} onChange={(event) => setPrice(event.target.value)} />
          </Field>
        )}
      </SheetBody>
      <SheetFooter>
        <Button onClick={() => onRemove(line)}>{t('sell.line.remove.label')}</Button>
        <Button type="submit" variant="primary">
          {t('sell.line.apply.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}

interface DocDiscountSheetProps {
  open: boolean;
  discount: LineDiscount | null;
  context: PosContext | undefined;
  onClose: () => void;
  onApply: (discount: LineDiscount | null) => void;
}

/** «خصم على الفاتورة»: spread over the lines by the database (contracts M2). */
export function DocDiscountSheet({ open, discount, context, onClose, onApply }: DocDiscountSheetProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent>{open ? <DocDiscountForm discount={discount} context={context} onApply={onApply} /> : null}</SheetContent>
    </Sheet>
  );
}

function DocDiscountForm({ discount, context, onApply }: Omit<DocDiscountSheetProps, 'open' | 'onClose'>) {
  const t = useT();
  const [draft, setDraft] = useState(() => draftOf(discount));
  const [tried, setTried] = useState(false);
  const value = readDiscount(draft);
  function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (value !== undefined) onApply(value);
  }
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <SheetHeader>
        <SheetTitle>{t('sell.docDiscount.title')}</SheetTitle>
        <SheetDescription>{t('sell.docDiscount.description')}</SheetDescription>
      </SheetHeader>
      <SheetBody>
        <DiscountFields draft={draft} onChange={setDraft} limitBp={context?.my_limits.discount_bp} invalid={tried && value === undefined} />
      </SheetBody>
      <SheetFooter>
        {discount ? <Button onClick={() => onApply(null)}>{t('sell.docDiscount.remove.label')}</Button> : null}
        <Button type="submit" variant="primary">
          {t('sell.docDiscount.apply.label')}
        </Button>
      </SheetFooter>
    </form>
  );
}
