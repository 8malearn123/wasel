/**
 * The shop's own record (contracts M0: `api.get_shop`, `api.update_shop_profile`)
 * and the rules its fields follow (contracts 1.13), the same as the
 * database's `private.validate_*`: the screens check them first, and the
 * database has the last word.
 */

/** The national address (contracts 1.13, `Address`). */
export interface Address {
  building_no: string;
  street: string;
  district: string;
  city: string;
  postal_code: string;
  additional_no?: string;
  short_address?: string;
}

/** `ShopProfile` (contracts 1.13), field for field. */
export interface ShopProfile {
  id: string;
  trade_name: string;
  legal_name: string | null;
  vat_registered: boolean;
  vat_number: string | null;
  cr_number: string | null;
  address: Address | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  /** The logo's storage path (`<shop_id>/…`, from `create_attachment`), not a URL. */
  logo_url: string | null;
  /** Nothing blocks real issuing (contracts 1.10). */
  complete: boolean;
  /** What does: PROFILE_FIELDS. */
  missing: readonly string[];
  /** `update_shop_profile` asks for it. */
  version: number;
}

/** `BranchSummary` (contracts 1.13). */
export interface BranchSummary {
  id: string;
  name: string;
  code: string;
  ordinal: number;
  active: boolean;
  operable: boolean;
  address: Address | null;
  issuing_unit_code: string;
  egs_status: string;
}

/** `api.get_shop`'s output. */
export interface ShopOutput {
  profile: ShopProfile;
  settings: Readonly<Record<string, { values: Readonly<Record<string, unknown>>; version: number }>>;
  branches: readonly BranchSummary[];
  issuing_units: readonly { id: string; code: string; branch_id: string | null; egs_status: string }[];
}

/** A page of a list query (contracts 1.2). */
export interface Paged<T> {
  items: readonly T[];
  next_cursor: string | null;
}

/** What `missing` may name, in the order the screens list them: what a tax invoice needs of its seller (contracts 1.10). */
export const PROFILE_FIELDS = ['legal_name', 'vat_number', 'cr_number', 'address'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

export function isProfileField(field: string): field is ProfileField {
  return (PROFILE_FIELDS as readonly string[]).includes(field);
}

/** A name, at most (contracts 1.13). */
export const NAME_MAX = 120;

/** 15 digits, starting and ending with 3 (`vat_number_invalid`). */
export const VAT_NUMBER = /^3[0-9]{13}3$/;

/** 10 digits (`cr_number_invalid`). */
export const CR_NUMBER = /^[0-9]{10}$/;

/** The address's fields the database requires, in the order of the form. */
export const ADDRESS_REQUIRED = ['building_no', 'street', 'district', 'city', 'postal_code'] as const;

/** The address's fields with a format (`national_address_invalid`): the short address after it is upper-cased. */
export const ADDRESS_FORMATS = {
  building_no: /^[0-9]{4}$/,
  postal_code: /^[0-9]{5}$/,
  additional_no: /^[0-9]{4}$/,
  short_address: /^[A-Z]{4}[0-9]{4}$/,
} as const;

export type AddressField = keyof Address;

export const ADDRESS_FIELDS: readonly AddressField[] = [
  'building_no',
  'street',
  'district',
  'city',
  'postal_code',
  'additional_no',
  'short_address',
];
