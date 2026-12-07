import { CircleCheck, Printer } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useRpcQuery } from '@/backend';
import { Button, ChoiceChips, ErrorState, Money, MoneySurface, preloadQrCode, qrCodeReady, Spinner } from '@/design';
import { isZatcaStatus } from '@/domain/statuses';
import { isolateLtr, useT } from '@/i18n';
import { cn } from '@/lib/utils';
import type { CompletedSale, PosContext, SaleDocument } from './api';
import { Receipt, type Paper } from './receipt';
import { useReceiptWords } from './receipt-words';

/** A pixel of the screen in millimetres, as the browser prints it (96 per inch). */
const MM_PER_PX = 25.4 / 96;

/** The page a receipt prints on: the roll as long as the receipt, or A4 with a margin. */
function pageRule(paper: Paper, heightPx: number | null): string {
  if (paper === 'a4') return '@page { size: A4; margin: 12mm; }';
  // A roll is 80 mm wide; the receipt is 72 mm, the printable width, centred.
  return heightPx === null ? '@page { size: 80mm 297mm; margin: 0; }' : `@page { size: 80mm ${Math.ceil(heightPx * MM_PER_PX) + 4}mm; margin: 0; }`;
}

interface SaleDoneProps {
  sale: CompletedSale;
  context: PosContext | undefined;
  onNewSale: () => void;
}

/**
 * After «أكمل البيع»: the sale is done, the change to hand back (the
 * database's), the receipt to print on the shop's paper, and «بيع جديد».
 * A scan starts the next sale from here too (the screen hears it).
 */
export function SaleDone({ sale, context, onNewSale }: SaleDoneProps) {
  const t = useT();
  const doc = useRpcQuery<SaleDocument>('get_document', { document_id: sale.document.id }, { staleTime: Number.POSITIVE_INFINITY });
  const settings = context?.receipt;
  const [paper, setPaper] = useState<Paper>(settings?.paper === 'a4' ? 'a4' : 'roll');
  const words = useReceiptWords(settings?.language ?? 'ar');
  const [page, setPage] = useState(() => pageRule(paper, null));
  const [qr, setQr] = useState<'loading' | 'ready' | 'failed'>(() => (qrCodeReady() ? 'ready' : 'loading'));
  const preview = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // The sheet that completed the sale closed: the news, and the keyboard, start here.
  useEffect(() => heading.current?.focus(), []);

  useEffect(() => {
    if (qr !== 'loading') return;
    let live = true;
    void preloadQrCode().then((loaded) => {
      if (live) setQr(loaded ? 'ready' : 'failed');
    });
    return () => {
      live = false;
    };
  }, [qr]);

  const status = sale.document.zatca_status;
  const registered = status !== 'not_applicable';
  const ready = doc.data !== undefined && (!registered || qr === 'ready') && sale.document.printable;

  function print() {
    if (!ready) return;
    // The roll as long as this receipt: measured on screen, where it shows at the same width.
    const height = paper === 'roll' ? (preview.current?.offsetHeight ?? null) : null;
    flushSync(() => setPage(pageRule(paper, height)));
    window.print();
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    onNewSale();
  }

  return (
    <section aria-labelledby="sale-done-title" className="flex flex-col gap-6 lg:flex-row lg:items-start" onKeyDown={onKeyDown} data-slot="sale-done">
      <div className="flex flex-col gap-5 lg:w-96 lg:shrink-0">
        <div className="flex items-center gap-3">
          <CircleCheck aria-hidden className="size-10 shrink-0 text-ok" />
          <div className="flex min-w-0 flex-col">
            <h2 id="sale-done-title" ref={heading} tabIndex={-1} className="text-28 font-semibold text-ink outline-none">
              {t('sell.done.title')}
            </h2>
            <p className="text-15 text-ink-2" data-slot="done-document">
              {t('sell.done.document', { no: isolateLtr(sale.document.document_no) })}
            </p>
          </div>
        </div>

        <MoneySurface className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <span className="pb-1 text-15 text-on-navy-2">{t('sell.cart.total')}</span>
            <Money halalas={sale.document.totals.amount_due} className="text-28 font-semibold" />
          </div>
          {sale.change > 0 ? (
            <div className="flex items-end justify-between gap-3 border-t border-navy-3 pt-3">
              <span className="pb-1 text-17 font-semibold">{t('sell.done.change')}</span>
              <Money halalas={sale.change} className="text-40 font-semibold text-on-navy-up" data-slot="done-change" />
            </div>
          ) : null}
        </MoneySurface>

        <div className="flex flex-col gap-3">
          <ChoiceChips
            label={t('sell.done.paper')}
            value={paper}
            onValueChange={setPaper}
            options={(['roll', 'a4'] as const).map((value) => ({ value, label: t(`sell.done.papers.${value}`) }))}
          />
          <Button size="lg" block icon={<Printer className="size-5" aria-hidden />} onClick={print} loading={!ready && !doc.isError && qr !== 'failed'} data-slot="print-receipt">
            {t('sell.done.print.label')}
          </Button>
          <Button variant="primary" size="lg" block onClick={onNewSale} aria-keyshortcuts="Enter" data-slot="new-sale">
            {t('sell.done.newSale')}
          </Button>
          {registered && isZatcaStatus(status) ? (
            <p className="text-13 text-ink-2">{t('sell.done.zatca', { status: t(`statuses.zatca.${status}`) })}</p>
          ) : null}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col items-center gap-3 rounded-22 bg-surface p-4 md:p-6" aria-label={t('sell.done.receipt')} role="region">
        {doc.isError || qr === 'failed' ? (
          <ErrorState
            headingLevel={3}
            title={t('sell.done.loadFailed')}
            fix={t('sell.done.loadFailedFix')}
            action={
              <Button
                onClick={() => {
                  if (qr === 'failed') setQr('loading');
                  if (doc.isError) void doc.refetch();
                }}
              >
                {t('actions.retry.label')}
              </Button>
            }
          />
        ) : doc.data ? (
          // The paper's own width: the roll's 72 mm, or A4 up to the prose width.
          <div ref={preview} className={cn('max-w-full overflow-hidden rounded-12 shadow-float', paper === 'roll' ? 'w-fit' : 'w-full max-w-prose')}>
            <Receipt doc={doc.data} settings={settings} paper={paper} words={words} />
          </div>
        ) : (
          <div className="flex min-h-64 items-center justify-center">
            <Spinner size="md" />
          </div>
        )}
      </div>

      {doc.data
        ? createPortal(
            <div data-print-root="">
              <style>{page}</style>
              <Receipt doc={doc.data} settings={settings} paper={paper} words={words} className="mx-auto" />
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
