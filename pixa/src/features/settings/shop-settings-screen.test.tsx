import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileStore, Json } from '@/backend';
import { RpcError } from '@/backend/rpc-error';
import { DEFAULT_FIXTURE, fixtureShop } from '@/app/dev/frame-fixtures';
import { AppProviders } from '@/app/providers';
import { routes, toRouterBasename } from '@/app/router';
import type { ShopProfile } from '@/domain/shop';
import { bare } from '@/test/render';
import { startOn, type Answer } from '@/test/session';

// jsdom has no Worker for the demo's database: the session runs on the fixtures.
vi.mock('@/app/session-adapter', () => import('@/test/session'));

const PROFILE = fixtureShop(DEFAULT_FIXTURE).profile;

async function openSettings() {
  const router = createMemoryRouter(routes, { initialEntries: ['/v2/settings/shop'], basename: toRouterBasename('/v2/') });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  await screen.findByRole('heading', { level: 1, name: 'المحل' });
  return screen.findByRole<HTMLInputElement>('textbox', { name: 'اسم المحل' });
}

function field(name: string): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name });
}

function type(name: string, value: string) {
  fireEvent.change(field(name), { target: { value } });
}

/** The profile as the database answers it after saving `params` over it. */
function saved(params: Record<string, Json>, version: number): { shop: ShopProfile; version: number } {
  const fields = ['trade_name', 'legal_name', 'vat_registered', 'vat_number', 'cr_number', 'address'];
  const changes = Object.fromEntries(fields.filter((key) => key in params).map((key) => [key, params[key]])) as Partial<ShopProfile>;
  const logo = 'logo_attachment_id' in params ? { logo_url: params.logo_attachment_id === null ? null : `${PROFILE.id}/logo/saved.png` } : {};
  return { shop: { ...PROFILE, ...changes, ...logo, version }, version };
}

/** The demo's FileStore, in memory. */
function memoryFiles(): FileStore & { kept: Map<string, Blob> } {
  const kept = new Map<string, Blob>();
  return {
    kept,
    put: (path, file) => {
      kept.set(path, file);
      return Promise.resolve();
    },
    get: (path) => Promise.resolve(kept.get(path) ?? null),
  };
}

afterEach(() => {
  startOn();
});

describe('«الإعدادات ← المحل»', () => {
  it('opens the shop’s profile as the database has it', async () => {
    startOn();
    expect((await openSettings()).value).toBe('النخبة للجوالات');
    expect(field('الاسم النظامي').value).toBe('مؤسسة النخبة للاتصالات');
    expect(screen.getByRole('checkbox', { name: 'المحل مسجّل في ضريبة القيمة المضافة' }).getAttribute('aria-checked')).toBe('true');
    expect(field('الرقم الضريبي').value).toBe('310123456700003');
    expect(field('السجل التجاري').value).toBe('1010123456');
    expect(field('رقم المبنى').value).not.toBe('');
    // The fixtures keep no files: no logo to choose.
    expect(document.querySelector('[data-slot="logo-field"]')).toBeNull();
  });

  it('checks what the database would before sending, and puts it under each field', async () => {
    const adapter = startOn();
    await openSettings();
    type('اسم المحل', '   ');
    type('الرقم الضريبي', '31012345670000');
    type('الرمز البريدي', '١٢٣');
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));

    expect(await screen.findByText(bare('اكتب اسم المحل.'))).toBeDefined();
    expect(screen.getByText('الرقم الضريبي 15 رقمًا، يبدأ بـ3 وينتهي بـ3.')).toBeDefined();
    expect(screen.getByText('الرمز البريدي 5 أرقام.')).toBeDefined();
    expect(field('اسم المحل').getAttribute('aria-invalid')).toBe('true');
    // The first one has the focus, and nothing was sent.
    await waitFor(() => expect(document.activeElement).toBe(field('اسم المحل')));
    expect(adapter.calls.map((call) => call.name)).not.toContain('update_shop_profile');
  });

  it('asks for the VAT number only while the shop is registered', async () => {
    startOn();
    await openSettings();
    fireEvent.click(screen.getByRole('checkbox', { name: 'المحل مسجّل في ضريبة القيمة المضافة' }));
    expect(screen.queryByRole('textbox', { name: 'الرقم الضريبي' })).toBeNull();
  });

  it('saves the form as typed, as the database keeps it, and says «حُفظ»', async () => {
    const update = vi.fn<Answer>((params) => saved(params, Number(params.version) + 1));
    const adapter = startOn({}, { update_shop_profile: update });
    await openSettings();
    type('اسم المحل', '  النخبة للاتصالات ');
    type('السجل التجاري', '١٠١٠١٢٣٤٥٦');
    type('الاسم النظامي', '');
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));

    expect(await screen.findByText('حُفظ')).toBeDefined();
    expect(update.mock.calls[0]?.[0]).toMatchObject({
      version: 1,
      trade_name: 'النخبة للاتصالات',
      legal_name: null,
      vat_registered: true,
      vat_number: '310123456700003',
      cr_number: '1010123456',
      address: PROFILE.address as Json,
    });
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('logo_attachment_id');
    expect(field('اسم المحل').value).toBe('النخبة للاتصالات');

    // The next save asks for the version the last one made.
    type('اسم المحل', 'النخبة');
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]?.[0]).toMatchObject({ version: 2, trade_name: 'النخبة' });
    expect(adapter.calls.filter((call) => call.name === 'update_shop_profile')).toHaveLength(2);
  });

  it('puts the database’s refusal under the field it names', async () => {
    startOn(
      {},
      {
        update_shop_profile: () => {
          throw new RpcError('national_address_invalid', 'P0001', { field: 'address.postal_code' }, false);
        },
      },
    );
    await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
    expect(await screen.findByText('الرمز البريدي 5 أرقام.')).toBeDefined();
    expect(field('الرمز البريدي').getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(field('الرمز البريدي')));
  });

  it('says in plain words what names no field', async () => {
    startOn(
      {},
      {
        update_shop_profile: () => {
          throw new RpcError('version_conflict', 'P0001', { entity: 'shop', version: 2 }, false);
        },
      },
    );
    await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
    expect(await screen.findByText('عدّل شخص آخر هذا السجل قبلك.')).toBeDefined();
    expect(screen.getByText('حدّث الصفحة وأعد التعديل.')).toBeDefined();
  });

  it('holds the form in read-only mode', async () => {
    startOn({ shop: 'read_only' });
    await openSettings();
    expect(field('اسم المحل').closest('fieldset')?.disabled).toBe(true);
    const save = screen.getByRole('button', { name: 'احفظ' });
    expect(save.getAttribute('aria-disabled')).toBe('true');
    expect(save.getAttribute('aria-describedby')).not.toBeNull();
  });

  describe('the logo', () => {
    function withFiles(answers: Partial<Record<string, Answer>>) {
      const files = memoryFiles();
      Object.assign(startOn({}, answers), { files });
      return files;
    }

    function choose(file: File) {
      const input = document.querySelector<HTMLInputElement>('[data-slot="logo-input"]');
      if (input === null) throw new Error('no logo input');
      fireEvent.change(input, { target: { files: [file] } });
    }

    it('keeps the picture, records it, then sets it on the shop', async () => {
      const attach = vi.fn<Answer>(() => ({ attachment_id: 'attachment-1' }));
      const update = vi.fn<Answer>((params) => saved(params, 2));
      const files = withFiles({ create_attachment: attach, update_shop_profile: update });
      await openSettings();
      const logo = within(document.querySelector<HTMLElement>('[data-slot="logo-field"]') ?? document.body);
      expect(logo.getByText('لا شعار بعد')).toBeDefined();
      expect(logo.getByText(/في الديمو تبقى الصورة في هذا المتصفح/)).toBeDefined();

      choose(new File(['abc'], 'logo.png', { type: 'image/png' }));
      expect(await logo.findByRole('img', { name: bare('شعار النخبة للجوالات') })).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
      expect(await screen.findByText('حُفظ')).toBeDefined();

      const sha = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
      const path = `${PROFILE.id}/logo/${sha}.png`;
      expect([...files.kept.keys()]).toEqual([path]);
      expect(attach.mock.calls[0]?.[0]).toMatchObject({
        kind: 'logo',
        entity_type: 'shop',
        entity_id: PROFILE.id,
        storage_path: path,
        sha256: sha,
        mime: 'image/png',
        bytes: 3,
      });
      expect(update.mock.calls[0]?.[0]).toMatchObject({ logo_attachment_id: 'attachment-1' });
    });

    it('records the picture once, when the database refuses the first save', async () => {
      const attach = vi.fn<Answer>(() => ({ attachment_id: 'attachment-1' }));
      const update = vi.fn<Answer>((params) => {
        if (update.mock.calls.length === 1) throw new RpcError('cr_number_invalid', 'P0001', { field: 'cr_number' }, false);
        return saved(params, 2);
      });
      withFiles({ create_attachment: attach, update_shop_profile: update });
      await openSettings();
      choose(new File(['abc'], 'logo.png', { type: 'image/png' }));
      await screen.findByRole('img', { name: bare('شعار النخبة للجوالات') });
      fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
      expect(await screen.findByText('السجل التجاري 10 أرقام.')).toBeDefined();

      fireEvent.click(screen.getByRole('button', { name: 'احفظ' }));
      expect(await screen.findByText('حُفظ')).toBeDefined();
      expect(attach).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[1]?.[0]).toMatchObject({ logo_attachment_id: 'attachment-1' });
    });

    it('refuses what is not a picture for a receipt, or too big', async () => {
      const files = withFiles({});
      await openSettings();
      choose(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }));
      expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'اختر صورة PNG أو JPG أو WebP.');
      choose(new File([new Uint8Array(1024 * 1024 + 1)], 'logo.png', { type: 'image/png' }));
      expect(await screen.findByText('الصورة أكبر من 1 ميغابايت. اختر أصغر منها.')).toBeDefined();
      expect(files.kept.size).toBe(0);
    });
  });
});
