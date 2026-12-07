import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { RegisterSWOptions } from 'virtual:pwa-register';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from './providers';
import { PwaUpdates } from './pwa-updates';

const registerSW = vi.hoisted(() => vi.fn());
vi.mock('virtual:pwa-register', () => ({ registerSW }));

const HOUR = 60 * 60 * 1000;

/** What the component passed to registerSW, and the update function it got back. */
function registered(): { options: RegisterSWOptions; update: ReturnType<typeof vi.fn> } {
  const update = vi.fn(() => Promise.resolve());
  let options: RegisterSWOptions = {};
  registerSW.mockImplementation((given: RegisterSWOptions) => {
    options = given;
    return update;
  });
  return {
    get options() {
      return options;
    },
    update,
  };
}

function renderUpdates() {
  return render(
    <AppProviders>
      <PwaUpdates />
    </AppProviders>,
  );
}

beforeEach(() => {
  vi.stubEnv('PROD', true);
  Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  registerSW.mockReset();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('PwaUpdates', () => {
  it('registers nothing in a development build', async () => {
    vi.stubEnv('PROD', false);
    renderUpdates();
    await act(() => Promise.resolve());
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('registers nothing where there are no service workers', async () => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    renderUpdates();
    await act(() => Promise.resolve());
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('says a new version is ready, and switches to it only on «حدّث»', async () => {
    const sw = registered();
    renderUpdates();
    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce());

    act(() => sw.options.onNeedRefresh?.());
    expect(await screen.findByText('نسخة جديدة من PIXA جاهزة')).toBeDefined();
    expect(sw.update).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'حدّث' }));
    expect(sw.update).toHaveBeenCalledWith(true);
  });

  it('asks for a new version every hour while online, and stops when it leaves', async () => {
    const sw = registered();
    const { unmount } = renderUpdates();
    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce());
    // From here, after waitFor, which polls on the real clock.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const update = vi.fn(() => Promise.resolve());
    act(() => sw.options.onRegisteredSW?.('/v2/sw.js', { update } as unknown as ServiceWorkerRegistration));

    vi.advanceTimersByTime(HOUR);
    expect(update).toHaveBeenCalledOnce();

    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.advanceTimersByTime(HOUR);
    expect(update).toHaveBeenCalledOnce();
    online.mockRestore();

    unmount();
    vi.advanceTimersByTime(HOUR);
    expect(update).toHaveBeenCalledOnce();
  });
});
