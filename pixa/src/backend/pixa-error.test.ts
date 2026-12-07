import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FSI, PDI } from '@/i18n/bidi';
import { loadCatalog } from '@/i18n/catalogs';
import { setLanguage } from '@/i18n/store';
import { isPixaError, PixaError } from './pixa-error';
import { RpcError } from './rpc-error';

const denied = () => new PixaError(new RpcError('permission_denied', '42501', { perm: 'shop.settings' }, false));

beforeAll(async () => {
  await loadCatalog('en');
});

afterEach(async () => {
  await setLanguage('ar');
  localStorage.clear();
});

describe('PixaError', () => {
  it('reads in the app’s language, with each value isolated so it keeps its order', () => {
    const error = denied();
    expect(error.message).toBe('لا تملك صلاحية «ملف المحل والإيصال والإعدادات».');
    expect(error.hint).toBe('اطلب الصلاحية من المالك، أو اطلب من مدير تنفيذ الإجراء.');
    expect(error).toMatchObject({ name: 'PixaError', key: 'permission_denied', code: '42501', retryable: false });
  });

  it('is written again in another language', () => {
    expect(denied().describe('en')).toEqual({
      message: 'You do not have the "Shop profile, receipt and settings" permission.',
      hint: 'Ask the owner for it, or ask a manager to do this.',
    });
  });

  it('is made in the language of the moment', async () => {
    await setLanguage('en');
    expect(denied().message).toBe('You do not have the "Shop profile, receipt and settings" permission.');
  });

  it('names a permission in words, never by its key; an unknown key stays as sent, isolated', () => {
    const forbidden = new PixaError(new RpcError('role_permission_forbidden', 'P0001', { perm: 'billing.manage' }, false));
    expect(forbidden.message).toBe('«الاشتراك والإضافات والدفع» للمالك وحده.');
    const unknown = new PixaError(new RpcError('permission_denied', '42501', { perm: 'future.thing' }, false));
    expect(unknown.message).toBe(`لا تملك صلاحية «${FSI}future.thing${PDI}».`);
    // Mixed scripts keep their order.
    const imei = new PixaError(new RpcError('permission_denied', '42501', { perm: 'inventory.adjust' }, false));
    expect(imei.message).toBe(`لا تملك صلاحية «${FSI}تسوية المخزون والإتلاف وتصحيح الـIMEI${PDI}».`);
  });

  it('names the entity, and writes numbers with the language’s separators', () => {
    const missing = new PixaError(new RpcError('not_found', 'P0001', { entity: 'repair_ticket', id: 'x' }, false));
    expect(missing.describe('en').message).toBe('We could not find the repair ticket.');
    const rows = new PixaError(new RpcError('import_rows_invalid', 'P0001', { count: 12_500 }, false));
    expect(rows.describe('en').message).toBe('Invalid rows: 12,500. Nothing was saved.');
  });

  it('reads a key the catalog lacks, as from a newer server, as internal_error', () => {
    const unknown = new PixaError(new RpcError('from_the_future', 'P0001', {}, false));
    expect(unknown.key).toBe('from_the_future');
    expect(unknown.describe('en').message).toBe('Something unexpected went wrong.');
  });

  it('wraps anything thrown, once', () => {
    const error = denied();
    expect(PixaError.from(error)).toBe(error);
    const wrapped = PixaError.from(new TypeError('Failed to fetch'));
    expect(wrapped).toMatchObject({ key: 'internal_error', code: 'PORT', details: { message: 'Failed to fetch' } });
    expect(isPixaError(wrapped)).toBe(true);
    expect(isPixaError(wrapped, 'internal_error')).toBe(true);
    expect(isPixaError(wrapped, 'timeout')).toBe(false);
    expect(isPixaError(new Error('x'))).toBe(false);
  });

  it('says in plain words that a call made as a persona the demo left was not sent, in either language', () => {
    const refused = new PixaError(new RpcError('internal_error', 'PORT', { endpoint: 'update_shop_profile', reason: 'acting_as_another' }, false));
    expect(refused.key).toBe('internal_error');
    expect(refused.describe('ar')).toEqual({
      message: 'لم يُرسل: تبدّل الدور أو بدأ الديمو من جديد قبل إرساله.',
      hint: 'لم يتغير شيء. أعده إن كنت ما زلت تحتاجه.',
    });
    expect(refused.describe('en').message).toBe('Not sent: the role changed, or the demo started over, before it went.');
    // Another refusal of the port's has no words of its own: the catalog's internal_error.
    const unknown = new PixaError(new RpcError('internal_error', 'PORT', { endpoint: 'x', reason: 'not_in_api' }, false));
    expect(unknown.message).toBe('حدث خطأ غير متوقع.');
  });
});
