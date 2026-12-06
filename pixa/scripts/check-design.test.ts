// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { spacingScale, spacingUnitPx, typeScale } from '../src/design/tokens.ts';
import {
  checkClass,
  checkProject,
  checkSource,
  formatProblems,
  RULES,
  SPACING_STEPS,
  SPINNER_FILE,
  TYPE_SCALE,
} from './check-design.mjs';

type Rule = (typeof RULES)[number];

/** The rules broken by a piece of source, one entry per problem. */
function rulesIn(source: string, file = 'src/features/example.tsx'): Rule[] {
  return checkSource(file, source).map((problem) => problem.rule);
}

/** A class string in a component, as it would be written. */
function inClassName(classes: string): string {
  return `export const Example = () => <div className="${classes}" />;\n`;
}

/**
 * One fixture per kind of mistake: source that breaks the rule, and source
 * that looks close but is allowed. Every rule has both (see the last test).
 */
const fixtures: { rule: Rule; name: string; bad: string[]; good: string[]; file?: string }[] = [
  {
    rule: 'color-literal',
    name: 'colors in TypeScript',
    bad: [
      "const accent = '#fff';",
      "const accent = '#0F0B2B';",
      "const shade = 'rgb(23 21 43 / 0.48)';",
      "const tint = 'hsl(20 80% 50%)';",
      "const modern = 'oklch(0.6 0.2 40)';",
      'export const Box = () => <div style={{ color: "rgba(0, 0, 0, 0.5)" }} />;',
      'const border = `1px solid #ccc`;',
    ],
    good: [
      "const href = '#colors';",
      "const classes = 'bg-panel text-ink-2 border-line-strong';",
      "const color = 'var(--color-ink)';",
      "const entity = '&#1234;';",
    ],
  },
  {
    rule: 'color-literal',
    name: 'colors in CSS',
    file: 'src/features/example.css',
    bad: ['.a { color: #FFF; }', '.a { background: rgb(0 0 0); }', '.a {\n  border-color: hsl(0 0% 50%);\n}'],
    good: ['.a { color: var(--color-ink); }', '.a { background: var(--color-panel); }', '/* #fff in a comment */'],
  },
  {
    rule: 'arbitrary-value',
    name: 'arbitrary values, properties and variants',
    bad: [
      inClassName('w-[13px]'),
      inClassName('bg-[#0F0B2B]'),
      inClassName('[mask-type:luminance]'),
      inClassName('[&>svg]:size-4'),
      inClassName('data-[state=open]:opacity-0'),
      inClassName('w-(--sidebar-width)'),
      inClassName('md:hover:text-[17px]'),
    ],
    good: [
      inClassName('data-open:opacity-0 aria-invalid:border-bad money:bg-navy-2'),
      inClassName('w-1/2 size-4 max-w-dialog -translate-y-1/2 bg-ink/5'),
    ],
  },
  {
    rule: 'arbitrary-value',
    name: 'arbitrary values in @apply',
    file: 'src/features/example.css',
    bad: ['.a { @apply mt-[3px]; }'],
    good: ['.a { @apply mt-3 text-15; }'],
  },
  {
    rule: 'physical-direction',
    name: 'left and right in classes and styles',
    bad: [
      inClassName('ml-2'),
      inClassName('pr-4'),
      inClassName('-right-2'),
      inClassName('left-0'),
      inClassName('text-right'),
      inClassName('rounded-l-12'),
      inClassName('rounded-tr-8'),
      inClassName('border-r'),
      inClassName('md:pl-4'),
      inClassName('origin-top-left'),
      inClassName('float-left'),
      'export const Box = () => <div style={{ marginLeft: 4 }} />;',
      "export const Box = () => <div style={{ textAlign: 'left' }} />;",
    ],
    good: [
      inClassName('ms-2 me-2 ps-4 pe-4 start-0 -end-2 text-start rounded-s-12 rounded-se-8 border-e md:ps-4'),
      inClassName('mx-auto px-4 inset-x-0 space-x-2 origin-anchor text-center'),
      'export const Box = () => <div style={{ insetInlineStart: 0, textAlign: "start" }} />;',
    ],
  },
  {
    rule: 'physical-direction',
    name: 'left and right in CSS',
    file: 'src/features/example.css',
    bad: ['.a { margin-left: 0; }', '.a { padding-right: 4px; }', '.a { left: 0; }', '.a { text-align: right; }', '.a { border-left: 1px solid; }'],
    good: ['.a { margin-inline-start: 0; }', '.a { inset-inline-end: 0; }', '.a { text-align: start; }', 'a:hover { color: inherit; }'],
  },
  {
    rule: 'icon-library',
    name: 'icons from anything but lucide-react',
    bad: [
      "import { FaBeer } from 'react-icons/fa';",
      "import { BeakerIcon } from '@heroicons/react/24/solid';",
      "import { Horse } from 'phosphor-react';",
      "import { faCheck } from '@fortawesome/free-solid-svg-icons';",
      "const icons = await import('@tabler/icons-react');",
    ],
    good: [
      "import { Check, Copy } from 'lucide-react';",
      "import { IconButton } from '@/design';",
      "import { iconSizes } from './icon-sizes';",
    ],
  },
  {
    rule: 'second-spinner',
    name: 'a loading indicator other than <Spinner>',
    bad: [
      inClassName('animate-spin'),
      "import { Loader2 } from 'lucide-react';",
      "import { LoaderCircle as Busy } from 'lucide-react';",
      "import ClipLoader from 'react-spinners/ClipLoader';",
      'export function LoadingSpinner() { return null; }',
      'const SpinnerDots = () => null;',
    ],
    good: [
      "import { Spinner } from '@/design';",
      'export const Busy = () => <Spinner size="lg" />;',
      'export async function loader() { return null; }',
      "import { Search } from 'lucide-react';",
    ],
  },
  {
    rule: 'second-spinner',
    name: 'a spinning keyframe in CSS',
    file: 'src/features/example.css',
    bad: ['@keyframes spin { to { transform: rotate(360deg); } }', '@keyframes loading-dots { to { opacity: 0; } }'],
    good: ['@keyframes fade { to { opacity: 0; } }'],
  },
  {
    rule: 'spacing-grid',
    name: 'padding, margin and gap off the 4px grid',
    bad: [
      inClassName('p-1.5'),
      inClassName('gap-7'),
      inClassName('mt-16'),
      inClassName('-mt-7'),
      inClassName('space-y-9'),
      inClassName('px-px'),
      inClassName('sm:py-2.5'),
    ],
    good: [inClassName('p-4 gap-x-3 -mt-2 mx-auto m-0 gap-12 py-10 ps-5 space-x-reverse scroll-mt-6')],
  },
  {
    rule: 'font-size',
    name: 'text sizes outside the scale',
    bad: [
      inClassName('text-sm'),
      inClassName('text-2xl'),
      inClassName('text-14'),
      inClassName('md:text-base'),
      'export const Box = () => <div style={{ fontSize: 14 }} />;',
    ],
    good: [inClassName('text-12 text-15 text-40 text-ink text-ink-2 text-start text-on-navy')],
  },
  {
    rule: 'font-size',
    name: 'font sizes in CSS',
    file: 'src/features/example.css',
    bad: ['.a { font-size: 14px; }', '.a { font-size: 0.875rem; }'],
    good: ['.a { font-size: var(--text-15); }', '.a { font-size: inherit; }'],
  },
];

describe('check-design rules', () => {
  for (const fixture of fixtures) {
    describe(`${fixture.rule}: ${fixture.name}`, () => {
      it.each(fixture.bad)('fails on %s', (source) => {
        expect(rulesIn(source, fixture.file)).toContain(fixture.rule);
      });
      it.each(fixture.good)('passes %s', (source) => {
        expect(rulesIn(source, fixture.file)).toEqual([]);
      });
    });
  }

  it('has a failing and a passing fixture for every rule', () => {
    for (const rule of RULES) {
      const own = fixtures.filter((fixture) => fixture.rule === rule);
      expect(own.flatMap((fixture) => fixture.bad).length, rule).toBeGreaterThan(0);
      expect(own.flatMap((fixture) => fixture.good).length, rule).toBeGreaterThan(0);
    }
  });
});

describe('check-design scope', () => {
  it('lets the token files hold colors', () => {
    expect(rulesIn("export const ink = '#17152B';", 'src/design/tokens.ts')).toEqual([]);
    expect(rulesIn(':root { --color-ink: #17152B; color: #17152B; }', 'src/design/tokens.css')).toEqual([]);
  });

  it('lets the one Spinner spin', () => {
    const spinner = "import { LoaderCircle } from 'lucide-react';\nexport function Spinner() { return <LoaderCircle className=\"animate-spin\" />; }";
    expect(rulesIn(spinner, SPINNER_FILE)).toEqual([]);
    expect(rulesIn(spinner, 'src/features/my-spinner.tsx')).toEqual(['second-spinner', 'second-spinner', 'second-spinner']);
  });

  it('skips test files, which hold examples of what is forbidden', () => {
    expect(rulesIn(inClassName('ml-2 text-sm'), 'src/features/example.test.tsx')).toEqual([]);
  });

  it('leaves comments, JSX text and module paths alone', () => {
    const source = [
      '// ml-2 and #fff in a comment',
      "import styles from './text-right.css';",
      'export const Note = () => <p>margin-left: 0; #fff</p>;',
    ].join('\n');
    expect(rulesIn(source)).toEqual([]);
  });

  it('reports every problem in a class string, with its line and column', () => {
    const problems = checkSource('src/features/example.tsx', "const a = 'p-4';\nconst b = 'ml-2 text-sm';\n");
    expect(problems.map(({ line, column, rule }) => ({ line, column, rule }))).toEqual([
      { line: 2, column: 11, rule: 'physical-direction' },
      { line: 2, column: 11, rule: 'font-size' },
    ]);
  });

  it('reports CSS problems at the declaration', () => {
    const problems = checkSource('src/features/example.css', '.a {\n  color: var(--color-ink);\n  margin-left: 0;\n}\n');
    expect(problems.map(({ line, column, rule }) => ({ line, column, rule }))).toEqual([
      { line: 3, column: 3, rule: 'physical-direction' },
    ]);
  });

  it('checks one class at a time', () => {
    expect(checkClass('ml-2', { spinnerAllowed: false }).map((problem) => problem.rule)).toEqual(['physical-direction']);
    expect(checkClass('animate-spin', { spinnerAllowed: true })).toEqual([]);
    expect(checkClass('مرحبا', { spinnerAllowed: false })).toEqual([]);
  });

  it('says what to use instead', () => {
    const [problem] = checkSource('src/features/example.tsx', inClassName('text-right'));
    expect(problem?.message).toContain('text-start or text-end');
  });
});

describe('check-design on a project', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'check-design-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('walks src/ and reports each file by its path', () => {
    mkdirSync(path.join(root, 'src/features/sale'), { recursive: true });
    writeFileSync(path.join(root, 'src/features/sale/total.tsx'), inClassName('ml-2'));
    writeFileSync(path.join(root, 'src/features/sale/total.test.tsx'), inClassName('ml-2'));
    writeFileSync(path.join(root, 'src/features/sale/notes.md'), 'ml-2 #fff');
    writeFileSync(path.join(root, 'src/app.css'), '.a { color: #fff; }');
    const problems = checkProject(root);
    expect(problems.map(({ file, rule }) => `${file} ${rule}`)).toEqual([
      'src/app.css color-literal',
      'src/features/sale/total.tsx physical-direction',
    ]);
    expect(formatProblems(problems)).toMatch(/^src\/app\.css:1:6 {2}color-literal {2}color: #fff is a color written by hand/);
    expect(formatProblems(problems)).toMatch(/check-design: 2 problems\./);
  });

  it('finds nothing in PIXA itself', () => {
    const problems = checkProject();
    expect(problems, formatProblems(problems)).toEqual([]);
    expect(formatProblems(problems)).toBe('check-design: no problems.');
  });
});

describe('check-design agrees with the tokens', () => {
  it('allows exactly the spacing grid of tokens.ts', () => {
    expect(SPACING_STEPS).toEqual(['0', ...spacingScale.map((px) => String(px / spacingUnitPx))]);
  });

  it('allows exactly the type scale of tokens.ts', () => {
    expect(TYPE_SCALE).toEqual(typeScale.map(({ size }) => size));
  });
});
