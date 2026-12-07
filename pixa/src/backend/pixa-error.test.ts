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
    expect(error.message).toBe(`لا تملك صلاحية «${FSI}shop.settings${PDI}».`);
    expect(error.hint).toBe('اطلب الصلاحية من المالك، أو اطلب من مدير تنفيذ الإجراء.');
    expect(error).toMatchObject({ name: 'PixaError', key: 'permission_denied', code: '42501', retryable: false });
  });

  it('is written again in another language', () => {
    expect(denied().describe('en')).toEqual({
      message: 'You do not have the "shop.settings" permission.',
      hint: 'Ask the owner for it, or ask a manager to do this.',
    });
  });

  it('is made in the language of the moment', async () => {
    await setLanguage('en');
    expect(denied().message).toBe('You do not have the "shop.settings" permission.');
  });

  it('names the entity, and writes numbers with the language’s separators', () => {
    const missing = new PixaError(new RpcError('not_found', 'P0001', { entity: 'repair_ticket', id: 'x' }, false));
    expect(missing.describe('en').message).toBe('We could not find the repair ticket.');
    const cash = new PixaError(new RpcError('cash_exceeds_drawer', 'P0001', { cash: 12_500 }, false));
    expect(cash.describe('en').message).toBe('The cash in the drawer, 12,500, is not enough.');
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
});
