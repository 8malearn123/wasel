import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveSession, AddonListing, FeatureState, SessionPermission, ShopMode } from '@/domain/access';
import { renderWithDesign } from '@/test/render';
import { Button } from '../button';
import { useAccess } from './access-context';
import { AccessProvider, type AccessProviderProps } from './access-provider';
import { AddonGate } from './addon-gate';
import { PermissionGate } from './permission-gate';
import { ReadOnlyNotice } from './read-only-notice';

const allow = (key: string, limit: number | null = null): SessionPermission => ({ key, mode: 'allow', limit });

const owner: SessionPermission[] = ['billing.manage', 'pos.sell', 'cost.view', 'repairs.intake', 'repairs.deliver'].map((key) =>
  allow(key),
);
const cashier: SessionPermission[] = [
  allow('pos.sell'),
  allow('repairs.intake'),
  allow('repairs.deliver'),
  { key: 'returns.create', mode: 'approval', limit: null },
];

interface ShopState {
  permissions?: SessionPermission[];
  repairs?: FeatureState;
  mode?: ShopMode;
}

function session({ permissions = owner, repairs = 'active', mode = 'full' }: ShopState = {}): ActiveSession {
  const live = mode === 'full';
  const has = (state: FeatureState) => live && ['trialing', 'active', 'past_due'].includes(state);
  return {
    shop_id: 'shop-1',
    member_id: 'member-1',
    role_id: 'role-1',
    perm_version: 1,
    permissions,
    features: [
      { key: 'pos', entitled: live, addon_key: null, state: 'base' },
      { key: 'returns', entitled: live, addon_key: null, state: 'base' },
      { key: 'repairs', entitled: has(repairs), addon_key: 'repairs', state: repairs },
      { key: 'accounting', entitled: false, addon_key: 'accounting', state: 'none' },
    ],
    shop_mode: mode,
    trial_ends_at: null,
    grace_ends_at: null,
    branches: [],
  };
}

const listing = (key: string, price: number | null): AddonListing => ({
  key,
  type: 'toggle',
  features: [key],
  price_monthly: price,
  // As api.list_addons totals it: these tests do not read it.
  price_monthly_with_vat: price === null ? null : 5635,
  effective_status: null,
  quantity: 0,
  trial_ends_at: null,
  current_period_end: null,
  cancel_at_period_end: false,
  trial_used: true,
  usage_hint: null,
});

/** What list_addons returns: prices for the owner, null for the team (contracts M0). */
const pricedAddons = [listing('repairs', 4900), listing('accounting', 4900)];
const teamAddons = [listing('repairs', null), listing('accounting', null)];

function renderIn(state: ShopState, ui: React.ReactNode, provider: Partial<AccessProviderProps> = {}) {
  const addons = state.permissions === cashier ? teamAddons : pricedAddons;
  return renderWithDesign(
    <AccessProvider session={session(state)} addons={addons} {...provider}>
      {ui}
    </AccessProvider>,
    { url: '/' },
  );
}

const repairsBoard = <p>لوحة الصيانة</p>;

describe('AddonGate', () => {
  it('shows what the shop has', () => {
    renderIn({}, <AddonGate feature="repairs">{repairsBoard}</AddonGate>);
    expect(screen.getByText('لوحة الصيانة')).toBeDefined();
  });

  it('offers the owner the add-on: its name, what it opens, its price, and «أضف» to its page', () => {
    renderIn({ repairs: 'none' }, <AddonGate feature="repairs">{repairsBoard}</AddonGate>);
    expect(screen.queryByText('لوحة الصيانة')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'الصيانة' })).toBeDefined();
    expect(screen.getByText('التذاكر، وموافقة العميل، والعربون، والقطع، ولوحة الفني، والضمان.')).toBeDefined();
    expect(screen.getByText('شهريًا، قبل الضريبة').textContent).toBe('49ريالشهريًا، قبل الضريبة');
    const add = screen.getByRole('link', { name: 'أضف الصيانة' });
    expect(add.textContent).toBe('أضف');
    expect(add.getAttribute('href')).toBe('/addons/repairs');
  });

  it('tells the team the feature is not on, with no prices', () => {
    renderIn({ permissions: cashier, repairs: 'none' }, <AddonGate feature="repairs">{repairsBoard}</AddonGate>);
    expect(screen.getByRole('heading', { name: 'هذه الميزة غير مفعّلة في محلك' })).toBeDefined();
    expect(screen.getByText('اطلب من المالك تفعيلها.')).toBeDefined();
    expect(screen.queryByText(/شهريًا/)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps an ended add-on’s data on screen, under a notice', () => {
    renderIn({ repairs: 'lapsed' }, <AddonGate feature="repairs">{repairsBoard}</AddonGate>);
    expect(screen.getByText('انتهت إضافة «الصيانة»، وبياناتها باقية للقراءة.')).toBeDefined();
    expect(screen.getByText('لوحة الصيانة')).toBeDefined();
    expect(screen.getByRole('link', { name: 'أضف الصيانة' })).toBeDefined();
  });

  it('in read-only mode, shows what the shop had and says why the rest is shut', () => {
    renderIn({ mode: 'read_only' }, <AddonGate feature="repairs">{repairsBoard}</AddonGate>);
    expect(screen.getByText('لوحة الصيانة')).toBeDefined();
  });

  it('in read-only mode, tells the owner an add-on they never had is added after paying', () => {
    const { unmount } = renderIn({ mode: 'read_only' }, <AddonGate feature="accounting">{repairsBoard}</AddonGate>);
    expect(screen.getByRole('heading', { name: 'المحاسبة' })).toBeDefined();
    expect(screen.getByText(/تُضاف بعد دفع الاشتراك\.$/)).toBeDefined();
    expect(screen.queryByText(/شهريًا/)).toBeNull();
    expect(screen.getByRole('link', { name: 'ادفع الاشتراك' }).getAttribute('href')).toBe('/settings/subscription');
    unmount();
    renderIn({ permissions: cashier, mode: 'read_only' }, <AddonGate feature="accounting">{repairsBoard}</AddonGate>);
    expect(screen.getByRole('heading', { name: 'هذه الميزة غير مفعّلة في محلك' })).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('takes the links the frame gives it', () => {
    renderIn({ repairs: 'none' }, <AddonGate feature="repairs">{repairsBoard}</AddonGate>, {
      addonHref: (key) => `/addons?open=${key}`,
    });
    expect(screen.getByRole('link', { name: 'أضف الصيانة' }).getAttribute('href')).toBe('/addons?open=repairs');
  });
});

describe('PermissionGate', () => {
  const sell = (onClick = () => undefined) => (
    <PermissionGate permission="pos.sell" command="complete_sale" feature="pos">
      {(held, grant) => (
        <Button variant="primary" onClick={onClick} {...held}>
          {grant.approval ? 'ابدأ البيع بموافقة' : 'ابدأ البيع'}
        </Button>
      )}
    </PermissionGate>
  );

  it('hides what the member may not do', () => {
    renderIn({ permissions: cashier }, <PermissionGate permission="cost.view">التكلفة 3,100</PermissionGate>);
    expect(screen.queryByText('التكلفة 3,100')).toBeNull();
  });

  it('shows a fallback instead, when given one', () => {
    renderIn(
      { permissions: cashier },
      <PermissionGate permission="cost.view" fallback="—">
        التكلفة 3,100
      </PermissionGate>,
    );
    expect(screen.getByText('—')).toBeDefined();
  });

  it('lets the action run when the member and the shop may', () => {
    const onClick = vi.fn();
    renderIn({ permissions: cashier }, sell(onClick));
    const button = screen.getByRole('button', { name: 'ابدأ البيع' });
    expect(button.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('tells the action it will ask for a manager’s approval', () => {
    renderIn(
      { permissions: cashier },
      <PermissionGate permission="returns.create" command="create_return" feature="returns">
        {(held, grant) => <Button {...held}>{grant.approval ? 'أرجع بموافقة مدير' : 'أرجع'}</Button>}
      </PermissionGate>,
    );
    expect(screen.getByRole('button', { name: 'أرجع بموافقة مدير' })).toBeDefined();
  });

  it('holds the action in read-only mode: disabled, with a short reason', () => {
    const onClick = vi.fn();
    renderIn({ mode: 'read_only' }, sell(onClick));
    const button = screen.getByRole('button', { name: 'ابدأ البيع' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    const reason = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe('متوقف في وضع القراءة');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    // The way to pay is the notice's, once per screen.
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('gives the owner «أضف» under an action its add-on holds', () => {
    renderIn(
      { repairs: 'none' },
      <PermissionGate permission="repairs.intake" command="create_repair_ticket" feature="repairs">
        {(held) => <Button {...held}>استلم جهازًا</Button>}
      </PermissionGate>,
    );
    const button = screen.getByRole('button', { name: 'استلم جهازًا' });
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'يحتاج إضافة «الصيانة»',
    );
    expect(screen.getByRole('link', { name: 'أضف الصيانة' })).toBeDefined();
  });

  it('tells the team the feature is not on, with no way to add it', () => {
    renderIn(
      { permissions: cashier, repairs: 'none' },
      <PermissionGate permission="repairs.intake" command="create_repair_ticket" feature="repairs">
        {(held) => <Button {...held}>استلم جهازًا</Button>}
      </PermissionGate>,
    );
    expect(screen.getByText('هذه الميزة غير مفعّلة في محلك')).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps what the shop owes its customers running in read-only mode (D17)', () => {
    renderIn(
      { permissions: cashier, mode: 'read_only' },
      <PermissionGate permission="repairs.deliver" command="deliver_repair" feature="repairs">
        {(held) => <Button {...held}>سلّم الجهاز</Button>}
      </PermissionGate>,
    );
    expect(screen.getByRole('button', { name: 'سلّم الجهاز' }).getAttribute('aria-disabled')).toBeNull();
  });

  it('holds an ended add-on’s commands, but for its wind-down ones', () => {
    renderIn(
      { repairs: 'lapsed' },
      <>
        <PermissionGate permission="repairs.intake" command="create_repair_ticket" feature="repairs">
          {(held) => <Button {...held}>استلم جهازًا</Button>}
        </PermissionGate>
        <PermissionGate permission="repairs.deliver" command="deliver_repair" feature="repairs">
          {(held) => <Button {...held}>سلّم الجهاز</Button>}
        </PermissionGate>
      </>,
    );
    expect(screen.getByRole('button', { name: 'استلم جهازًا' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('يحتاج إضافة «الصيانة»')).toBeDefined();
    expect(screen.getByRole('link', { name: 'أضف الصيانة' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'سلّم الجهاز' }).getAttribute('aria-disabled')).toBeNull();
  });

  it('leaves «أضف» to the AddonGate above that already offers it', () => {
    renderIn(
      { repairs: 'lapsed' },
      <AddonGate feature="repairs">
        <PermissionGate permission="repairs.intake" command="create_repair_ticket" feature="repairs">
          {(held) => <Button {...held}>استلم جهازًا</Button>}
        </PermissionGate>
      </AddonGate>,
    );
    expect(screen.getByText('يحتاج إضافة «الصيانة»')).toBeDefined();
    expect(screen.getAllByRole('link', { name: 'أضف الصيانة' })).toHaveLength(1);
  });
});

describe('ReadOnlyNotice', () => {
  it('says nothing in full mode', () => {
    const { container } = renderIn({}, <ReadOnlyNotice />);
    expect(container.querySelector('[data-slot="read-only-notice"]')).toBeNull();
  });

  it('tells the owner why, and the way to pay', () => {
    renderIn({ mode: 'read_only' }, <ReadOnlyNotice />);
    expect(screen.getByText('المحل في وضع القراءة لأن الاشتراك متوقف')).toBeDefined();
    expect(screen.getByText('ادفع من «الاشتراك»، فيعود كل شيء فورًا.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'ادفع الاشتراك' }).getAttribute('href')).toBe('/settings/subscription');
  });

  it('tells the team who can pay, with no link', () => {
    renderIn({ permissions: cashier, mode: 'read_only' }, <ReadOnlyNotice />);
    expect(screen.getByText('يستطيع المالك الدفع من «الاشتراك»، فيعود كل شيء فورًا.')).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('useAccess', () => {
  it('answers for the menu and the screens', () => {
    function Menu() {
      const access = useAccess();
      return <p>{[access.isOwner && 'المالك', access.can('pos.sell') && 'البيع', access.entitled('repairs') && 'الصيانة'].filter(Boolean).join('، ')}</p>;
    }
    renderIn({ permissions: cashier, repairs: 'trialing' }, <Menu />);
    expect(screen.getByText('البيع، الصيانة')).toBeDefined();
  });

  it('asks for its provider', () => {
    function Lost() {
      useAccess();
      return null;
    }
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Lost />)).toThrow('<AccessProvider');
    vi.restoreAllMocks();
  });
});
