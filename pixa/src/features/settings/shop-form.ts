import type { Json, PixaError } from '@/backend';
import { toAsciiDigits } from '@/design';
import {
  ADDRESS_FIELDS,
  ADDRESS_FORMATS,
  ADDRESS_REQUIRED,
  CR_NUMBER,
  NAME_MAX,
  VAT_NUMBER,
  type AddressField,
  type ShopProfile,
} from '@/domain/shop';

/**
 * «الإعدادات ← المحل» as a form: its values, the rules the database checks
 * (contracts 1.13, the same as `private.validate_*`), what it sends to
 * `api.update_shop_profile`, and the field a database error names. Words
 * are the screen's: a problem here is a rule, not a sentence.
 */

/** The form's values: text as typed, empty for none. */
export interface ShopFormValues {
  trade_name: string;
  legal_name: string;
  vat_registered: boolean;
  vat_number: string;
  cr_number: string;
  address: Record<AddressField, string>;
}

/** A field of the form, by the name the database gives it in `details.field`. */
export type ShopFormField = 'trade_name' | 'legal_name' | 'vat_number' | 'cr_number' | `address.${AddressField}`;

/** What is wrong with a field. `vat_required`: registered for VAT, without its number. */
export type Problem = 'required' | 'too_long' | 'format' | 'vat_required';

export type Problems = Partial<Record<ShopFormField, Problem>>;

const ADDRESS_FORMAT_FIELDS = Object.keys(ADDRESS_FORMATS) as (keyof typeof ADDRESS_FORMATS)[];

/** The fields with a format of their own, and so a sentence of their own when it is wrong. */
export const FORMAT_FIELDS = ['vat_number', 'cr_number', ...ADDRESS_FORMAT_FIELDS] as const;
export type FormatField = (typeof FORMAT_FIELDS)[number];

function isFormatField(field: string): field is FormatField {
  return (FORMAT_FIELDS as readonly string[]).includes(field);
}

/** A form field's last part: `address.building_no` → `building_no`. */
export function fieldKey(field: ShopFormField): 'trade_name' | 'legal_name' | 'vat_number' | 'cr_number' | AddressField {
  return field.startsWith('address.') ? (field.slice('address.'.length) as AddressField) : (field as 'trade_name');
}

/** The form for a profile, as `get_shop` has it. */
export function formValues(profile: ShopProfile): ShopFormValues {
  const address = Object.fromEntries(ADDRESS_FIELDS.map((field) => [field, profile.address?.[field] ?? ''])) as Record<AddressField, string>;
  return {
    trade_name: profile.trade_name,
    legal_name: profile.legal_name ?? '',
    vat_registered: profile.vat_registered,
    vat_number: profile.vat_number ?? '',
    cr_number: profile.cr_number ?? '',
    address,
  };
}

/** Digits typed in Arabic-Indic become ASCII ones, spaces go, the short address is upper case: as the database keeps them. */
export function normalize(values: ShopFormValues): ShopFormValues {
  const digits = (text: string) => toAsciiDigits(text).replace(/\s/g, '');
  const address = Object.fromEntries(
    ADDRESS_FIELDS.map((field) => {
      const value = values.address[field];
      if (field === 'short_address') return [field, digits(value).toUpperCase()];
      if (field in ADDRESS_FORMATS) return [field, digits(value)];
      return [field, value.trim()];
    }),
  ) as Record<AddressField, string>;
  return {
    trade_name: values.trade_name.trim(),
    legal_name: values.legal_name.trim(),
    vat_registered: values.vat_registered,
    vat_number: digits(values.vat_number),
    cr_number: digits(values.cr_number),
    address,
  };
}

/** Whether any part of the address is filled: then it is sent, and all its required parts must be. */
export function hasAddress(values: ShopFormValues): boolean {
  return ADDRESS_FIELDS.some((field) => values.address[field] !== '');
}

/** The form's problems, by field, as the database would find them. Expects normalized values. */
export function checkShopForm(values: ShopFormValues): Problems {
  const problems: Problems = {};
  if (values.trade_name === '') problems.trade_name = 'required';
  else if (values.trade_name.length > NAME_MAX) problems.trade_name = 'too_long';
  if (values.legal_name.length > NAME_MAX) problems.legal_name = 'too_long';
  if (values.vat_registered) {
    if (values.vat_number === '') problems.vat_number = 'vat_required';
    else if (!VAT_NUMBER.test(values.vat_number)) problems.vat_number = 'format';
  }
  if (values.cr_number !== '' && !CR_NUMBER.test(values.cr_number)) problems.cr_number = 'format';
  if (hasAddress(values)) {
    for (const field of ADDRESS_FIELDS) {
      const value = values.address[field];
      const required = (ADDRESS_REQUIRED as readonly string[]).includes(field);
      if (value === '') {
        if (required) problems[`address.${field}`] = 'required';
      } else if (value.length > NAME_MAX) {
        problems[`address.${field}`] = 'too_long';
      } else if (field in ADDRESS_FORMATS && !ADDRESS_FORMATS[field as keyof typeof ADDRESS_FORMATS].test(value)) {
        problems[`address.${field}`] = 'format';
      }
    }
  }
  return problems;
}

/**
 * `api.update_shop_profile`'s params for the form (without `version` and
 * the logo): every field, so what the member emptied is emptied. Not
 * registered for VAT, the shop has no VAT number.
 */
export function profileChanges(values: ShopFormValues): Record<string, Json> {
  const orNull = (text: string) => (text === '' ? null : text);
  const address: Record<string, string> = {};
  for (const field of ADDRESS_FIELDS) {
    if (values.address[field] !== '') address[field] = values.address[field];
  }
  return {
    trade_name: values.trade_name,
    legal_name: orNull(values.legal_name),
    vat_registered: values.vat_registered,
    vat_number: values.vat_registered ? orNull(values.vat_number) : null,
    cr_number: orNull(values.cr_number),
    address: hasAddress(values) ? address : null,
  };
}

/** The database's errors that name a field of the form in `details.field` (contracts 1.3, 1.13). */
const FIELD_ERRORS = new Set(['validation_failed', 'vat_number_invalid', 'cr_number_invalid', 'national_address_invalid']);

function isFormField(field: string): field is ShopFormField {
  if (['trade_name', 'legal_name', 'vat_number', 'cr_number'].includes(field)) return true;
  return field.startsWith('address.') && (ADDRESS_FIELDS as readonly string[]).includes(field.slice('address.'.length));
}

/**
 * The field a database error names, and what is wrong with it, so it shows
 * under that field; null for an error that names none of the form's (a
 * version conflict, read-only mode), which the screen says otherwise.
 * `values`: what was sent, to tell a missing address part from a wrong one.
 */
export function problemOf(error: PixaError, values: ShopFormValues): { field: ShopFormField; problem: Problem } | null {
  const details = error.details as Readonly<Record<string, unknown>> | null;
  const field = details?.field;
  if (!FIELD_ERRORS.has(error.key) || typeof field !== 'string' || !isFormField(field)) return null;
  if (error.key === 'validation_failed') {
    const rule = details?.rule;
    if (rule === 'required') return { field, problem: field === 'vat_number' ? 'vat_required' : 'required' };
    if (rule === 'max_length') return { field, problem: 'too_long' };
    return { field, problem: 'format' };
  }
  const key = fieldKey(field);
  const sent = field.startsWith('address.') ? values.address[key as AddressField] : '';
  if (field.startsWith('address.') && sent === '') return { field, problem: 'required' };
  return { field, problem: isFormatField(key) ? 'format' : 'required' };
}
