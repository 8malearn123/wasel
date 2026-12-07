import { CirclePause, ShoppingCart, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useFrameNow } from '@/app/session';
import { PixaError, useRpcMutation, useRpcQuery } from '@/backend';
import { Button, ConfirmDialog, EmptyState, ErrorState, Spinner, useToast } from '@/design';
import { isolateText, useI18n } from '@/i18n';
import type { ParkedCart } from './api';
import { cartFromParked, pieceCount } from './cart';
import { useCart } from './cart-store';
import { asParams } from './rpc';
import { saleErrorText } from './sale-errors';
import { lookupLine } from './sellables';
import { useSellables } from './use-sellables';

/** Where the till is (the registry's `sell`). */
const SELL_PATH = '/sell';

/** A parked cart's pieces: a device is one, a line by quantity its quantity. */
function piecesOf(parked: ParkedCart): number {
  return parked.items.reduce((count, item) => count + (item.unit_id ? 1 : item.qty), 0);
}

/**
 * «المعلّقة»: the carts parked in this branch, from any device, newest first
 * (`api.list_parked_carts`). One goes back to the till, in place of the
 * cart there; or is removed for every device.
 */
export function ParkedScreen() {
  const { t, format, language, direction } = useI18n();
  const now = useFrameNow();
  const navigate = useNavigate();
  const toast = useToast();
  const [cart, setCart] = useCart();
  const sellables = useSellables();
  const list = useRpcQuery<{ carts: ParkedCart[] }>('list_parked_carts');
  const discard = useRpcMutation('discard_parked_cart');
  const [replacing, setReplacing] = useState<ParkedCart | null>(null);
  const [discarding, setDiscarding] = useState<ParkedCart | null>(null);

  const name = (parked: ParkedCart) => (parked.label ? isolateText(parked.label, direction) : t('sell.parked.unnamed'));

  function resume(parked: ParkedCart) {
    setCart(cartFromParked(parked, (input) => lookupLine(sellables.index, input)));
    toast.success(t('sell.parked.resume.done'));
    void navigate(SELL_PATH);
  }

  async function remove(parked: ParkedCart) {
    try {
      await discard.mutateAsync(asParams({ parked_cart_id: parked.id }));
    } catch (error) {
      const pixa = PixaError.from(error);
      const words = saleErrorText(pixa.key, pixa.details, t, language);
      toast.error(words.message, words.hint ?? '');
      throw error;
    }
    // Back in the till already: it stays there, no longer parked.
    if (cart.parkedCartId === parked.id) setCart({ ...cart, parkedCartId: null, parkedLabel: null });
    toast.success(t('sell.parked.discard.done'));
  }

  if (list.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Spinner size="md" />
      </div>
    );
  }
  if (list.isError) {
    return (
      <ErrorState
        title={t('sell.parked.loadFailed')}
        fix={t('sell.parked.loadFailedFix')}
        action={<Button onClick={() => void list.refetch()}>{t('actions.retry.label')}</Button>}
      />
    );
  }
  const carts = list.data.carts;
  if (carts.length === 0) {
    return <EmptyState icon={<CirclePause />} title={t('sell.parked.empty')} description={t('sell.parked.emptyHint', { screen: t('nav.sell') })} />;
  }

  return (
    <>
      <ul className="flex flex-col gap-3" data-slot="parked-carts">
        {carts.map((parked) => (
          <li key={parked.id} className="flex flex-col gap-3 rounded-18 border border-line bg-panel p-4 sm:flex-row sm:items-center" data-parked={parked.id}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="truncate text-17 font-semibold text-ink">{name(parked)}</p>
              <p className="text-13 text-ink-2">
                {t('counts.items', { count: piecesOf(parked) })}
                {' · '}
                {parked.by
                  ? t('sell.parked.by', { name: isolateText(parked.by, direction), when: format.relative(parked.parked_at, now) })
                  : format.relative(parked.parked_at, now)}
              </p>
              {parked.note ? <p className="text-13 text-ink-2">{parked.note}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="quiet" icon={<Trash2 className="size-5" aria-hidden />} onClick={() => setDiscarding(parked)}>
                {t('sell.parked.discard.label')}
              </Button>
              <Button
                icon={<ShoppingCart className="size-5" aria-hidden />}
                // Named from what the till sells: once that has loaded.
                loading={sellables.isPending}
                onClick={() => (cart.lines.length > 0 && cart.parkedCartId !== parked.id ? setReplacing(parked) : resume(parked))}
                data-slot="resume"
              >
                {t('sell.parked.resume.label')}
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={replacing !== null}
        onOpenChange={(open) => (open ? undefined : setReplacing(null))}
        title={t('sell.parked.replaceConfirm.title', { count: t('counts.items', { count: pieceCount(cart) }) })}
        description={t('sell.parked.replaceConfirm.description')}
        confirmLabel={t('sell.parked.replaceConfirm.confirm')}
        onConfirm={() => {
          if (replacing) resume(replacing);
          setReplacing(null);
        }}
      />
      <ConfirmDialog
        open={discarding !== null}
        onOpenChange={(open) => (open ? undefined : setDiscarding(null))}
        title={t('sell.parked.discardConfirm.title', { label: discarding ? name(discarding) : '' })}
        description={t('sell.parked.discardConfirm.description')}
        confirmLabel={t('sell.parked.discard.label')}
        destructive
        onConfirm={async () => {
          if (!discarding) return;
          await remove(discarding);
          setDiscarding(null);
        }}
      />
    </>
  );
}
