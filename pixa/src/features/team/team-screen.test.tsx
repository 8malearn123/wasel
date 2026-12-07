import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RpcError } from '@/backend/rpc-error';
import { AppProviders } from '@/app/providers';
import { routes, toRouterBasename } from '@/app/router';
import { setLanguage } from '@/i18n';
import { bare } from '@/test/render';
import { startOn, type Answer, type TestAdapter } from '@/test/session';
import type { CatalogPermission, Role, RoleGrant } from './model';

// jsdom has no Worker for the demo's database: the frame runs on the fixtures, the roles on the answers here.
vi.mock('@/app/session-adapter', () => import('@/test/session'));

function renderAt(url: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url], basename: toRouterBasename('/v2/') });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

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

const CATALOG: readonly CatalogPermission[] = [
  permission('billing.manage', { owner_only: true }),
  permission('catalog.view'),
  permission('cost.view'),
  permission('pos.sell'),
  permission('pos.discount', { supports_limit: true, supports_approval: true, limit_unit: 'bp' }),
  permission('returns.create', { supports_approval: true }),
];

const allow = (key: string, limit: number | null = null): RoleGrant => ({ key, mode: 'allow', limit });

function builtIn(key: NonNullable<Role['key']>, name: string, permissions: readonly RoleGrant[]): Role {
  return { id: `role-${key}`, key, name, is_system: true, version: 1, member_count: 1, permissions };
}

const BUILT_IN: readonly Role[] = [
  builtIn('manager', 'مدير', [allow('catalog.view'), allow('cost.view'), allow('pos.sell'), allow('pos.discount'), allow('returns.create')]),
  builtIn('cashier', 'كاشير', [allow('pos.sell'), allow('pos.discount', 500), { key: 'returns.create', mode: 'approval', limit: null }]),
  builtIn('technician', 'فني', [allow('catalog.view')]),
  builtIn('accountant', 'محاسب', [allow('catalog.view'), allow('cost.view')]),
];

/** The shop's own, with two members in it. */
const SUPERVISOR: Role = {
  id: 'role-supervisor',
  key: null,
  name: 'مشرف مبيعات',
  is_system: false,
  version: 3,
  member_count: 2,
  permissions: [allow('pos.sell')],
};

/** The roles' endpoints, as the database would answer them, with `extra` instead where given. */
function teamOf(extra: Partial<Record<string, Answer>> = {}): Partial<Record<string, Answer>> {
  return {
    list_roles: () => ({ roles: [...BUILT_IN, SUPERVISOR] }),
    get_permission_catalog: () => ({ permissions: CATALOG }),
    ...extra,
  };
}

/** The params of the last call to an endpoint, as the port sent them. */
function lastCall(adapter: TestAdapter, name: string) {
  return adapter.calls.filter((call) => call.name === name).at(-1)?.params;
}

async function openTeam() {
  renderAt('/v2/settings/team');
  await screen.findByRole('heading', { level: 1, name: 'الفريق والأدوار' });
  return await screen.findByRole('region', { name: 'الأدوار' });
}

afterEach(async () => {
  await act(() => setLanguage('ar'));
  startOn();
  localStorage.clear();
});

describe('«الفريق والأدوار»', () => {
  it('shows the built-in roles read only, each with what it is for, the shop’s own with its actions, and no member made up', async () => {
    startOn({}, teamOf());
    const roles = await openTeam();
    await within(roles).findByRole('heading', { level: 4, name: 'كاشير' });

    const members = screen.getByRole('region', { name: 'الأعضاء' });
    expect(within(members).getByRole('heading', { level: 3, name: 'دعوة الأعضاء وقائمتهم قادمة' })).toBeDefined();
    expect(within(members).queryAllByRole('listitem')).toEqual([]);

    const builtInRoles = within(screen.getByRole('region', { name: 'الأدوار الجاهزة' })).getAllByRole('listitem');
    expect(builtInRoles.map((item) => item.getAttribute('data-role'))).toEqual(['manager', 'cashier', 'technician', 'accountant']);
    for (const item of builtInRoles) {
      expect(within(item).queryByRole('button', { name: /^(عدّل|احذف)/ })).toBeNull();
    }
    const cashier = builtInRoles[1];
    if (cashier === undefined) throw new Error('no cashier');
    expect(within(cashier).getByText(/^يبيع ويدير ورديته/)).toBeDefined();
    expect(within(cashier).getByText('3 صلاحيات')).toBeDefined();

    const own = within(screen.getByRole('region', { name: 'أدوار محلك' })).getByRole('listitem');
    expect(within(own).getByRole('heading', { level: 4, name: 'مشرف مبيعات' })).toBeDefined();
    expect(within(own).getByText('عضوان')).toBeDefined();
    expect(within(own).getByRole('button', { name: bare('عدّل «مشرف مبيعات»') })).toBeDefined();
    expect(within(own).getByRole('button', { name: bare('احذف «مشرف مبيعات»') })).toBeDefined();
  });

  it('shows a built-in role’s permissions by area: how each runs, and what a sensitive one exposes', async () => {
    startOn({}, teamOf());
    const roles = await openTeam();
    fireEvent.click(await within(roles).findByRole('button', { name: bare('اعرض صلاحيات «كاشير»') }));
    const sheet = await screen.findByRole('dialog', { name: bare('صلاحيات «كاشير»') });
    expect(within(sheet).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['البيع', 'المبيعات']);
    const discount = sheet.querySelector('li[data-permission="pos.discount"]');
    expect(bareText(discount)).toContain('الخصم على البيع');
    expect(bareText(discount)).toContain('بلا موافقة حتى 5%');
    expect(bareText(discount)).toContain('حساسة: تُنقص سعر البيع');
    expect(bareText(sheet.querySelector('li[data-permission="returns.create"]'))).toContain('بموافقة مدير');
    // Read only: its one action is the copy.
    expect(within(sheet).queryByRole('button', { name: /^(عدّل|احذف)/ })).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'انسخ إلى دور جديد' })).toBeDefined();
  });

  it('keeps a role members are in: the database’s refusal, said, with the question still open', async () => {
    const adapter = startOn(
      {},
      teamOf({
        delete_role: () => {
          throw new RpcError('role_in_use', 'P0001', { count: 2 }, false);
        },
      }),
    );
    const roles = await openTeam();
    fireEvent.click(await within(roles).findByRole('button', { name: bare('احذف «مشرف مبيعات»') }));
    const question = await screen.findByRole('alertdialog', { name: bare('احذف الدور «مشرف مبيعات»؟') });
    fireEvent.click(within(question).getByRole('button', { name: 'احذف الدور' }));

    expect(await screen.findByText(bare('الأعضاء المسند إليهم هذا الدور: 2.'))).toBeDefined();
    expect(screen.getByText('انقلهم إلى دور آخر أولًا.')).toBeDefined();
    expect(lastCall(adapter, 'delete_role')).toMatchObject({ role_id: 'role-supervisor' });
    expect(screen.getByRole('alertdialog', { name: bare('احذف الدور «مشرف مبيعات»؟') })).toBeDefined();
    // Still there, under the question.
    expect(roles.querySelector('li[data-role="custom"] h4')?.textContent).toBe('مشرف مبيعات');
  });

  it('asks for a name and a limit, then creates the role with its grants', async () => {
    let created: Role | null = null;
    const adapter = startOn(
      {},
      teamOf({
        list_roles: () => ({ roles: created === null ? [...BUILT_IN, SUPERVISOR] : [...BUILT_IN, created, SUPERVISOR] }),
        create_role: (params) => {
          created = { ...SUPERVISOR, id: 'role-new', name: typeof params.name === 'string' ? params.name : '', member_count: 0, permissions: [] };
          return { role_id: 'role-new' };
        },
      }),
    );
    const roles = await openTeam();
    fireEvent.click(await within(roles).findByRole('button', { name: 'أنشئ دورًا' }));
    const editor = await screen.findByRole('dialog', { name: 'دور جديد' });
    const create = within(editor).getByRole('button', { name: 'أنشئ دورًا' });
    const name = within(editor).getByRole('textbox', { name: 'اسم الدور' });

    // The owner's own are shown, locked.
    expect(within(editor).getByRole('checkbox', { name: 'الاشتراك والإضافات والدفع' }).getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(create);
    expect(await within(editor).findByText('اكتب اسم الدور.')).toBeDefined();
    expect(document.activeElement).toBe(name);

    fireEvent.change(name, { target: { value: 'أمين المخزن' } });
    fireEvent.click(within(editor).getByRole('checkbox', { name: 'الخصم على البيع' }));
    fireEvent.click(await within(editor).findByRole('radio', { name: 'حتى حد، وما فوقه بموافقة مدير' }));
    const limit = await within(editor).findByRole('textbox', { name: 'الحد بلا موافقة، نسبة مئوية' });
    fireEvent.click(create);
    expect(await within(editor).findByText('اكتب الحد.')).toBeDefined();
    expect(document.activeElement).toBe(limit);

    fireEvent.change(limit, { target: { value: '7.5' } });
    fireEvent.click(create);
    expect(await screen.findByText(bare('أُنشئ الدور «أمين المخزن»'))).toBeDefined();
    expect(lastCall(adapter, 'create_role')).toMatchObject({
      name: 'أمين المخزن',
      permissions: [{ key: 'pos.discount', mode: 'allow', limit: 750 }],
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'دور جديد' })).toBeNull());
    expect(await within(roles).findByRole('heading', { level: 4, name: 'أمين المخزن' })).toBeDefined();
  });

  it('starts a copy of a built-in role from its grants, and creates it as a role of its own', async () => {
    const adapter = startOn({}, teamOf({ create_role: () => ({ role_id: 'role-new' }) }));
    const roles = await openTeam();
    fireEvent.click(await within(roles).findByRole('button', { name: bare('انسخ «كاشير» إلى دور جديد') }));
    const editor = await screen.findByRole('dialog', { name: bare('دور جديد من «كاشير»') });
    expect(within(editor).getByText('3 صلاحيات مختارة')).toBeDefined();
    expect(within(editor).getByRole('textbox', { name: 'الحد بلا موافقة، نسبة مئوية' })).toHaveProperty('value', '5');

    fireEvent.change(within(editor).getByRole('textbox', { name: 'اسم الدور' }), { target: { value: 'كاشير أول' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'أنشئ دورًا' }));
    await screen.findByText(bare('أُنشئ الدور «كاشير أول»'));
    const sent = lastCall(adapter, 'create_role');
    expect(sent).toMatchObject({
      name: 'كاشير أول',
      permissions: [
        { key: 'pos.sell', mode: 'allow' },
        { key: 'pos.discount', mode: 'allow', limit: 500 },
        { key: 'returns.create', mode: 'approval' },
      ],
    });
    // A role of its own: nothing the owner unticked comes back from the built-in one.
    expect(sent).not.toHaveProperty('copy_from_role_id');
  });
});

/** An element's text, its bidi isolates left out. */
function bareText(element: Element | null): string {
  return [...(element?.textContent ?? '')].filter((char) => !'⁦⁧⁨⁩'.includes(char)).join('');
}
