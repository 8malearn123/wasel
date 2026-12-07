import { describe, expect, it } from 'vitest';
import { ar } from '@/i18n/catalogs/ar';
import {
  changeGrant,
  choose,
  chosenCount,
  draftOf,
  exposureOf,
  groupByArea,
  limitText,
  modesOf,
  permissionMessage,
  readDraft,
  readLimit,
  type CatalogPermission,
} from './model';

/** A permission as `api.get_permission_catalog` gives it. */
function permission(key: string, changes: Partial<CatalogPermission> = {}): CatalogPermission {
  return {
    key,
    module: key.split('.')[0] ?? '',
    name_ar: key,
    name_en: key,
    feature: null,
    owner_only: false,
    supports_limit: false,
    supports_approval: false,
    limit_unit: null,
    ...changes,
  };
}

const discount = permission('pos.discount', { supports_limit: true, supports_approval: true, limit_unit: 'bp' });
const cashMove = permission('shift.cash_move', { supports_limit: true, supports_approval: true, limit_unit: 'money' });
const returns = permission('returns.create', { supports_approval: true });
const CATALOG = [
  permission('shop.settings'),
  permission('billing.manage', { owner_only: true }),
  permission('cost.view'),
  permission('pos.sell'),
  discount,
  cashMove,
  returns,
  permission('trade_in.accept', { supports_limit: true, supports_approval: true, limit_unit: 'money' }),
  permission('repairs.view'),
  permission('reports.view'),
  permission('future.thing'),
];

describe('the permission catalog, grouped', () => {
  it('puts each permission in its area, in the menu’s order, and drops the empty ones', () => {
    const areas = groupByArea(CATALOG);
    expect(areas.map((area) => [area.key, area.permissions.map((p) => p.key)])).toEqual([
      ['sell', ['pos.sell', 'pos.discount', 'shift.cash_move']],
      ['tradeIn', ['trade_in.accept']],
      ['sales', ['returns.create']],
      ['repairs', ['repairs.view']],
      ['inventory', ['cost.view']],
      ['reports', ['reports.view']],
      ['settings', ['shop.settings', 'billing.manage']],
      ['other', ['future.thing']],
    ]);
  });

  it('names every permission of contracts 2.3 in plain words, and none it does not know', () => {
    for (const [module, actions] of Object.entries(ar.permissions)) {
      for (const action of Object.keys(actions)) expect(permissionMessage(`${module}.${action}`)).toBe(`permissions.${module}.${action}`);
    }
    expect(permissionMessage('future.thing')).toBeNull();
    expect(permissionMessage('pos')).toBeNull();
    expect(permissionMessage('pos.sell.extra')).toBeNull();
    expect(permissionMessage('toString.call')).toBeNull();
  });

  it('marks what a sensitive permission exposes', () => {
    expect(exposureOf('cost.view')).toBe('cost');
    expect(exposureOf('pos.discount')).toBe('discount');
    expect(exposureOf('returns.create')).toBe('refund');
    expect(exposureOf('billing.manage')).toBe('billing');
    expect(exposureOf('roles.manage')).toBe('team');
    expect(exposureOf('pos.sell')).toBeNull();
    expect(exposureOf('constructor')).toBeNull();
  });
});

describe('the role editor', () => {
  it('offers approval where a command asks for one, and a limit where it has a unit', () => {
    expect(modesOf(permission('pos.sell'))).toEqual(['allow']);
    expect(modesOf(returns)).toEqual(['allow', 'approval']);
    expect(modesOf(discount)).toEqual(['allow', 'upTo', 'approval']);
  });

  it('shows a limit in what is typed: a percentage, or riyals', () => {
    expect(limitText(500)).toBe('5');
    expect(limitText(1550)).toBe('15.5');
    expect(limitText(1505)).toBe('15.05');
    expect(limitText(50_000)).toBe('500');
    expect(limitText(12_345)).toBe('123.45');
  });

  it('reads a typed limit in hundredths, up to 100%', () => {
    expect(readLimit('15.5', 'bp')).toEqual({ limit: 1550 });
    expect(readLimit('١٥', 'bp')).toEqual({ limit: 1500 });
    expect(readLimit('100', 'bp')).toEqual({ limit: 10_000 });
    expect(readLimit('100.5', 'bp')).toEqual({ problem: 'tooHigh' });
    expect(readLimit('1,500', 'money')).toEqual({ limit: 150_000 });
    expect(readLimit('', 'money')).toEqual({ problem: 'required' });
    expect(readLimit('خمسة', 'bp')).toEqual({ problem: 'invalid' });
    expect(readLimit('5.555', 'bp')).toEqual({ problem: 'invalid' });
  });

  it('starts a copy from the built-in role’s grants, as the cashier’s are', () => {
    const cashier = [
      { key: 'pos.sell', mode: 'allow', limit: null },
      { key: 'pos.discount', mode: 'allow', limit: 500 },
      { key: 'shift.cash_move', mode: 'allow', limit: 50_000 },
      { key: 'returns.create', mode: 'approval', limit: null },
      // Never in a role: the owner's own, and keys this catalog does not have.
      { key: 'billing.manage', mode: 'allow', limit: null },
      { key: 'gone.away', mode: 'allow', limit: null },
    ];
    expect(draftOf('', cashier, CATALOG)).toEqual({
      name: '',
      grants: {
        'pos.sell': { mode: 'allow', limit: '' },
        'pos.discount': { mode: 'upTo', limit: '5' },
        'shift.cash_move': { mode: 'upTo', limit: '500' },
        'returns.create': { mode: 'approval', limit: '' },
      },
    });
  });

  it('reads the draft into the commands’ input, in the catalog’s order', () => {
    let draft = choose(draftOf(' مشرف مبيعات ', [], CATALOG), 'returns.create', true);
    draft = choose(draft, 'pos.sell', true);
    draft = choose(draft, 'pos.discount', true);
    draft = changeGrant(draft, 'pos.discount', { mode: 'upTo', limit: '10' });
    draft = changeGrant(draft, 'returns.create', { mode: 'approval' });
    draft = choose(draft, 'cost.view', true);
    draft = choose(draft, 'cost.view', false);
    expect(chosenCount(draft, CATALOG)).toBe(3);
    expect(readDraft(draft, CATALOG)).toEqual({
      ok: true,
      name: 'مشرف مبيعات',
      permissions: [
        { key: 'pos.sell', mode: 'allow' },
        { key: 'pos.discount', mode: 'allow', limit: 1000 },
        { key: 'returns.create', mode: 'approval' },
      ],
    });
  });

  it('asks for a name, and for every limit that does not read as one', () => {
    let draft = choose(draftOf('  ', [], CATALOG), 'pos.discount', true);
    draft = changeGrant(draft, 'pos.discount', { mode: 'upTo', limit: '' });
    draft = choose(draft, 'shift.cash_move', true);
    draft = changeGrant(draft, 'shift.cash_move', { mode: 'upTo', limit: 'كثير' });
    expect(readDraft(draft, CATALOG)).toEqual({
      ok: false,
      problems: { name: 'required', limits: { 'pos.discount': 'required', 'shift.cash_move': 'invalid' } },
    });
  });

  it('never sends the owner’s own permissions, nor a mode a permission cannot take', () => {
    let draft = choose(draftOf('دور', [], CATALOG), 'billing.manage', true);
    draft = choose(draft, 'pos.sell', true);
    draft = changeGrant(draft, 'pos.sell', { mode: 'approval' });
    expect(chosenCount(draft, CATALOG)).toBe(1);
    expect(readDraft(draft, CATALOG)).toEqual({ ok: true, name: 'دور', permissions: [{ key: 'pos.sell', mode: 'allow' }] });
  });
});
