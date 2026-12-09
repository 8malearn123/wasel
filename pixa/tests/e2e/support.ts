import AxeBuilder from '@axe-core/playwright';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { DEMO_DB, DEMO_PERSONAS, type DemoPersona } from '../../src/backend/adapters/pglite/demo-db.generated';
import { channelName, type Broadcast, type OpenInfo, type Request } from '../../src/backend/adapters/pglite/protocol';
import type { Session } from '../../src/backend/adapters/pglite/rpc';
import type { Json } from '../../src/backend/rpc-error';

export const GALLERY = '/v2/dev/ui';

/**
 * The frame opens on the demo (src/app/session-root.tsx). Every test has a
 * new browser context, so its first opening is cold: the engine and the
 * snapshot from the local server, seconds in CI. The opening after a reload
 * reads this browser's copy (IndexedDB) instead.
 */
export const OPENING = { timeout: 60_000 };

/*
 * The demo adapter's own (src/backend/adapters/pglite/client.ts:
 * personaStorageKey, personaSession). Not imported: client.ts brings the
 * port, and with it the app's React, into the tests' Node typecheck.
 */
const PERSONA_KEY = `${DEMO_DB.name}:persona`;
const sessionOf = (persona: DemoPersona): Session => ({
  role: 'authenticated',
  claims: { sub: DEMO_PERSONAS[persona], role: 'authenticated', user_metadata: {} },
});

/**
 * From the context's next page on, the demo acts as `persona`, as if chosen
 * in its toolbar: the demo keeps it for the browser (localStorage, D31).
 * Only where none is kept yet, so a switch during the test outlives its reloads.
 */
export async function actAs(context: BrowserContext, persona: DemoPersona) {
  await context.addInitScript(
    ([key, value]) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    },
    [PERSONA_KEY, persona] as const,
  );
}

/**
 * A sentence as t() writes it, its values set apart by Unicode's isolates
 * (src/i18n/bidi.ts): `said('باقي 11 يومًا')` matches «باقي ⁨11⁩ يومًا».
 */
export function said(text: string): RegExp {
  const between = '[\\u2066-\\u2069]*';
  return new RegExp([...text].map((char) => char.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join(between), 'u');
}

/** The demo's toolbar (src/app/demo/demo-bar.tsx), above every screen. */
export function demoToolbar(page: Page): Locator {
  return page.getByRole('region', { name: 'أدوات الديمو' });
}

/** Sends a request to the demo's database on the open page, as its tabs do (protocol.ts), and returns the answer. */
async function askDemo<T>(page: Page, request: Request): Promise<T> {
  const answer: unknown = await page.evaluate(
    async ({ channel, sent }) => {
      const request = JSON.parse(sent) as { id: string };
      const bc = new BroadcastChannel(channel);
      try {
        return await new Promise<unknown>((resolve, reject) => {
          bc.onmessage = (event: MessageEvent<Broadcast>) => {
            const message = event.data;
            if (message.t !== 'ret' || message.id !== request.id) return;
            if (message.ok) resolve(message.value);
            else reject(new Error(`${message.error.key}: ${JSON.stringify(message.error.details)}`));
          };
          bc.postMessage(request);
        });
      } finally {
        bc.close();
      }
    },
    // As text: the page gets it as sent, and its type stays out of evaluate's.
    { channel: channelName(DEMO_DB.name), sent: JSON.stringify(request) },
  );
  return answer as T;
}

/**
 * Runs one of the demo's tools (db/pglite/demo.sql: demo_toggle_addon,
 * demo_set_clock…) on the open demo, as `as`, the way another tab would:
 * the page sees the change and refetches what it shows. The tests' way to
 * put the shop in a state its toolbar does not reach (an add-on that ended),
 * or that the test is not about.
 */
export async function runDemoTool(page: Page, name: string, params: Record<string, Json>, as: DemoPersona = 'owner') {
  return await askDemo<{ data: Json }>(page, {
    t: 'call',
    id: crypto.randomUUID(),
    name,
    params: { idempotency_key: crypto.randomUUID(), ...params },
    session: sessionOf(as),
  });
}

/**
 * Asks the open demo's database a query (a read: no idempotency key) as
 * `as`, to check what the database itself answers a persona, whatever the
 * screens show. A shop's query needs its `shop_id` (contracts 1.2).
 */
export async function queryDemo(page: Page, name: string, params: Record<string, Json>, as: DemoPersona = 'owner') {
  return await askDemo<{ data: Json }>(page, { t: 'call', id: crypto.randomUUID(), name, params, session: sessionOf(as) });
}

/** A query's data (queryDemo), as the caller knows it is shaped. A branch's own needs its `branch_id` too (`demoScope`). */
export async function readDemo<T>(page: Page, name: string, params: Record<string, Json>, as: DemoPersona = 'owner'): Promise<T> {
  return (await queryDemo(page, name, params, as)).data as T;
}

/** The demo shop's id and a branch's (B01, «فرع العليا», by default), as `as` sees them. */
export async function demoScope(page: Page, as: DemoPersona = 'owner', code = 'B01'): Promise<{ shop_id: string; branch_id: string }> {
  const session = await readDemo<{ active: { shop_id: string; branches: { id: string; code: string }[] } }>(page, 'get_session', {}, as);
  const branch = session.active.branches.find((candidate) => candidate.code === code);
  if (!branch) throw new Error(`${as} does not work in ${code}`);
  return { shop_id: session.active.shop_id, branch_id: branch.id };
}

/** How the demo's database opened on this page: from the build's snapshot, or this browser's copy. */
export async function demoOpening(page: Page): Promise<OpenInfo> {
  return await askDemo<OpenInfo>(page, { t: 'status', id: crypto.randomUUID() });
}

/** The gallery's pages: the path under /v2/dev/ui, and the name of its link. */
export const galleryPages = [
  { path: '', name: 'الأساس' },
  { path: '/components', name: 'المكوّنات' },
  { path: '/surfaces', name: 'الأسطح والطبقات' },
  { path: '/lists', name: 'القوائم' },
  { path: '/server-lists', name: 'القوائم من الخادم' },
  { path: '/overlays', name: 'الأوراق والتنبيهات' },
  { path: '/input', name: 'الإدخال والمسح' },
  { path: '/access', name: 'الوصول والإضافات' },
] as const;

/** The page background of each theme (the surface token). */
export const surfaceColor = { light: 'rgb(241, 241, 245)', dark: 'rgb(20, 19, 25)' } as const;

/** Console errors and uncaught exceptions. */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console error: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
  return errors;
}

/** Opens a gallery page and waits for its own sections (they load lazily) and the font. */
export async function openGallery(page: Page, path = '') {
  await page.goto(`${GALLERY}${path}`);
  await expect(page.getByRole('heading', { level: 1, name: 'نظام التصميم' })).toBeVisible();
  await expect(page.locator('main h2').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * axe's serious and critical violations, WCAG 2.2 AA and best practice.
 * Base UI's focus guards around an open popup are left out: in WebKit they
 * are unnamed `role="button"` spans on purpose, so VoiceOver's cursor
 * triggers the focus trap (@base-ui/react utils/FocusGuard).
 */
export async function blockingViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .exclude('[data-base-ui-focus-guard]')
    .analyze();
  return results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      help: violation.help,
      targets: violation.nodes.map((node) => node.target.join(' ')).slice(0, 5),
    }));
}

/**
 * Every control on screen smaller than 44px either way, named, with its
 * size. Hidden ones (the skip link until it has focus) are not targets. A
 * stretched link, whose `::after` covers the row around it (`after:absolute
 * after:inset-0`), is as big as that row.
 *
 * Measured at rest: a button just pressed eases back from `active:scale-98`
 * for 150ms, and measures 2% smaller until it has. So what is still moving
 * settles first (a second at most), save what never ends, like a spinner.
 * A popup Base UI has just opened is also 2% smaller (`scale-98`) until a
 * frame clears its starting style, with nothing running meanwhile when motion
 * is reduced: headless WebKit draws at 30 frames a second, so that frame is
 * waited for too.
 */
export async function smallTargets(page: Page): Promise<string[]> {
  await page.evaluate(async () => {
    const settling = document
      .getAnimations()
      .filter((animation) => animation.playState === 'running' && animation.effect?.getComputedTiming().endTime !== Infinity)
      .map((animation) => animation.finished.catch(() => undefined));
    const placed = new Promise<void>((resolve) => {
      const check = () => {
        if (document.querySelector('[data-starting-style], [data-ending-style]') === null) resolve();
        else requestAnimationFrame(check);
      };
      check();
    });
    await Promise.race([Promise.all([...settling, placed]), new Promise((resolve) => setTimeout(resolve, 1_000))]);
  });
  return await page.evaluate(() => {
    const controls = document.querySelectorAll<HTMLElement>(
      'a[href], button, input:not([type="hidden"]):not(.sr-only):not([aria-hidden="true"]), select, [role="option"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]',
    );
    const targetOf = (control: HTMLElement): DOMRect => {
      const after = getComputedStyle(control, '::after');
      if (after.content !== 'none' && after.position === 'absolute') {
        let row = control.parentElement;
        while (row !== null && getComputedStyle(row).position === 'static') row = row.parentElement;
        if (row !== null) return row.getBoundingClientRect();
      }
      return control.getBoundingClientRect();
    };
    return [...controls]
      .filter((control) => control.getClientRects().length > 0 && !control.classList.contains('sr-only'))
      .map((control) => ({ control, box: targetOf(control) }))
      .filter(({ box }) => box.height < 44 || box.width < 44)
      .map(
        ({ control, box }) =>
          `${control.tagName.toLowerCase()} «${control.getAttribute('aria-label') ?? control.textContent?.trim() ?? ''}» ${Math.round(box.width)}×${Math.round(box.height)}`,
      );
  });
}

/** Whether focus is inside an element. */
export function holdsFocus(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => element.contains(document.activeElement));
}

/**
 * Presses each key in turn and checks that focus stays inside a modal. Tab
 * past either end lands on Base UI's focus guard, just outside the popup,
 * which hands focus back on the next animation frame: so wait for it, rather
 * than read the very moment after the key.
 */
export async function keysKeepFocusIn(page: Page, modal: Locator, keys: readonly string[]) {
  for (const key of keys) {
    await page.keyboard.press(key);
    await expect.poll(() => holdsFocus(modal), { message: `focus left after ${key}` }).toBe(true);
  }
}
