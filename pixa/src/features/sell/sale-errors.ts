import { useMemo } from 'react';
import { PixaError } from '@/backend';
import { formatMoney } from '@/design';
import { isUnitStatus } from '@/domain/statuses';
import { errorText, useI18n, useT, type ErrorText, type Language, type Translate } from '@/i18n';
import { TENDERS, type Tender } from './api';

/** Details that are money (halalas): written as amounts, not as plain numbers. */
const MONEY_DETAILS = ['expected', 'actual', 'remaining', 'amount', 'cash', 'limit_amount'];

/** An amount in a sentence: «3,499.00 ريال». */
export function moneyText(halalas: number, t: Translate): string {
  return `${formatMoney(halalas, 'always').text} ${t('design.currency')}`;
}

function isTender(value: unknown): value is Tender {
  return typeof value === 'string' && (TENDERS as readonly string[]).includes(value);
}

/**
 * An error of selling in words: the catalog's (contracts 2.4), with its
 * details written for people. The catalog writes a number as a number, so
 * the money in `price_changed` or `payments_mismatch` would read in
 * halalas; a device's status and a tender would read as their codes.
 */
export function saleErrorText(key: string, details: unknown, t: Translate, language: Language): ErrorText {
  const written: Record<string, unknown> = typeof details === 'object' && details !== null && !Array.isArray(details) ? { ...details } : {};
  for (const name of MONEY_DETAILS) {
    const value = written[name];
    if (typeof value === 'number') written[name] = moneyText(value, t);
  }
  if (typeof written.status === 'string' && isUnitStatus(written.status)) written.status = t(`statuses.unit.${written.status}`);
  if (isTender(written.tender)) written.tender = t(`sell.pay.tender.${written.tender}`);
  return errorText(key, written, language);
}

/** The error's words, or null: for an error from a hook or a command. */
export function useSaleErrorText(error: unknown): ErrorText | null {
  const t = useT();
  const { language } = useI18n();
  return useMemo(() => {
    if (error == null) return null;
    const pixa = PixaError.from(error);
    return saleErrorText(pixa.key, pixa.details, t, language);
  }, [error, t, language]);
}
