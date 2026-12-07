import { Fragment, type ReactNode } from 'react';
import { Money, QrCode, type MoneyProps } from '@/design';
import type { Translate } from '@/i18n';
import { cn } from '@/lib/utils';
import type { ReceiptSettings, SaleDocument } from './api';
import type { ReceiptWords } from './receipt-words';

/** The paper a receipt prints on: the 80 mm roll of a receipt printer, or A4. */
export type Paper = 'roll' | 'a4';

/** The national address as one line: building and street, district, city and postal code. */
function addressLine(address: unknown): string | null {
  if (typeof address === 'string') return address.trim() || null;
  if (typeof address !== 'object' || address === null) return null;
  const a = address as Record<string, unknown>;
  const text = (key: string) => {
    const value = a[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const parts = [[text('building_no'), text('street')].filter(Boolean).join(' '), text('district'), [text('city'), text('postal_code')].filter(Boolean).join(' ')];
  const line = parts.filter(Boolean).join(' · ');
  return line === '' ? null : line;
}

interface ReceiptProps {
  doc: SaleDocument;
  settings: ReceiptSettings | undefined;
  paper: Paper;
  words: ReceiptWords;
  className?: string;
}

/**
 * A sale's receipt (contracts 1.10): «فاتورة ضريبية مبسطة» with the shop's
 * VAT number, the VAT and the e-invoice's QR code when the shop is
 * registered; «فاتورة» with none of them when it is not. Everything on it
 * is the issued document's (`api.get_document`), the seller as it was at
 * issue. Dark on light whatever the theme (data-paper), on screen and on
 * paper: an 80 mm roll, or A4.
 */
export function Receipt({ doc, settings, paper, words, className }: ReceiptProps) {
  const { ar, en, format } = words;
  const registered = doc.zatca.status !== 'not_applicable' && Boolean(doc.seller.vat_number);
  const roll = paper === 'roll';

  /** A label in Arabic, and in English after it on a bilingual receipt. */
  const label = (words: (tr: Translate) => string): ReactNode =>
    en ? (
      <>
        {words(ar)}{' '}
        <span lang="en" dir="ltr" className="text-ink-2">
          {words(en)}
        </span>
      </>
    ) : (
      words(ar)
    );

  const seller = doc.seller;
  const name = seller.trade_name ?? seller.name ?? '';
  const legal = seller.name && seller.name !== name ? seller.name : null;
  const address = addressLine(seller.address);
  const totals = doc.document.totals;
  const vatRate = doc.lines.find((line) => line.vat_rate_bp > 0)?.vat_rate_bp ?? 1500;

  return (
    <article
      data-paper=""
      data-receipt={paper}
      dir="rtl"
      lang="ar"
      aria-label={ar(registered ? 'sell.receipt.simplified' : 'sell.receipt.invoice')}
      className={cn(
        'flex flex-col bg-panel text-ink',
        // A roll prints 72 mm of its 80 (w-68 is 272px, 72 mm at the 96 px per inch of print).
        roll ? 'w-68 gap-3 p-4 text-12' : 'w-full max-w-prose gap-5 p-8 text-13',
        className,
      )}
    >
      <header className="flex flex-col items-center gap-1 text-center">
        {settings?.show_logo && settings.shop.logo_url ? <img src={settings.shop.logo_url} alt="" className="mb-1 h-12 w-auto" /> : null}
        <h2 className={cn('font-semibold', roll ? 'text-15' : 'text-20')}>{name}</h2>
        {legal ? <p>{legal}</p> : null}
        {seller.branch ? <p>{seller.branch.name}</p> : null}
        {address ? <p>{address}</p> : null}
        {seller.phone ? (
          <p>
            {label((tr) => tr('sell.receipt.phone'))}: <span dir="ltr">{seller.phone}</span>
          </p>
        ) : null}
        {registered && seller.vat_number ? (
          <p data-slot="vat-number">
            {label((tr) => tr('sell.receipt.vatNumber'))}: <span dir="ltr">{seller.vat_number}</span>
          </p>
        ) : null}
        {seller.cr_number ? (
          <p>
            {label((tr) => tr('sell.receipt.crNumber'))}: <span dir="ltr">{seller.cr_number}</span>
          </p>
        ) : null}
      </header>

      <Rule />
      <p className={cn('text-center font-semibold', roll ? 'text-15' : 'text-17')} data-slot="receipt-title">
        {label((tr) => tr(registered ? 'sell.receipt.simplified' : 'sell.receipt.invoice'))}
      </p>
      <dl className="flex flex-col gap-1">
        <Pair term={label((tr) => tr('sell.receipt.number'))}>
          <span dir="ltr">{doc.document.document_no}</span>
        </Pair>
        <Pair term={label((tr) => tr('sell.receipt.date'))}>{format.dateTime(doc.document.issued_at)}</Pair>
        {doc.sale?.cashier ? <Pair term={label((tr) => tr('sell.receipt.cashier'))}>{doc.sale.cashier}</Pair> : null}
        {doc.sale?.register_name ? <Pair term={label((tr) => tr('sell.receipt.register'))}>{doc.sale.register_name}</Pair> : null}
      </dl>
      <Rule />

      <table className="w-full border-collapse">
        <thead>
          <tr className="text-ink-2">
            <th scope="col" className="pb-1 text-start font-medium">
              {label((tr) => tr('sell.receipt.item'))}
            </th>
            {roll ? null : (
              <>
                <th scope="col" className="pb-1 text-center font-medium">
                  {label((tr) => tr('sell.receipt.qty'))}
                </th>
                <th scope="col" className="pb-1 text-end font-medium">
                  {label((tr) => tr('sell.receipt.price'))}
                </th>
              </>
            )}
            <th scope="col" className="pb-1 text-end font-medium">
              {label((tr) => tr('sell.receipt.amount'))}
            </th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line) => (
            <tr key={line.line_no} className="align-top" data-slot="receipt-line">
              <td className="py-1 pe-2">
                <span className="block">{line.description}</span>
                {roll ? (
                  <span className="flex items-center gap-1 text-ink-2">
                    {ar('sell.cart.times', { qty: line.qty })} <Amount halalas={line.unit_price} />
                  </span>
                ) : null}
                {line.discount > 0 ? (
                  <span className="flex items-center gap-1 text-ink-2">
                    {label((tr) => tr('sell.receipt.discount'))} <Amount halalas={-line.discount} />
                  </span>
                ) : null}
              </td>
              {roll ? null : (
                <>
                  <td className="py-1 text-center tabular-nums">{line.qty}</td>
                  <td className="py-1 text-end">
                    <Amount halalas={line.unit_price} />
                  </td>
                </>
              )}
              <td className="py-1 text-end">
                <Amount halalas={line.total} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Rule />

      <dl className="flex flex-col gap-1">
        <Pair term={label((tr) => tr('sell.receipt.subtotal'))}>
          <Amount halalas={totals.gross} />
        </Pair>
        {totals.discount_total > 0 ? (
          <Pair term={label((tr) => tr('sell.receipt.discount'))}>
            <Amount halalas={-totals.discount_total} />
          </Pair>
        ) : null}
        {registered ? (
          <>
            <Pair term={label((tr) => tr('sell.receipt.net'))}>
              <Amount halalas={totals.net_total} />
            </Pair>
            <Pair term={label((tr) => tr('sell.receipt.vat', { rate: format.percent(vatRate / 10_000) }))}>
              <Amount halalas={totals.vat_total} data-slot="receipt-vat" />
            </Pair>
          </>
        ) : null}
        <Pair term={label((tr) => tr('sell.receipt.total'))} strong>
          <Amount halalas={totals.amount_due} data-slot="receipt-total" />
        </Pair>
      </dl>

      {doc.payments.length > 0 ? (
        <>
          <Rule />
          <dl className="flex flex-col gap-1" aria-label={ar('sell.receipt.payments')}>
            {doc.payments
              .filter((payment) => payment.direction === 'in')
              .map((payment, index) => (
                // Each pair a row of the list itself: a <dl> holds its dt/dd groups at most one <div> deep.
                <Fragment key={index}>
                  <Pair term={<TenderName payment={payment} ar={ar} />}>
                    <Amount halalas={payment.amount} />
                  </Pair>
                  {payment.tender === 'cash' && payment.tendered && payment.change ? (
                    <>
                      <Pair term={label((tr) => tr('sell.receipt.tendered'))} muted>
                        <Amount halalas={payment.tendered} />
                      </Pair>
                      <Pair term={label((tr) => tr('sell.receipt.change'))} muted>
                        <Amount halalas={payment.change} />
                      </Pair>
                    </>
                  ) : null}
                </Fragment>
              ))}
          </dl>
        </>
      ) : null}

      {registered && doc.zatca.qr_tlv ? (
        <div className="flex justify-center pt-2">
          <QrCode value={doc.zatca.qr_tlv} label={ar('sell.receipt.qr')} className={roll ? 'size-36' : 'size-32'} />
        </div>
      ) : null}
      {settings?.footer ? <p className="text-center whitespace-pre-line">{settings.footer}</p> : null}
    </article>
  );
}

function TenderName({ payment, ar }: { payment: SaleDocument['payments'][number]; ar: Translate }) {
  const tender = payment.tender === 'cash' || payment.tender === 'card' || payment.tender === 'bank_transfer' ? payment.tender : null;
  const name = tender ? ar(`sell.pay.tender.${tender}`) : payment.tender;
  const network = payment.card_network;
  const known = network === 'mada' || network === 'visa' || network === 'mastercard' || network === 'amex' || network === 'other';
  return (
    <>
      {name}
      {known ? ` · ${ar(`sell.pay.networks.${network}`)}` : null}
      {payment.reference ? (
        <>
          {' · '}
          <span dir="ltr">{payment.reference}</span>
        </>
      ) : null}
    </>
  );
}

/** An amount as an invoice writes it: always with its halalas, so the columns line up. */
function Amount(props: MoneyProps) {
  return <Money decimals="always" {...props} />;
}

function Pair({ term, children, strong = false, muted = false }: { term: ReactNode; children: ReactNode; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3', strong && 'text-15 font-semibold', muted && 'text-ink-2')}>
      <dt>{term}</dt>
      <dd className="text-end">{children}</dd>
    </div>
  );
}

function Rule() {
  return <hr className="border-0 border-t border-dashed border-line-strong" />;
}
