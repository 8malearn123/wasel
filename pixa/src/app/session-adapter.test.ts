import { afterEach, describe, expect, it, vi } from 'vitest';

// The demo's adapter starts a worker, which jsdom has not: here, a stand-in.
const { demo } = vi.hoisted(() => ({ demo: { demo: true } }));
vi.mock('@/backend/adapters/pglite/client', () => ({ demoAdapter: () => demo }));

/** The adapter a page opened at `search` gets, the module loaded afresh as on a new page. */
async function adapterAt(search: string) {
  vi.resetModules();
  window.history.replaceState(null, '', `/v2/${search}`);
  const { sessionAdapter } = await import('./session-adapter');
  return sessionAdapter();
}

afterEach(() => {
  vi.unstubAllEnvs();
  window.history.replaceState(null, '', '/');
});

describe('where the frame’s session runs', () => {
  it('is the demo’s database', async () => {
    expect(await adapterAt('')).toBe(demo);
  });

  it('is the same for the life of the page', async () => {
    const first = await adapterAt('?as=cashier');
    window.history.replaceState(null, '', '/v2/');
    const { sessionAdapter } = await import('./session-adapter');
    expect(sessionAdapter()).toBe(first);
  });

  it('is the fixtures under `npm run dev`, for a URL that names one, as its persona', async () => {
    const adapter = await adapterAt('?as=cashier&branches=2');
    expect(adapter).not.toBe(demo);
    expect(adapter.demo).toBe(false);
    expect(adapter.status()).toEqual({ state: 'ready', persona: 'cashier', run: 0, actor: 'cashier:0', error: null });
  });

  it('has no fixtures in a production build: `?as=` changes nothing', async () => {
    vi.stubEnv('DEV', false);
    expect(await adapterAt('?as=cashier')).toBe(demo);
    expect(await adapterAt('?shop=none')).toBe(demo);
  });
});
