// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colorRoles, palette, renderTokensCss } from '../src/design/tokens.ts';

const tokensCss = readFileSync(new URL('../src/design/tokens.css', import.meta.url), 'utf8');

describe('src/design/tokens.css', () => {
  it('is what `npm run tokens` writes from tokens.ts', () => {
    expect(tokensCss, 'tokens.css is out of date: run `npm run tokens` and commit it with tokens.ts').toBe(
      renderTokensCss(),
    );
  });

  it('resets Tailwind’s defaults, so only PIXA’s tokens exist', () => {
    expect(tokensCss).toMatch(/@theme static \{\n {2}--\*: initial;/);
  });

  it('gives dark the same roles as light, whether forced or from the system', () => {
    const forced = /:root\[data-theme="dark"\] \{([^}]*)\}/.exec(tokensCss)?.[1] ?? '';
    const system = /:root:not\(\[data-theme="light"\]\) \{([^}]*)\}/.exec(tokensCss)?.[1] ?? '';
    for (const role of colorRoles) {
      expect(forced).toContain(`--color-${role}: ${palette.dark[role]};`);
      expect(system).toContain(`--color-${role}: ${palette.dark[role]};`);
    }
  });

  it('keeps paper (receipts, QR codes) in the light roles, in either theme', () => {
    const paper = /\[data-paper\] \{([^}]*)\}/.exec(tokensCss)?.[1] ?? '';
    expect(paper).toContain('color-scheme: light;');
    for (const role of colorRoles) expect(paper).toContain(`--color-${role}: ${palette.light[role]};`);
    expect(paper).toContain('--color-focus: var(--color-ink);');
  });
});
