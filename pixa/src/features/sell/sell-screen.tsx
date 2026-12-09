import { Clock, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import { useClaimScans } from '@/app/frame/frame-controls';
import { PixaError, useRpcMutation } from '@/backend';
import {
  Button,
  buttonClasses,
  ChoiceChips,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  Field,
  Input,
  Money,
  MoneySurface,
  Notice,
  PermissionGate,
  preloadQrCode,
  Sheet,
  SheetClose,
  SheetContent,
  Spinner,
  useAccess,
  useBreakpoint,
  useToast,
  type ScanEvent,
} from '@/design';
import { decideCommand } from '@/domain/access';
import { isolateLtr, useI18n, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { CompletedSale, PricedCart, Sellable } from './api';
import { CartPanel, type TouchedLine } from './cart-panel';
import {
  addSellable,
  cartLineInputs,
  EMPTY_CART,
  pieceCount,
  removeLine,
  setDocDiscount,
  setLineDiscount,
  setPriceOverride,
  setQty,
  type AddOutcome,
  type Cart,
  type CartLine,
} from './cart';
import { useCart } from './cart-store';
import { DocDiscountSheet, LineSheet } from './line-sheet';
import { PaySheet } from './pay-sheet';
import type { PayMode } from './payments';
import { asParams, useRpcCall } from './rpc';
import { SaleDone } from './sale-done';
import { saleErrorText, useSaleErrorText } from './sale-errors';
import { SearchPanel } from './search-panel';
import { findByCode, lookupLine, searchIndex, type SellableGroup, type SellableIndex } from './sellables';
import { ShiftGate } from './shift-gate';
import { useFillViewport } from './use-fill-viewport';
import { usePricedCart } from './use-priced-cart';
import { useSellables } from './use-sellables';
import { useTill, type Till } from './use-till';

/**
 * «البيع» (M2): the drawer and its shift, the search a scanner types into,
 * the cart priced by the database, «الدفع», and the receipt. A sale needs an
 * open shift on the drawer, whatever the tender (contracts 1.12): without
 * one, the screen says so and opens one a step away.
 */
export function SellScreen() {
  const t = useT();
  const till = useTill();

  if (till.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Spinner size="md" />
      </div>
    );
  }
  if (till.error) {
    return (
      <ErrorState
        title={t('sell.till.loadFailed')}
        fix={t('sell.till.loadFailedFix')}
        action={<Button onClick={till.refetch}>{t('actions.retry.label')}</Button>}
      />
    );
  }

  const shift = till.shift?.status === 'open' ? till.shift : null;
  return (
    <div className="flex flex-col gap-4">
      <TillBar till={till} />
      {shift && till.registerId ? (
        <TillView key={`${till.registerId}:${shift.id}`} till={till} registerId={till.registerId} shiftId={shift.id} />
      ) : (
        <ShiftGate till={till} />
      )}
    </div>
  );
}

/** Which drawer this device sells from, and its shift. */
function TillBar({ till }: { till: Till }) {
  const { t, format } = useI18n();
  const shift = till.shift;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-slot="till-bar">
      {till.registers.length > 1 && till.registerId ? (
        <ChoiceChips
          label={t('sell.till.chooseRegister')}
          hideLabel
          scroll
          value={till.registerId}
          onValueChange={till.choose}
          options={till.registers.map((register) => ({ value: register.id, label: register.name }))}
          className="min-w-0"
        />
      ) : till.registerName ? (
        <p className="text-15 font-semibold text-ink">{till.registerName}</p>
      ) : null}
      {shift ? (
        <p className="inline-flex items-center gap-2 rounded-12 bg-panel px-3 py-2 text-13 text-ink-2" data-slot="shift-chip">
          <Clock aria-hidden className="size-4 shrink-0" />
          <span>
            <span className="font-semibold text-ink">{t('sell.till.shift', { no: isolateLtr(shift.shift_no) })}</span>
            {shift.opened_by ? ` · ${t('sell.till.openedBy', { name: shift.opened_by, time: format.time(shift.opened_at) })}` : null}
          </span>
        </p>
      ) : null}
    </div>
  );
}

/** A device the shop has, as `search_sellables` found it: named as the till's list names it. */
function fromServer(found: Sellable, index: SellableIndex, scannedImei: string | null): Sellable {
  const known = index.byId.get(found.unit_id === null ? `variant:${found.variant_id}` : `unit:${found.unit_id}`);
  if (known) return known;
  if (found.unit_id === null) {
    // search_sellables says a serialized variant's condition ('new'), a quantity item's none.
    return { ...found, tracking: found.condition === 'new' ? 'serialized' : 'quantity' };
  }
  // A device's label ends with its IMEI or serial number: the cart shows those on their own line.
  const cut = found.label.lastIndexOf(' · ');
  return {
    ...found,
    tracking: 'serialized',
    label: cut > 0 ? found.label.slice(0, cut) : found.label,
    imei1: scannedImei,
  };
}

interface TillViewProps {
  till: Till;
  registerId: string;
  shiftId: string;
}

function TillView({ till, registerId, shiftId }: TillViewProps) {
  const t = useT();
  const { language } = useI18n();
  const toast = useToast();
  const access = useAccess();
  const call = useRpcCall();
  const wide = useBreakpoint('md');
  const fill = useFillViewport<HTMLDivElement>(wide);
  const resultsRef = useRef<HTMLDivElement>(null);

  const [cart, setCart] = useCart();
  const sellables = useSellables();
  const priced = usePricedCart(cart);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<SellableGroup>('all');
  const [payMode, setPayMode] = useState<PayMode>('cash');
  const [payOpen, setPayOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [docOpen, setDocOpen] = useState(false);
  const [parkOpen, setParkOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [done, setDone] = useState<CompletedSale | null>(null);
  /** The line an add just made or counted again, for the cart to show; and the words a screen reader hears. */
  const [touched, setTouched] = useState<TouchedLine | null>(null);
  const [said, setSaid] = useState('');

  const context = till.context;
  const editingLine = cart.lines.find((line) => line.id === editing) ?? null;
  const canSell = decideCommand(access, { permission: 'pos.sell', command: 'complete_sale', feature: 'pos' }).kind === 'allowed';
  const readyToPay =
    canSell &&
    cart.lines.length > 0 &&
    priced.current !== undefined &&
    priced.current.line_errors.length === 0 &&
    priced.error == null;

  function add(item: Sellable) {
    setDone(null);
    let outcome = undefined as AddOutcome | undefined;
    setCart((current) => {
      const result = addSellable(current, item);
      outcome = result.outcome;
      return result.cart;
    });
    if (!outcome) return;
    const label = isolateLtr(outcome.line.label);
    const message = outcome.kind === 'already' ? t('sell.search.already', { label }) : t('sell.search.added', { label });
    setTouched({ id: outcome.line.id, at: Date.now() });
    // Beside the search the cart shows the line, and a toast there would sit on «ادفع»: it is said
    // aloud only (the same words twice still heard). A phone's cart is a sheet away: a toast says so.
    if (wide) setSaid((previous) => (previous === message ? `${message}\u00A0` : message));
    else toast.success(message);
  }

  /** A device scanned that is not for sale here: where it is, in the database's words. */
  async function sayWhere(item: Sellable & { unit_id: string }): Promise<boolean> {
    const preflight = await call<PricedCart>('price_cart', { lines: [{ unit_id: item.unit_id, qty: 1 }] });
    const problem = preflight.line_errors[0];
    if (!problem) return false;
    const words = saleErrorText(problem.key, problem.details, t, language);
    toast.error(t('sell.search.notHere', { label: isolateLtr(item.label) }), [words.message, words.hint].filter(Boolean).join(' '));
    return true;
  }

  async function onScan(scan: ScanEvent) {
    // «الدفع» is open: the cart waits until it closes.
    if (payOpen) return;
    const { result } = scan;
    if (result.kind === 'imei_invalid') {
      toast.error(t('design.scan.imeiInvalid'), t('design.scan.imeiInvalidFix'));
      return;
    }
    const code = result.value;
    const here = findByCode(sellables.index, code);
    if (here) {
      setQuery('');
      add(here);
      return;
    }
    if (result.kind === 'text' && scan.source === 'keyboard') {
      // A name typed and Enter: the one item it finds goes in; more stay listed.
      const found = searchIndex(sellables.index, code, { group, limit: 2 });
      const only = found.total === 1 ? found.items[0] : undefined;
      if (only) {
        setQuery('');
        add(only);
      } else {
        setQuery(code);
      }
      return;
    }
    try {
      // Not in this branch's list: the shop's, a device by its IMEI wherever it is.
      const { items } = await call<{ items: Sellable[] }>('search_sellables', { q: code, limit: 5 });
      const first = items[0];
      const exact = first && (first.unit_id !== null || result.kind !== 'text' || items.length === 1) ? first : undefined;
      if (!exact) {
        if (result.kind === 'text') setQuery(code);
        toast.error(t('sell.search.notFound', { code: isolateLtr(code) }), t('sell.search.notFoundFix'));
        return;
      }
      const item = fromServer(exact, sellables.index, result.kind === 'imei' ? code : null);
      if (item.unit_id !== null && item.available_here === 0 && (await sayWhere({ ...item, unit_id: item.unit_id }))) return;
      // Something the till's list does not have yet: added since it loaded.
      if (!sellables.index.byId.has(item.unit_id === null ? `variant:${item.variant_id}` : `unit:${item.unit_id}`)) sellables.refetch();
      setQuery('');
      add(item);
    } catch (error) {
      const pixa = PixaError.from(error);
      const words = saleErrorText(pixa.key, pixa.details, t, language);
      toast.error(words.message, words.hint ?? '');
    }
  }

  useClaimScans((scan) => void onScan(scan));

  /** On a phone a toast sits on a sheet's footer, its main button: a sheet opening sends it away. */
  function quiet() {
    if (!wide) toast.dismiss();
  }

  function openPay() {
    if (!readyToPay) return;
    quiet();
    setCartOpen(false);
    setPayOpen(true);
  }

  // On a keyboard, Enter pays from anywhere that is not a field or a button.
  const onWindowKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || done) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    if (payOpen || cartOpen || editing !== null || docOpen || parkOpen || clearOpen) return;
    event.preventDefault();
    openPay();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onWindowKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  function completed(sale: CompletedSale) {
    setPayOpen(false);
    setCart(EMPTY_CART);
    setPayMode('cash');
    setQuery('');
    setDone(sale);
    void preloadQrCode();
  }

  function newSale() {
    setDone(null);
  }

  const actions = {
    onEditLine: (line: CartLine) => {
      quiet();
      setEditing(line.id);
    },
    onQty: (line: CartLine, qty: number) => setCart((current) => setQty(current, line.id, qty)),
    onRemove: (line: CartLine) => setCart((current) => removeLine(current, line.id)),
    onDocDiscount: () => {
      quiet();
      setDocOpen(true);
    },
    onPark: () => {
      quiet();
      setParkOpen(true);
    },
    onClear: () => {
      quiet();
      setClearOpen(true);
    },
    onPay: openPay,
    payMode,
    onPayModeChange: setPayMode,
  };

  const sheets = (
    <>
      <LineSheet
        line={editingLine}
        shelfPrice={editingLine ? lookupLine(sellables.index, { variant_id: editingLine.variantId, unit_id: editingLine.unitId ?? undefined })?.price : undefined}
        context={context}
        onClose={() => setEditing(null)}
        onApply={(line, change) => {
          setCart((current) =>
            setPriceOverride(setLineDiscount(setQty(current, line.id, change.qty), line.id, change.discount), line.id, change.priceOverride),
          );
          setEditing(null);
        }}
        onRemove={(line) => {
          setCart((current) => removeLine(current, line.id));
          setEditing(null);
          toast.success(t('sell.line.remove.done'));
        }}
      />
      <DocDiscountSheet
        open={docOpen}
        discount={cart.docDiscount}
        context={context}
        onClose={() => setDocOpen(false)}
        onApply={(discount) => {
          setCart((current) => setDocDiscount(current, discount));
          setDocOpen(false);
        }}
      />
      <ParkDialog
        open={parkOpen}
        onOpenChange={setParkOpen}
        cart={cart}
        onParked={() => {
          setParkOpen(false);
          setCartOpen(false);
          setCart(EMPTY_CART);
          toast.success(t('sell.cart.park.done'));
        }}
      />
      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title={t('sell.cart.clearConfirm.title')}
        description={t('sell.cart.clearConfirm.description')}
        confirmLabel={t('sell.cart.clear.label')}
        destructive
        onConfirm={() => {
          setCart(EMPTY_CART);
          setCartOpen(false);
          toast.success(t('sell.cart.clear.done'));
        }}
      />
      <PaySheet open={payOpen} onOpenChange={setPayOpen} mode={payMode} cart={cart} registerId={registerId} shiftId={shiftId} onCompleted={completed} />
    </>
  );

  if (done) {
    return (
      <>
        <SaleDone sale={done} context={context} onNewSale={newSale} />
        {sheets}
      </>
    );
  }

  const search = (
    <SearchPanel
      index={sellables.index}
      loading={sellables.isPending}
      failed={sellables.error != null}
      onRetry={sellables.refetch}
      query={query}
      onQueryChange={setQuery}
      group={group}
      onGroupChange={setGroup}
      onScan={(scan) => void onScan(scan)}
      onPick={add}
      onSubmitEmpty={openPay}
      resultsRef={resultsRef}
      className="min-w-0 flex-1"
    />
  );

  if (wide) {
    return (
      <>
        {/* Down to 16px over the window's edge: the page's own padding below is pulled back. */}
        <div ref={fill} className="-mb-8 flex h-fill-viewport min-h-96 gap-4 lg:gap-6" data-slot="till">
          {search}
          <CartPanel cart={cart} priced={priced} context={context} touched={touched} className="w-80 shrink-0 lg:w-96 xl:w-104" {...actions} />
        </div>
        <p role="status" className="sr-only" data-slot="cart-said">
          {said}
        </p>
        {sheets}
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-4 pb-12" data-slot="till">
        {search}
      </div>
      <PhoneBar
        cart={cart}
        total={priced.shown?.totals.amount_due}
        pending={priced.pending}
        ready={readyToPay}
        onOpenCart={() => {
          quiet();
          setCartOpen(true);
        }}
        onPay={openPay}
      />
      <Sheet open={cartOpen} onOpenChange={setCartOpen} side="bottom">
        <SheetContent aria-labelledby="cart-title" className="bg-navy">
          <CartPanel
            cart={cart}
            priced={priced}
            context={context}
            inSheet
            touched={touched}
            closeButton={
              <SheetClose aria-label={t('actions.close.label')} className={buttonClasses({ variant: 'quiet', iconOnly: true })}>
                <X />
              </SheetClose>
            }
            className="min-h-0 flex-1"
            {...actions}
          />
        </SheetContent>
      </Sheet>
      {sheets}
    </>
  );
}

/** A phone's till: the cart in a sheet, its total and «ادفع» always in sight at the bottom. */
function PhoneBar({
  cart,
  total,
  pending,
  ready,
  onOpenCart,
  onPay,
}: {
  cart: Cart;
  total: number | undefined;
  pending: boolean;
  ready: boolean;
  onOpenCart: () => void;
  onPay: () => void;
}) {
  const t = useT();
  const pieces = pieceCount(cart);
  return (
    <MoneySurface
      as="div"
      data-slot="phone-bar"
      className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 rounded-none rounded-t-22 px-4 py-2 safe-area-bottom"
    >
      <button
        type="button"
        onClick={onOpenCart}
        className="flex min-h-13 min-w-0 flex-1 cursor-pointer flex-col items-start justify-center rounded-12 text-start"
        data-slot="open-cart"
      >
        <span className="text-13 text-on-navy-2">{t('sell.cart.open', { count: t('counts.items', { count: pieces }) })}</span>
        {cart.lines.length > 0 && total !== undefined ? (
          <Money halalas={total} className={cn('text-20 font-semibold', pending && 'opacity-70')} />
        ) : (
          <span className="text-15 font-semibold">{t('sell.cart.title')}</span>
        )}
      </button>
      <PermissionGate permission="pos.sell" command="complete_sale" feature="pos">
        {(held) => (
          <Button
            variant="primary"
            size="lg"
            onClick={onPay}
            aria-disabled={held['aria-disabled'] ?? !ready}
            aria-describedby={held['aria-describedby']}
            data-slot="pay"
          >
            {t('sell.cart.pay')}
          </Button>
        )}
      </PermissionGate>
    </MoneySurface>
  );
}

/** «علّق»: the cart kept for later, by name, for any device in the branch («المعلّقة»). */
function ParkDialog({ open, onOpenChange, cart, onParked }: { open: boolean; onOpenChange: (open: boolean) => void; cart: Cart; onParked: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open ? <ParkForm cart={cart} onParked={onParked} onCancel={() => onOpenChange(false)} /> : null}</DialogContent>
    </Dialog>
  );
}

function ParkForm({ cart, onParked, onCancel }: { cart: Cart; onParked: () => void; onCancel: () => void }) {
  const t = useT();
  const park = useRpcMutation<{ parked_cart_id: string }>('park_cart');
  const discard = useRpcMutation('discard_parked_cart');
  const [label, setLabel] = useState(cart.parkedLabel ?? '');
  const error = useSaleErrorText(park.error);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (park.isPending) return;
    const name = label.trim();
    try {
      await park.mutateAsync(asParams(name === '' ? { lines: cartLineInputs(cart) } : { lines: cartLineInputs(cart), label: name }));
    } catch {
      return;
    }
    // Parked again after it came back: the new one replaces it.
    if (cart.parkedCartId) await discard.mutateAsync(asParams({ parked_cart_id: cart.parkedCartId })).catch(() => undefined);
    onParked();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5" noValidate>
      <DialogHeader>
        <DialogTitle>{t('sell.cart.parkTitle')}</DialogTitle>
        <DialogDescription>{t('sell.cart.parkDescription', { screen: t('screens.sell.parked') })}</DialogDescription>
      </DialogHeader>
      {/* park_cart keeps the lines, their discounts and prices, not the document's discount (contracts M2). */}
      {cart.docDiscount ? (
        <Notice title={t('sell.cart.parkDropsDocDiscount.title')} description={t('sell.cart.parkDropsDocDiscount.description')} />
      ) : null}
      <Field label={t('sell.cart.parkName')} hint={t('sell.cart.parkNameHint')} error={error ? [error.message, error.hint].filter(Boolean).join(' ') : undefined}>
        <Input value={label} maxLength={120} onChange={(event) => setLabel(event.target.value)} autoFocus autoComplete="off" />
      </Field>
      <DialogFooter>
        <Button onClick={onCancel}>{t('design.goBack')}</Button>
        <Button type="submit" variant="primary" loading={park.isPending || discard.isPending}>
          {t('sell.cart.park.label')}
        </Button>
      </DialogFooter>
    </form>
  );
}
