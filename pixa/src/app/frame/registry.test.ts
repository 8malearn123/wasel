import type { RouteObject } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ADDON_KEYS } from '@/domain/access';
import { ar } from '@/i18n/catalogs/ar';
import { en } from '@/i18n/catalogs/en';
// The screen map itself, as text (Vite's ?raw), to hold the registry to it.
import iaMarkdown from '../../../../docs/design/ia.md?raw';
import { frameRoute } from './routes';
import { SECTIONS, screens, sectionScreen, sectionTabs } from './registry';

/** The string at a dotted key of a catalog, or undefined. */
function lookup(catalog: object, key: string): unknown {
  let node: unknown = catalog;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

/**
 * docs/design/ia.md's screens, by the registry's ids: each section's «ما فيه»,
 * the add-ons and settings lists, and the pages outside the menu.
 */
const IA_SCREENS = {
  today: ['today'],
  sell: ['sell', 'sell.parked', 'sell.shift'],
  sales: ['sales', 'sales.invoices', 'sales.returns', 'sales.storeOrders', 'sales.repairInvoices', 'sales.document'],
  repairs: ['repairs', 'repairs.tickets', 'repairs.board', 'repairs.warranties', 'repairs.ticket'],
  inventory: [
    'inventory',
    'inventory.products',
    'inventory.devices',
    'inventory.receiving',
    'inventory.stocktake',
    'inventory.suppliers',
    'inventory.purchaseOrders',
    'inventory.transfers',
    'inventory.unit',
    'inventory.product',
    'inventory.receipt',
  ],
  customers: ['customers', 'customers.loyalty', 'customers.campaigns', 'customers.customer'],
  reports: ['reports', 'reports.salesProfit', 'reports.vat', 'reports.inventoryValuation', 'reports.shifts', 'reports.finance'],
  store: ['store', 'store.storefront', 'store.orders', 'store.shipping'],
  addons: ['addons', 'addons.bill', 'addons.addon'],
  settings: [
    'settings',
    'settings.shop',
    'settings.branches',
    'settings.team',
    'settings.subscription',
    'settings.printing',
    'settings.receipt',
  ],
} as const;


describe('the screen registry', () => {
  it('names each screen once, at one path', () => {
    const ids = screens.map((screen) => screen.id);
    const paths = screens.map((screen) => screen.path);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('has every screen of docs/design/ia.md, and nothing else', () => {
    expect(screens.map((screen) => screen.id).sort()).toEqual(Object.values(IA_SCREENS).flat().sort());
    for (const [section, ids] of Object.entries(IA_SCREENS)) {
      for (const id of ids) expect(screens.find((screen) => screen.id === id)?.section).toBe(section);
    }
  });

  it('has every path docs/design/ia.md names', () => {
    // Every path in backticks but /v2 itself, which all of them are under.
    const documented = [...iaMarkdown.matchAll(/`(\/[a-z/:-]+)`/g)].map((match) => match[1]).filter((path) => path !== '/v2');
    expect(documented.length).toBeGreaterThan(10);
    const paths = new Set(screens.map((screen) => screen.path));
    for (const path of documented) expect(paths, `ia.md's ${path}`).toContain(path);
  });

  it('keeps ia.md’s order of sections, then add-ons and settings', () => {
    expect(SECTIONS).toEqual(['today', 'sell', 'sales', 'repairs', 'inventory', 'customers', 'reports', 'store', 'addons', 'settings']);
    const sectionOrder = screens.filter((screen) => screen.kind === 'section').map((screen) => screen.section);
    expect(sectionOrder).toEqual([...SECTIONS]);
  });

  it('puts every screen under its section’s path, one level deep at most (ia.md rule 1)', () => {
    for (const screen of screens) {
      const base = sectionScreen(screen.section).path;
      if (screen.kind === 'section') expect(screen.path).toBe(base);
      else expect(screen.path.startsWith(`${base}/`), screen.id).toBe(true);
    }
    for (const section of SECTIONS) {
      // A section that leads on has somewhere to lead to.
      if (sectionScreen(section).index === 'first-tab') expect(sectionTabs(section).length, section).toBeGreaterThan(0);
    }
  });

  it('has each screen’s names in both catalogs', () => {
    for (const screen of screens) {
      for (const key of [screen.title, screen.shortTitle].filter((key) => key !== undefined)) {
        expect(typeof lookup(ar, key), `ar ${key}`).toBe('string');
        expect(typeof lookup(en, key), `en ${key}`).toBe('string');
      }
    }
    // An add-on's page takes the add-on's name.
    const addonPage = screens.find((screen) => screen.id === 'addons.addon');
    for (const key of ADDON_KEYS) {
      const title = addonPage?.paramTitle?.({ addon: key });
      expect(title).toBe(`addons.${key}`);
      expect(typeof lookup(ar, title ?? '')).toBe('string');
      expect(typeof lookup(en, title ?? '')).toBe('string');
    }
    expect(addonPage?.paramTitle?.({ addon: 'nothing' })).toBeNull();
  });

  it('starts each built-in role at one screen (ia.md, «يبدأ في»)', () => {
    const starts = screens.flatMap((screen) => (screen.startFor ?? []).map((role) => [role, screen.id] as const));
    expect(Object.fromEntries(starts)).toEqual({
      owner: 'today',
      manager: 'today',
      cashier: 'sell',
      technician: 'repairs.board',
      accountant: 'reports',
    });
  });

  it('sells full screen, and nothing else (ia.md rule 6)', () => {
    expect(screens.filter((screen) => screen.layout === 'fullscreen').map((screen) => screen.section)).toEqual(['sell', 'sell', 'sell']);
  });
});

describe('the routes made from it', () => {
  const children = frameRoute.children ?? [];

  it('have one route per screen, the start and the not-found page', () => {
    const paths = children.map((route: RouteObject) => (route.index ? '(index)' : route.path));
    expect(paths).toEqual(['(index)', ...screens.map((screen) => screen.path.slice(1)), '*']);
  });

  it('load every screen lazily, apart from a section that leads on', () => {
    for (const [index, screen] of screens.entries()) {
      const route = children[index + 1];
      expect(route?.handle).toEqual({ screen: screen.id });
      if (screen.index === 'first-tab') expect(route?.Component, screen.id).toBeDefined();
      else expect(typeof route?.lazy, screen.id).toBe('function');
    }
  });
});
