import { useMemo } from 'react';
import { PixaError } from '@/backend';
import { isUnitStatus } from '@/domain/statuses';
import { errorText, useI18n, type ErrorText, type Translate } from '@/i18n';
import { isOneOf } from './types';

/** The commands whose names an error may carry in `action` (state_conflict). */
const ACTIONS = [
  'create_product',
  'update_product',
  'save_variant',
  'archive_catalog_item',
  'save_category',
  'update_unit',
  'correct_unit_imei',
] as const;

/** Names a field the database points at, in the screen's words; undefined when the screen has no name for it. */
export type FieldNamer = (field: string) => string | undefined;

/**
 * An error's details with words in place of the codes they hold (contracts
 * 2.4: never a code on screen): a device's status, a state, the command
 * refused, the field at fault.
 */
export function detailsInWords(details: unknown, t: Translate, nameField?: FieldNamer): Record<string, unknown> {
  if (typeof details !== 'object' || details === null || Array.isArray(details)) return {};
  const out: Record<string, unknown> = { ...details };
  const { status, state, action, field } = details as Record<string, unknown>;
  const stateWords = (code: string) =>
    isUnitStatus(code)
      ? t(`statuses.unit.${code}`)
      : code === 'archived'
        ? t('inventory.errorWords.archived')
        : t('inventory.errorWords.state');
  if (typeof status === 'string') out.status = stateWords(status);
  if (typeof state === 'string') out.state = stateWords(state);
  if (typeof action === 'string') {
    out.action = isOneOf(ACTIONS, action) ? t(`inventory.errorWords.actions.${action}`) : t('inventory.errorWords.actions.other');
  }
  if (typeof field === 'string') out.field = nameField?.(field) ?? t('inventory.errorWords.field');
  return out;
}

/** useErrorText(), with the codes in the error's details put in words (detailsInWords). */
export function useInventoryErrorText(error: unknown, nameField?: FieldNamer): ErrorText | null {
  const { language, t } = useI18n();
  return useMemo(() => {
    if (error == null) return null;
    const pixa = PixaError.from(error);
    return errorText(pixa.key, detailsInWords(pixa.details, t, nameField), language);
  }, [error, language, t, nameField]);
}

/** The field an error points at (`details.field`), or null. */
export function errorField(error: unknown): string | null {
  if (error == null) return null;
  const details = PixaError.from(error).details;
  if (typeof details !== 'object' || details === null || Array.isArray(details)) return null;
  const field = (details as Record<string, unknown>).field;
  return typeof field === 'string' ? field : null;
}
