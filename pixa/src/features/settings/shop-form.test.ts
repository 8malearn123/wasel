import { describe, expect, it } from 'vitest';
import { PixaError } from '@/backend';
import { RpcError } from '@/backend/rpc-error';
import type { Json } from '@/backend';
import type { ShopProfile } from '@/domain/shop';
import { checkShopForm, formValues, normalize, problemOf, profileChanges, type ShopFormValues } from './shop-form';

const PROFILE: ShopProfile = {
  id: '00000000-0000-4000-8000-000000000001',
  trade_name: 'النخبة للجوالات',
  legal_name: null,
  vat_registered: false,
  vat_number: null,
  cr_number: null,
  address: null,
  phone: null,
  email: null,
  timezone: 'Asia/Riyadh',
  logo_url: null,
  complete: false,
  missing: ['legal_name', 'cr_number', 'address'],
  version: 3,
};

const ADDRESS = {
  building_no: '1234',
  street: 'طريق الملك فهد',
  district: 'العليا',
  city: 'الرياض',
  postal_code: '12211',
  additional_no: '',
  short_address: '',
};

function values(change: Partial<ShopFormValues> = {}): ShopFormValues {
  return { ...formValues(PROFILE), ...change };
}

function dbError(key: string, details: Json): PixaError {
  return PixaError.from(new RpcError(key, 'P0001', details, false));
}

describe('formValues', () => {
  it('holds a profile as text, empty for none', () => {
    expect(formValues(PROFILE)).toEqual({
      trade_name: 'النخبة للجوالات',
      legal_name: '',
      vat_registered: false,
      vat_number: '',
      cr_number: '',
      address: { building_no: '', street: '', district: '', city: '', postal_code: '', additional_no: '', short_address: '' },
    });
  });
});

describe('normalize', () => {
  it('keeps digits as the database does: ASCII, without spaces; the short address upper case', () => {
    const typed = values({
      trade_name: '  النخبة  ',
      vat_number: '٣١٠ ١٢٣ ٤٥٦ ٧٠٠ ٠٠٣',
      cr_number: '۱۰۱۰۱۲۳۴۵۶',
      address: { ...ADDRESS, building_no: ' ١٢٣٤ ', short_address: 'rrra 1234', street: '  طريق الملك فهد ' },
    });
    const normalized = normalize(typed);
    expect(normalized.trade_name).toBe('النخبة');
    expect(normalized.vat_number).toBe('310123456700003');
    expect(normalized.cr_number).toBe('1010123456');
    expect(normalized.address.building_no).toBe('1234');
    expect(normalized.address.short_address).toBe('RRRA1234');
    expect(normalized.address.street).toBe('طريق الملك فهد');
  });
});

describe('checkShopForm', () => {
  it('finds nothing in a complete profile', () => {
    expect(checkShopForm(values({ vat_registered: true, vat_number: '310123456700003', cr_number: '1010123456', address: ADDRESS }))).toEqual({});
  });

  it('needs a trade name, at most 120 letters', () => {
    expect(checkShopForm(values({ trade_name: '' }))).toEqual({ trade_name: 'required' });
    expect(checkShopForm(values({ trade_name: 'م'.repeat(121), legal_name: 'م'.repeat(121) }))).toEqual({
      trade_name: 'too_long',
      legal_name: 'too_long',
    });
  });

  it('asks a shop registered for VAT for its number, in its format', () => {
    expect(checkShopForm(values({ vat_registered: true }))).toEqual({ vat_number: 'vat_required' });
    expect(checkShopForm(values({ vat_registered: true, vat_number: '310123456700001' }))).toEqual({ vat_number: 'format' });
    // Not registered: the number is not sent, so not checked.
    expect(checkShopForm(values({ vat_registered: false, vat_number: '12' }))).toEqual({});
  });

  it('checks the CR only when there is one', () => {
    expect(checkShopForm(values({ cr_number: '123' }))).toEqual({ cr_number: 'format' });
    expect(checkShopForm(values({ cr_number: '' }))).toEqual({});
  });

  it('needs every required part of an address once one part is filled, each in its format', () => {
    const address = { ...formValues(PROFILE).address, city: 'الرياض', postal_code: '1221', short_address: 'RRR1234' };
    expect(checkShopForm(values({ address }))).toEqual({
      'address.building_no': 'required',
      'address.street': 'required',
      'address.district': 'required',
      'address.postal_code': 'format',
      'address.short_address': 'format',
    });
  });
});

describe('profileChanges', () => {
  it('sends every field, null for what was emptied, and no VAT number without registration', () => {
    expect(profileChanges(values({ legal_name: '', vat_number: '310123456700003', cr_number: '1010123456', address: ADDRESS }))).toEqual({
      trade_name: 'النخبة للجوالات',
      legal_name: null,
      vat_registered: false,
      vat_number: null,
      cr_number: '1010123456',
      address: { building_no: '1234', street: 'طريق الملك فهد', district: 'العليا', city: 'الرياض', postal_code: '12211' },
    });
  });

  it('sends a registered shop’s number, and no address when none is filled', () => {
    const changes = profileChanges(values({ vat_registered: true, vat_number: '310123456700003' }));
    expect(changes.vat_number).toBe('310123456700003');
    expect(changes.address).toBeNull();
  });
});

describe('problemOf', () => {
  const sent = values({ address: { ...ADDRESS, district: '' } });

  it('puts validation_failed under its field, by its rule', () => {
    expect(problemOf(dbError('validation_failed', { field: 'trade_name', rule: 'required' }), sent)).toEqual({ field: 'trade_name', problem: 'required' });
    expect(problemOf(dbError('validation_failed', { field: 'legal_name', rule: 'max_length', limit: 120 }), sent)).toEqual({
      field: 'legal_name',
      problem: 'too_long',
    });
    // Registered without a number: the database's own check.
    expect(problemOf(dbError('validation_failed', { field: 'vat_number', rule: 'required' }), sent)).toEqual({ field: 'vat_number', problem: 'vat_required' });
  });

  it('puts the field errors of contracts 1.13 under theirs', () => {
    expect(problemOf(dbError('vat_number_invalid', { field: 'vat_number' }), sent)).toEqual({ field: 'vat_number', problem: 'format' });
    expect(problemOf(dbError('cr_number_invalid', { field: 'cr_number' }), sent)).toEqual({ field: 'cr_number', problem: 'format' });
    expect(problemOf(dbError('national_address_invalid', { field: 'address.postal_code' }), sent)).toEqual({
      field: 'address.postal_code',
      problem: 'format',
    });
    // A part sent empty is missing, not wrong.
    expect(problemOf(dbError('national_address_invalid', { field: 'address.district' }), sent)).toEqual({ field: 'address.district', problem: 'required' });
  });

  it('leaves to the screen what names no field of the form', () => {
    expect(problemOf(dbError('version_conflict', { entity: 'shop', version: 4 }), sent)).toBeNull();
    expect(problemOf(dbError('validation_failed', { field: 'phone', rule: 'format' }), sent)).toBeNull();
    expect(problemOf(dbError('validation_failed', { field: 'address.country', rule: 'unknown_field' }), sent)).toBeNull();
    expect(problemOf(dbError('subscription_read_only', {}), sent)).toBeNull();
  });
});
