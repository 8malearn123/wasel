import { describe, expect, it } from 'vitest';
import { readAccess } from '@/domain/access';
import { roleOf } from '@/domain/session';
import { fixtureAddons, fixtureSession, parseFixture } from '../dev/frame-fixtures';
import {
  fullscreenExitPath,
  moreLinks,
  screenState,
  sectionLanding,
  sidebarLinks,
  startPath,
  tabBarItems,
  tabLinks,
  type NavLink,
  type TabBarItem,
} from './nav';
import { screens } from './registry';

/** A member, as the frame sees them, from a fixture's query string (src/app/dev/frame-fixtures.ts). */
function member(query: string) {
  const fixture = parseFixture(query);
  if (fixture === null) throw new Error(`not a fixture: ${query}`);
  const session = fixtureSession(fixture);
  const access = readAccess(session.active, fixtureAddons(fixture));
  return { access, role: roleOf(session, access.isOwner) };
}

/** Links as `section` or `section+addon`, to read a menu at a glance. */
const names = (links: readonly NavLink[]) => links.map((link) => (link.plus === null ? link.screen.id : `${link.screen.id}+${link.plus}`));

const bar = (items: readonly TabBarItem[]) => items.map((item) => (item.kind === 'section' ? item.link.screen.id : item.kind));

function sidebar(query: string) {
  const { access } = member(query);
  const { sections, end } = sidebarLinks(access);
  return { sections: names(sections), end: names(end) };
}

describe('the sidebar', () => {
  it('shows the owner every section, «+» on the add-ons the shop does not have (ia.md rule 4)', () => {
    expect(sidebar('as=owner')).toEqual({
      sections: ['today', 'sell', 'sales', 'repairs', 'inventory', 'customers', 'reports', 'store+online_store'],
      end: ['addons', 'settings'],
    });
    expect(sidebar('as=owner&addons=none').sections).toContain('repairs+repairs');
    expect(sidebar('as=owner&addons=repairs,online_store').sections).toContain('store');
  });

  it('leads the owner’s «+» to the add-on’s page', () => {
    const { access } = member('as=owner&addons=none');
    const repairs = sidebarLinks(access).sections.find((link) => link.screen.id === 'repairs');
    expect(repairs?.to).toBe('/addons/repairs');
  });

  it('keeps an ended add-on’s section, its data readable, with the owner’s «+» to add it again', () => {
    const { access } = member('as=owner&addons=none&ended=repairs');
    const repairs = sidebarLinks(access).sections.find((link) => link.screen.id === 'repairs');
    expect(repairs).toMatchObject({ to: '/repairs/tickets', plus: 'repairs' });
    // The team keeps it too, without the «+».
    expect(sidebar('as=technician&addons=none&ended=repairs').sections).toContain('repairs');
  });

  it('hides from the team what the shop does not have (ia.md rule 4)', () => {
    expect(sidebar('as=manager&addons=none').sections).not.toContain('repairs');
    expect(sidebar('as=manager').sections).not.toContain('store');
    expect(sidebar('as=technician&addons=none').sections).toEqual(['today', 'inventory', 'customers']);
  });

  it('builds each role’s menu from its permissions', () => {
    expect(sidebar('as=manager')).toEqual({
      sections: ['today', 'sell', 'sales', 'repairs', 'inventory', 'customers', 'reports'],
      end: ['settings'],
    });
    expect(sidebar('as=cashier')).toEqual({
      sections: ['today', 'sell', 'sales', 'repairs', 'inventory', 'customers'],
      end: ['settings'],
    });
    expect(sidebar('as=technician')).toEqual({ sections: ['today', 'repairs', 'inventory', 'customers'], end: ['settings'] });
    expect(sidebar('as=accountant')).toEqual({
      sections: ['today', 'sales', 'inventory', 'customers', 'reports'],
      end: ['settings'],
    });
    expect(sidebar('as=custom')).toEqual({ sections: ['today', 'inventory'], end: ['settings'] });
  });

  it('never leads a member to a screen their permissions leave out', () => {
    for (const as of ['manager', 'cashier', 'technician', 'accountant', 'custom']) {
      const { access } = member(`as=${as}&addons=repairs,online_store,loyalty_marketing,accounting`);
      const { sections, end } = sidebarLinks(access);
      for (const link of [...sections, ...end]) {
        const screen = screens.find((candidate) => candidate.path === link.to);
        expect(screen, `${as} ${link.to}`).toBeDefined();
        if (screen) expect(screenState(screen, access).kind, `${as} ${link.to}`).not.toBe('forbidden');
      }
      expect(end.map((link) => link.screen.id), as).not.toContain('addons');
    }
  });
});

describe('a section’s tabs', () => {
  it('show the tabs a member may open, the owner’s «+» on those of an add-on', () => {
    expect(names(tabLinks('reports', member('as=owner').access))).toEqual([
      'reports.salesProfit',
      'reports.vat',
      'reports.inventoryValuation',
      'reports.shifts',
      'reports.finance+accounting',
    ]);
    expect(names(tabLinks('reports', member('as=accountant').access))).toEqual([
      'reports.salesProfit',
      'reports.vat',
      'reports.inventoryValuation',
      'reports.shifts',
    ]);
    expect(names(tabLinks('reports', member('as=accountant&addons=accounting').access))).toContain('reports.finance');
  });

  it('leave out what a role cannot see: a cashier’s inventory has no suppliers', () => {
    expect(names(tabLinks('inventory', member('as=cashier').access))).toEqual([
      'inventory.products',
      'inventory.devices',
      'inventory.receiving',
      'inventory.stocktake',
    ]);
  });

  it('show transfers with a second branch («فرع إضافي»)', () => {
    expect(names(tabLinks('inventory', member('as=owner').access))).toContain('inventory.transfers+extra_branch');
    expect(names(tabLinks('inventory', member('as=owner&branches=2').access))).toContain('inventory.transfers');
  });

  it('are not drawn for a single tab', () => {
    expect(tabLinks('today', member('as=owner').access)).toEqual([]);
  });
});

describe('the tab bar (ia.md, «الشريط السفلي»)', () => {
  const tabBar = (query: string) => {
    const { access, role } = member(query);
    return bar(tabBarItems(role, access));
  };

  it('is each role’s, «مسح» in the middle and «المزيد» at the end', () => {
    expect(tabBar('as=owner')).toEqual(['today', 'sell', 'scan', 'repairs', 'more']);
    expect(tabBar('as=manager')).toEqual(['today', 'sell', 'scan', 'repairs', 'more']);
    expect(tabBar('as=cashier')).toEqual(['sell', 'sales', 'scan', 'customers', 'more']);
    expect(tabBar('as=technician')).toEqual(['repairs', 'scan', 'inventory', 'more']);
  });

  it('has no «مسح» for the accountant', () => {
    expect(tabBar('as=accountant')).toEqual(['reports', 'sales', 'more']);
  });

  it('puts inventory in repairs’ place while the shop does not have repairs on', () => {
    expect(tabBar('as=owner&addons=none')).toEqual(['today', 'sell', 'scan', 'inventory', 'more']);
    expect(tabBar('as=owner&addons=none&ended=repairs')).toEqual(['today', 'sell', 'scan', 'inventory', 'more']);
  });

  it('drops a section the team does not have', () => {
    expect(tabBar('as=technician&addons=none')).toEqual(['scan', 'inventory', 'more']);
  });

  it('is built from a custom role’s first sections', () => {
    expect(tabBar('as=custom')).toEqual(['today', 'inventory', 'scan', 'more']);
  });
});

describe('«المزيد»', () => {
  it('lists the rest of the role’s sections, then add-ons for the owner, then settings', () => {
    const { access, role } = member('as=owner');
    const more = moreLinks(role, access);
    expect(names(more.sections)).toEqual(['sales', 'inventory', 'customers', 'reports', 'store+online_store']);
    expect(more.addons?.screen.id).toBe('addons');
    expect(more.settings?.screen.id).toBe('settings');
  });

  it('has no add-ons for the team', () => {
    const { access, role } = member('as=cashier');
    const more = moreLinks(role, access);
    expect(names(more.sections)).toEqual(['today', 'repairs', 'inventory']);
    expect(more.addons).toBeNull();
    expect(more.settings?.screen.id).toBe('settings');
  });
});

describe('where a member starts (ia.md, «يبدأ في»)', () => {
  const start = (query: string) => {
    const { access, role } = member(query);
    return startPath(role, access);
  };

  it('is each built-in role’s own screen', () => {
    expect(start('as=owner')).toBe('/today');
    expect(start('as=manager')).toBe('/today');
    expect(start('as=cashier')).toBe('/sell');
    expect(start('as=technician')).toBe('/repairs/board');
    expect(start('as=accountant')).toBe('/reports/sales');
  });

  it('is a custom role’s first section', () => {
    expect(start('as=custom')).toBe('/today');
  });

  it('moves on when the role’s own screen is not the shop’s', () => {
    expect(start('as=technician&addons=none')).toBe('/today');
    expect(start('as=technician&addons=none&ended=repairs')).toBe('/repairs/board');
  });

  it('holds in read-only mode', () => {
    expect(start('as=owner&shop=read_only')).toBe('/today');
    expect(start('as=cashier&shop=read_only')).toBe('/sell');
  });
});

describe('read-only mode', () => {
  it('keeps what the shop had, and the owner’s «+» on what it never had', () => {
    expect(sidebar('as=owner&shop=read_only')).toEqual({
      sections: ['today', 'sell', 'sales', 'repairs', 'inventory', 'customers', 'reports', 'store+online_store'],
      end: ['addons', 'settings'],
    });
    expect(sidebar('as=cashier&shop=read_only').sections).toEqual(['today', 'sell', 'sales', 'repairs', 'inventory', 'customers']);
  });
});

describe('a section’s own address', () => {
  it('leads to its first tab the member may open', () => {
    expect(sectionLanding('inventory', member('as=owner').access)).toBe('/inventory/products');
    expect(sectionLanding('sales', member('as=cashier').access)).toBe('/sales/invoices');
    expect(sectionLanding('settings', member('as=cashier').access)).toBe('/settings/printing');
  });

  it('leads the owner to an add-on’s screen, where its page offers it', () => {
    expect(sectionLanding('store', member('as=owner').access)).toBe('/store/storefront');
  });

  it('leads the team to a screen they may open, where its page says the shop does not have it', () => {
    // The cashier handles the store's orders (orders.view), in a shop without the store.
    expect(sectionLanding('store', member('as=cashier').access)).toBe('/store/orders');
  });

  it('is forbidden when the member may open none of it', () => {
    expect(sectionLanding('reports', member('as=cashier').access)).toBeNull();
    expect(sectionLanding('store', member('as=technician').access)).toBeNull();
  });
});

describe('full-screen selling’s way out', () => {
  it('leads to the role’s next section when selling was the first screen', () => {
    const exit = (query: string) => {
      const { access, role } = member(query);
      return fullscreenExitPath(role, access);
    };
    expect(exit('as=cashier')).toBe('/sales/invoices');
    expect(exit('as=owner')).toBe('/today');
  });
});
