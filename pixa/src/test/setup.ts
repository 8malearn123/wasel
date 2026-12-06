import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Vitest globals are off, so Testing Library cannot register this itself.
afterEach(() => {
  cleanup();
});

// jsdom lays nothing out, so it cannot scroll; the window virtualizer still
// asks. (The scripts' tests run in Node, without a window.)
if (typeof window !== 'undefined') window.scrollTo = () => undefined;
