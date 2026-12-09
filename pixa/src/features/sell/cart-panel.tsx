import { CirclePause, Minus, Percent, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Button,
  ChoiceChips,
  formatImei,
  IconButton,
  Money,
  MoneySurface,
  PermissionGate,
  Spinner,
  type HeldActionProps,
} from '@/design';
import { useFormat, useI18n, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { ApprovalNeed, PosContext } from './api';
import { pieceCount, type Cart, type CartLine } from './cart';
import type { PayMode } from './payments';
import { saleErrorText } from './sale-errors';
import type { PricedView } from './use-priced-cart';

export interface CartActions {
  onEditLine: (line: CartLine) => void;
  onQty: (line: CartLine, qty: number) => void;
  onRemove: (line: CartLine) => void;
  onDocDiscount: () => void;
  onPark: () => void;
  onClear: () => void;
  onPay: () => void;
  payMode: PayMode;
  onPayModeChange: (mode: PayMode) => void;
}

/** The line an add just made or counted again, and when (the same line touched twice is two touches). */
export interface TouchedLine {
  id: string;
  at: number;
}

interface CartPanelProps extends CartActions {
  cart: Cart;
  priced: PricedView;
  context: PosContext | undefined;
  /** Brought into sight in the list: a scan's line can be below the fold of a long cart. */
  touched?: TouchedLine | null;
  /** The phone's sheet: square corners (the sheet's are its own), and its ✕ at the end of the header. */
  inSheet?: boolean;
  closeButton?: ReactNode;
  className?: string;
}

/**
 * The sale's ticket (direction.md: navy is money): the lines as they are
 * added, each priced by the database; the totals, the largest number on the
 * screen; and the way to pay. Nothing here is worked out on the device.
 */
export function CartPanel({ cart, priced, context, inSheet = false, touched = null, closeButton, className, ...actions }: CartPanelProps) {
  const t = useT();
  const format = useFormat();
  const pieces = pieceCount(cart);
  const empty = cart.lines.length === 0;
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!touched) return;
    // Line ids are the cart's own UUIDs: nothing in them to escape.
    list.current?.querySelector(`[data-line="${touched.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [touched]);

  return (
    <MoneySurface
      as="aside"
      aria-labelledby="cart-title"
      data-slot="cart"
      className={cn('flex min-h-0 flex-col gap-4', inSheet && 'rounded-none', className)}
    >
      <header className="flex items-center gap-2">
        <h2 id="cart-title" className="min-w-0 flex-1 truncate text-17 font-semibold">
          {t('sell.cart.title')}
          {empty ? null : <span className="text-15 font-normal text-on-navy-2"> · {t('counts.items', { count: pieces })}</span>}
        </h2>
        {empty ? null : (
          <>
            <PermissionGate permission="pos.sell" command="park_cart" feature="pos">
              {(held) => (
                <Button variant="quiet" icon={<CirclePause className="size-5" aria-hidden />} onClick={actions.onPark} {...held}>
                  {t('sell.cart.park.label')}
                </Button>
              )}
            </PermissionGate>
            <IconButton label={t('sell.cart.clear.label')} icon={<Trash2 className="size-5" />} onClick={actions.onClear} />
          </>
        )}
        {closeButton}
      </header>

      {cart.parkedCartId ? (
        <p className="-mt-2 truncate text-13 text-on-navy-2">
          {cart.parkedLabel ? t('sell.cart.resumed', { label: cart.parkedLabel }) : t('sell.cart.resumedUnnamed')}
        </p>
      ) : null}

      {empty ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
          <ShoppingCart aria-hidden className="size-10 text-on-navy-2" />
          <p className="text-17 font-semibold">{t('sell.cart.empty')}</p>
          <p className="max-w-64 text-13 text-on-navy-2">{t('sell.cart.emptyHint')}</p>
        </div>
      ) : (
        <ol ref={list} className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2" data-slot="cart-lines">
          {cart.lines.map((line) => (
            <CartLineRow key={line.id} line={line} priced={priced} actions={actions} />
          ))}
        </ol>
      )}

      {empty ? null : <Totals priced={priced} context={context} onDocDiscount={actions.onDocDiscount} hasDocDiscount={cart.docDiscount !== null} />}

      {priced.current && priced.current.approvals_needed.length > 0 ? (
        <ApprovalNotes needs={priced.current.approvals_needed} percent={(bp) => format.percent(bp / 10_000)} />
      ) : null}

      <PayArea cart={cart} priced={priced} actions={actions} />
    </MoneySurface>
  );
}

function CartLineRow({ line, priced, actions }: { line: CartLine; priced: PricedView; actions: CartActions }) {
  const t = useT();
  const { language } = useI18n();
  const price = priced.line(line.id);
  const error = priced.lineError(line.id);
  const errorWords = error ? saleErrorText(error.key, error.details, t, language) : null;
  const label = line.label || price?.description || '';
  const sub: ReactNode[] = [];
  if (line.imei) sub.push(<span key="imei" dir="ltr">{formatImei(line.imei)}</span>);
  else if (line.serialNo) sub.push(<span key="serial" dir="ltr">{line.serialNo}</span>);
  if (line.grade) sub.push(<span key="grade">{t('sell.search.grade', { grade: line.grade })}</span>);
  if (price && price.qty > 1) {
    sub.push(
      <span key="each" className="inline-flex items-center gap-1">
        {t('sell.cart.times', { qty: price.qty })} <Money halalas={price.unit_price} />
      </span>,
    );
  }

  return (
    <li className="flex flex-col gap-2 border-b border-navy-3 py-3 last:border-b-0" data-line={line.id}>
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => actions.onEditLine(line)}
          aria-label={t('sell.cart.editLine', { label })}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col items-start gap-1 rounded-8 text-start"
        >
          <span className="line-clamp-2 text-15 font-semibold">{label}</span>
          {sub.length > 0 ? (
            <span className="flex flex-wrap items-center gap-x-2 text-13 text-on-navy-2">
              {sub.map((part, index) => (
                <span key={index} className="inline-flex items-center gap-2">
                  {index > 0 ? <span aria-hidden>·</span> : null}
                  {part}
                </span>
              ))}
            </span>
          ) : null}
        </button>
        <div className="flex shrink-0 flex-col items-end gap-1 pt-1 text-end">
          {price ? (
            <Money halalas={price.total} className="text-15 font-semibold" data-slot="line-total" />
          ) : (
            <span className="inline-flex items-center gap-1 text-13 text-on-navy-2" data-slot="line-pricing">
              <Spinner size="sm" decorative />
              {t('sell.cart.pricing')}
            </span>
          )}
          {price && price.discount > 0 ? (
            <span className="inline-flex items-center gap-1 text-12 text-on-navy-up">
              {t('sell.cart.lineDiscount')} <Money halalas={-price.discount} />
            </span>
          ) : null}
        </div>
      </div>
      {line.serialized ? null : (
        <div className="flex items-center gap-2" role="group" aria-label={t('sell.cart.quantityOf', { label })}>
          <IconButton
            variant="secondary"
            label={line.qty === 1 ? t('sell.line.remove.label') : t('sell.cart.decrease', { label })}
            icon={line.qty === 1 ? <Trash2 className="size-5" /> : <Minus className="size-5" />}
            onClick={() => (line.qty === 1 ? actions.onRemove(line) : actions.onQty(line, line.qty - 1))}
          />
          <output className="min-w-10 text-center text-17 font-semibold tabular-nums" aria-live="polite">
            {line.qty}
          </output>
          <IconButton
            variant="secondary"
            label={t('sell.cart.increase', { label })}
            icon={<Plus className="size-5" />}
            onClick={() => actions.onQty(line, line.qty + 1)}
          />
        </div>
      )}
      {errorWords ? (
        <p className="rounded-8 bg-bad-tint px-3 py-2 text-13 text-ink" data-slot="line-error">
          <span className="font-semibold">{errorWords.message}</span> {errorWords.hint}
        </p>
      ) : null}
    </li>
  );
}

function Totals({
  priced,
  context,
  onDocDiscount,
  hasDocDiscount,
}: {
  priced: PricedView;
  context: PosContext | undefined;
  onDocDiscount: () => void;
  hasDocDiscount: boolean;
}) {
  const t = useT();
  const totals = priced.shown?.totals;
  const vat = context?.vat_registered ?? false;
  const inclusive = context?.prices_include_vat ?? true;
  return (
    <div className={cn('flex flex-col gap-2 border-t border-navy-3 pt-3 transition-opacity', priced.pending && 'opacity-70')} aria-busy={priced.pending}>
      <dl className="flex flex-col gap-1 text-15">
        <Row label={t('sell.cart.subtotal')}>{totals ? <Money halalas={totals.gross} /> : null}</Row>
        {totals && totals.discount_total > 0 ? (
          <Row label={t('sell.cart.discount')}>
            <Money halalas={-totals.discount_total} />
          </Row>
        ) : null}
        {vat && !inclusive && totals ? (
          <Row label={t('sell.cart.vat')}>
            <Money halalas={totals.vat_total} />
          </Row>
        ) : null}
        <div className="flex items-end justify-between gap-3 pt-1">
          <dt className="pb-1 text-17 font-semibold">{t('sell.cart.total')}</dt>
          <dd className="min-w-0" data-slot="cart-total">
            {totals ? <Money halalas={totals.amount_due} className="text-40 font-semibold" /> : <Spinner size="md" decorative />}
          </dd>
        </div>
        {vat && inclusive && totals ? (
          <div className="flex items-center justify-between gap-3 text-13 text-on-navy-2">
            <dt>{t('sell.cart.vatIncluded')}</dt>
            <dd>
              <Money halalas={totals.vat_total} />
            </dd>
          </div>
        ) : null}
      </dl>
      <div>
        <Button variant="quiet" icon={<Percent className="size-5" aria-hidden />} onClick={onDocDiscount} aria-pressed={hasDocDiscount}>
          {t('sell.cart.docDiscount')}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-on-navy-2">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** What completing will ask a manager for (`approvals_needed`): said before «ادفع», not after. */
function ApprovalNotes({ needs, percent }: { needs: readonly ApprovalNeed[]; percent: (bp: number) => string }) {
  const t = useT();
  return (
    <ul className="flex flex-col gap-2" data-slot="approvals-needed">
      {needs.map((need) => (
        <li key={need.perm} className="rounded-12 bg-wait-tint px-3 py-2 text-13 text-ink">
          {need.perm === 'pos.discount'
            ? need.limit !== null && need.requested !== null && need.limit > 0
              ? t('sell.cart.approvalDiscount', { requested: percent(need.requested), limit: percent(need.limit) })
              : t('sell.cart.approvalDiscountAny')
            : t('sell.cart.approvalOverride')}
        </li>
      ))}
    </ul>
  );
}

function PayArea({ cart, priced, actions }: { cart: Cart; priced: PricedView; actions: CartActions }) {
  const t = useT();
  const totals = priced.current?.totals;
  const blockedByLines = (priced.current?.line_errors.length ?? 0) > 0 || priced.error != null;
  const ready = cart.lines.length > 0 && totals !== undefined && !blockedByLines;
  return (
    <div className="flex flex-col gap-3">
      <ChoiceChips
        label={t('sell.cart.payWith')}
        hideLabel
        fill
        value={actions.payMode}
        onValueChange={actions.onPayModeChange}
        options={(['cash', 'mada', 'split'] as const).map((mode) => ({ value: mode, label: t(`sell.cart.modes.${mode}`) }))}
      />
      <PermissionGate permission="pos.sell" command="complete_sale" feature="pos">
        {(held) => <PayButton held={held} ready={ready} amount={totals?.amount_due} onPay={actions.onPay} />}
      </PermissionGate>
      {blockedByLines && cart.lines.length > 0 ? <p className="text-13 text-on-navy-2">{t('sell.cart.fixLines')}</p> : null}
    </div>
  );
}

function PayButton({ held, ready, amount, onPay }: { held: HeldActionProps; ready: boolean; amount: number | undefined; onPay: () => void }) {
  const t = useT();
  return (
    <Button
      variant="primary"
      size="lg"
      block
      onClick={onPay}
      aria-disabled={held['aria-disabled'] ?? !ready}
      aria-describedby={held['aria-describedby']}
      aria-keyshortcuts="Enter"
      data-slot="pay"
    >
      {t('sell.cart.pay')}
      {amount !== undefined ? <Money halalas={amount} /> : null}
    </Button>
  );
}
