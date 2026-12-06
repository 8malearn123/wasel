// @ts-check
/**
 * check-design: the design rules a type checker and ESLint do not see
 * (direction.md, «ما يُفحص آليًا»; plan 2.4, «قواعد lint»). It reads every
 * .ts, .tsx and .css file under src/ and fails on:
 *
 *   color-literal       a hex, rgb(), hsl() or other color outside the token files
 *   arbitrary-value     a Tailwind arbitrary value, property or variant: w-[13px], w-(--x), [mask:none], [&>svg]:x
 *   physical-direction  left/right instead of start/end: ml-2, text-right, border-l, margin-left, style={{ left }}
 *   icon-library        an icon from anything but lucide-react
 *   second-spinner      a loading indicator other than <Spinner>: animate-spin, Loader icons, spinner packages
 *   spacing-grid        padding, margin or gap off the 4px grid of direction.md (p-1.5, gap-7, mt-16)
 *   font-size           a text size outside the scale (text-sm, text-14, font-size: 14px)
 *
 * In TypeScript it checks string literals (where class names live), imports,
 * declarations and inline styles; comments and JSX text are left alone. Test
 * files are skipped: they hold examples of what is forbidden.
 *
 *   node scripts/check-design.mjs           check src/, exit 1 on any problem
 */
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

/** @typedef {'color-literal' | 'arbitrary-value' | 'physical-direction' | 'icon-library' | 'second-spinner' | 'spacing-grid' | 'font-size'} Rule */
/** @typedef {{ file: string, line: number, column: number, rule: Rule, message: string }} Problem */

export const RULES = /** @type {const} */ ([
  'color-literal',
  'arbitrary-value',
  'physical-direction',
  'icon-library',
  'second-spinner',
  'spacing-grid',
  'font-size',
]);

/**
 * Spacing steps (Tailwind units of 4px) allowed for padding, margin and gap:
 * 0, then 4, 8, 12, 16, 20, 24, 32, 40 and 48px. Must equal tokens.ts's
 * spacingScale (check-design.test.ts holds them together).
 */
export const SPACING_STEPS = ['0', '1', '2', '3', '4', '5', '6', '8', '10', '12'];

/** The type scale in px (tokens.ts's typeScale; the test holds them together). */
export const TYPE_SCALE = [12, 13, 15, 17, 20, 28, 40];

/** The only files that may hold color values: the tokens and the CSS generated from them. */
export const TOKEN_FILES = ['src/design/tokens.ts', 'src/design/tokens.css'];

/** The one loading indicator. */
export const SPINNER_FILE = 'src/design/spinner.tsx';

const PIXA_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// Class names
// ---------------------------------------------------------------------------

/**
 * Splits a class name into its variants and its utility, on the colons that
 * are not inside brackets or parentheses: `md:hover:bg-[#fff]` gives
 * `['md', 'hover']` and `bg-[#fff]`.
 * @param {string} token
 * @returns {{ variants: string[], utility: string }}
 */
function splitClass(token) {
  /** @type {string[]} */
  const parts = [];
  let depth = 0;
  let current = '';
  for (const char of token) {
    if (char === '[' || char === '(') depth += 1;
    if (char === ']' || char === ')') depth = Math.max(0, depth - 1);
    if (char === ':' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  const utility = (parts.pop() ?? '').replace(/^!|!$/g, '');
  return { variants: parts, utility };
}

/** Looks like a Tailwind class (ASCII, no spaces), not prose or a path. */
const CLASS_LIKE = /^[!-]?[a-z*[@][\w\-:[\]/.%()&=>+~'"#,!*^$|]*$/;

/**
 * Physical utilities and their logical replacements. Symmetric ones (mx, px,
 * inset-x, space-x) are fine in both directions and are not listed.
 * @type {readonly [RegExp, string][]}
 */
const PHYSICAL_CLASSES = [
  [/^(scroll-)?m[lr]-/, 'ms-* or me-* (margin-inline start/end)'],
  [/^(scroll-)?p[lr]-/, 'ps-* or pe-* (padding-inline start/end)'],
  [/^(left|right)-/, 'start-* or end-* (inset-inline start/end)'],
  [/^text-(left|right)$/, 'text-start or text-end'],
  [/^float-(left|right)$/, 'float-start or float-end'],
  [/^clear-(left|right)$/, 'clear-start or clear-end'],
  [/^rounded-(l|r|tl|tr|bl|br)(-|$)/, 'rounded-s/e, or rounded-ss/se/es/ee'],
  [/^border-(l|r)(-|$)/, 'border-s or border-e'],
  [/^origin-(left|right|top-left|top-right|bottom-left|bottom-right)$/, 'a symmetric origin, or origin-anchor for popups'],
  [/^bg-(left|right)(-|$)/, 'a symmetric background position'],
];

/** Spacing utilities, longest prefix first. */
const SPACING_PREFIXES = [
  'scroll-mx', 'scroll-my', 'scroll-ms', 'scroll-me', 'scroll-mt', 'scroll-mb', 'scroll-m',
  'scroll-px', 'scroll-py', 'scroll-ps', 'scroll-pe', 'scroll-pt', 'scroll-pb', 'scroll-p',
  'space-x', 'space-y', 'gap-x', 'gap-y', 'gap',
  'px', 'py', 'ps', 'pe', 'pt', 'pb', 'p',
  'mx', 'my', 'ms', 'me', 'mt', 'mb', 'm',
];

/** Tailwind's own text sizes, all removed by the token reset. */
const DEFAULT_TEXT_SIZES = /^text-(xs|sm|base|lg|xl|[2-9]xl)$/;

/**
 * The problems with one class name.
 * @param {string} token
 * @param {{ spinnerAllowed: boolean }} context
 * @returns {{ rule: Rule, message: string }[]}
 */
export function checkClass(token, { spinnerAllowed }) {
  if (!CLASS_LIKE.test(token)) return [];
  /** @type {{ rule: Rule, message: string }[]} */
  const problems = [];
  const { variants, utility } = splitClass(token);

  if (variants.some((variant) => /[[(]/.test(variant))) {
    problems.push({
      rule: 'arbitrary-value',
      message: `"${token}" uses an arbitrary variant. Use a named variant (data-open:, aria-invalid:, money:) or add one in base.css.`,
    });
  }
  if (/^\[.+\]$/.test(utility)) {
    problems.push({
      rule: 'arbitrary-value',
      message: `"${token}" is an arbitrary property. Use a utility, or add an @utility in base.css.`,
    });
  } else if (/-\[.*\]/.test(utility) || /-\(.*\)/.test(utility)) {
    problems.push({
      rule: 'arbitrary-value',
      message: `"${token}" is an arbitrary value. Use a token (text-15, bg-panel, rounded-12, p-4); add one to tokens.ts if it is truly missing.`,
    });
  }

  const bare = utility.replace(/^-/, '');
  for (const [pattern, replacement] of PHYSICAL_CLASSES) {
    if (pattern.test(bare)) {
      problems.push({
        rule: 'physical-direction',
        message: `"${token}" is tied to left or right. Use ${replacement}, so the layout mirrors between Arabic and English.`,
      });
      break;
    }
  }

  const prefix = SPACING_PREFIXES.find((candidate) => bare.startsWith(`${candidate}-`));
  if (prefix) {
    const value = bare.slice(prefix.length + 1);
    const isMargin = /^(scroll-)?m|^space/.test(prefix);
    const allowed =
      SPACING_STEPS.includes(value) || (isMargin && value === 'auto') || (prefix.startsWith('space') && value === 'reverse');
    // Arbitrary values are reported above; anything else off the scale is reported here.
    if (!allowed && !/[[(]/.test(value)) {
      problems.push({
        rule: 'spacing-grid',
        message: `"${token}" is off the spacing grid. Padding, margin and gap take 0, 4, 8, 12, 16, 20, 24, 32, 40 or 48px (steps ${SPACING_STEPS.join(', ')}).`,
      });
    }
  }

  const size = /^text-(\d+)$/.exec(bare);
  if (DEFAULT_TEXT_SIZES.test(bare) || (size && !TYPE_SCALE.includes(Number(size[1])))) {
    problems.push({
      rule: 'font-size',
      message: `"${token}" is not on the type scale. Use text-${TYPE_SCALE.join(', text-')}.`,
    });
  }

  if (!spinnerAllowed && bare === 'animate-spin') {
    problems.push({
      rule: 'second-spinner',
      message: `"${token}" makes a second spinner. Use <Spinner> from @/design, PIXA's only loading indicator.`,
    });
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

const HEX_COLOR = /(^|[^\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i;
const COLOR_FUNCTION = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

/**
 * @param {string} text
 * @returns {string | null} the color found, if any
 */
function findColor(text) {
  const hex = HEX_COLOR.exec(text);
  if (hex) return hex[0].replace(/^[^#]/, '');
  const fn = COLOR_FUNCTION.exec(text);
  return fn ? `${fn[1]}()` : null;
}

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

const OTHER_ICON_PACKAGES = [/icon/i, /^phosphor-react$/, /^react-feather$/, /^@fortawesome\//, /^@mdi\//];
const SPINNER_PACKAGES = [/spinner/i, /^react-loading/, /^spin\.js$/, /^ldrs$/];
const LOADER_ICON = /^(Lucide)?Loader/;

/**
 * @param {string} specifier
 * @returns {boolean}
 */
function isLucide(specifier) {
  return specifier === 'lucide-react' || specifier.startsWith('lucide-react/');
}

// ---------------------------------------------------------------------------
// TypeScript and TSX
// ---------------------------------------------------------------------------

/** Inline-style properties tied to left or right. */
const PHYSICAL_STYLE_PROPS =
  /^(marginLeft|marginRight|paddingLeft|paddingRight|left|right|borderLeft\w*|borderRight\w*|border(Top|Bottom)(Left|Right)Radius|scroll(Margin|Padding)(Left|Right))$/;

/**
 * @param {string} file path relative to pixa/, with forward slashes
 * @param {string} text
 * @returns {Problem[]}
 */
function checkScript(file, text) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const spinnerAllowed = file === SPINNER_FILE;
  /** @type {Problem[]} */
  const problems = [];

  /**
   * @param {ts.Node} node
   * @param {Rule} rule
   * @param {string} message
   */
  const report = (node, rule, message) => {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    problems.push({ file, line: line + 1, column: character + 1, rule, message });
  };

  /** @param {ts.Node} node @param {string} specifier */
  const checkImport = (node, specifier) => {
    // Packages only: the project's own modules (./spinner, @/design) are not libraries.
    if (/^(\.|\/|@\/)/.test(specifier)) return;
    if (!isLucide(specifier) && OTHER_ICON_PACKAGES.some((pattern) => pattern.test(specifier))) {
      report(node, 'icon-library', `"${specifier}": icons come from lucide-react only (direction.md rule 7).`);
    }
    if (!spinnerAllowed && SPINNER_PACKAGES.some((pattern) => pattern.test(specifier))) {
      report(node, 'second-spinner', `"${specifier}" brings a second loading indicator. Use <Spinner> from @/design.`);
    }
  };

  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      checkImport(node, specifier);
      const named = node.importClause?.namedBindings;
      if (!spinnerAllowed && isLucide(specifier) && named && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          const imported = (element.propertyName ?? element.name).text;
          if (LOADER_ICON.test(imported)) {
            report(element, 'second-spinner', `"${imported}" is a loading icon. Use <Spinner> from @/design, PIXA's only loading indicator.`);
          }
        }
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      checkImport(node, node.arguments[0].text);
    }

    // Components named like a spinner, outside the one Spinner.
    if (
      !spinnerAllowed &&
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isVariableDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      /^[A-Z]\w*Spinner\w*$|^Spinner\w*$/.test(node.name.text)
    ) {
      report(node.name, 'second-spinner', `"${node.name.text}" looks like a second spinner. Use <Spinner> from @/design.`);
    }

    // Strings: class names and colors.
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateLiteralToken(node)) {
      const value = node.text;
      const isModulePath = ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent);
      if (!isModulePath) {
        const color = findColor(value);
        if (color) {
          report(node, 'color-literal', `${color} is a color written by hand. Use a color token (bg-panel, text-ink-2…); colors live in tokens.ts.`);
        }
        for (const token of value.split(/\s+/)) {
          if (token === '') continue;
          for (const problem of checkClass(token, { spinnerAllowed })) report(node, problem.rule, problem.message);
        }
      }
    }

    // Inline styles: style={{ … }}.
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'style' && node.initializer) {
      const expression = ts.isJsxExpression(node.initializer) ? node.initializer.expression : undefined;
      if (expression && ts.isObjectLiteralExpression(expression)) {
        for (const property of expression.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          const name = property.name.getText(source).replace(/['"]/g, '');
          const initializer = property.initializer;
          const literal = ts.isStringLiteralLike(initializer) ? initializer.text : null;
          if (PHYSICAL_STYLE_PROPS.test(name) || (/^(textAlign|float|clear)$/.test(name) && /^(left|right)$/.test(literal ?? ''))) {
            report(property, 'physical-direction', `style "${name}" is tied to left or right. Use the logical property (marginInlineStart, insetInlineEnd, textAlign: 'start').`);
          }
          if (name === 'fontSize') {
            report(property, 'font-size', 'style "fontSize" bypasses the type scale. Use a text-* class (text-12 … text-40).');
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(source);
  return problems;
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

const PHYSICAL_CSS_PROPERTY =
  /^(margin|padding|scroll-margin|scroll-padding)-(left|right)$|^(left|right)$|^border-(left|right)(-.+)?$|^border-(top|bottom)-(left|right)-radius$/;

/**
 * @param {string} file
 * @param {string} text
 * @returns {Problem[]}
 */
function checkCss(file, text) {
  /** @type {Problem[]} */
  const problems = [];
  // Comments become spaces (newlines kept), so positions still match the file.
  const code = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  const lineStarts = [0];
  for (let index = 0; index < code.length; index += 1) if (code[index] === '\n') lineStarts.push(index + 1);

  /**
   * @param {number} offset
   * @param {Rule} rule
   * @param {string} message
   */
  const report = (offset, rule, message) => {
    let line = 0;
    while (line + 1 < lineStarts.length && (lineStarts[line + 1] ?? Infinity) <= offset) line += 1;
    problems.push({ file, line: line + 1, column: offset - (lineStarts[line] ?? 0) + 1, rule, message });
  };

  for (const match of code.matchAll(/@apply\s+([^;]+);/g)) {
    for (const token of (match[1] ?? '').trim().split(/\s+/)) {
      for (const problem of checkClass(token, { spinnerAllowed: false })) report(match.index, problem.rule, problem.message);
    }
  }

  for (const match of code.matchAll(/@keyframes\s+([\w-]+)/g)) {
    if (/spin|rotat|load/i.test(match[1] ?? '')) {
      report(match.index, 'second-spinner', `@keyframes ${match[1]} makes a second spinner. Use <Spinner> from @/design.`);
    }
  }

  // Declarations: a property name, a colon, a value up to ; or a brace.
  for (const match of code.matchAll(/(^|[;{\s])([a-z-]+)\s*:\s*([^;{}]+)/g)) {
    const property = match[2] ?? '';
    const value = (match[3] ?? '').trim();
    const offset = match.index + (match[1] ?? '').length;
    if (property.startsWith('--') || property === 'src') continue;
    const color = findColor(value);
    if (color) {
      report(offset, 'color-literal', `${property}: ${color} is a color written by hand. Use var(--color-…); colors live in tokens.ts.`);
    }
    if (PHYSICAL_CSS_PROPERTY.test(property) || (/^(text-align|float|clear)$/.test(property) && /^(left|right)\b/.test(value))) {
      report(offset, 'physical-direction', `${property}: ${value} is tied to left or right. Use the logical property (margin-inline-start, inset-inline-end, text-align: start).`);
    }
    if (property === 'font-size' && !/^(var\(--text-\d+\)|inherit|100%)$/.test(value)) {
      report(offset, 'font-size', `font-size: ${value} is not on the type scale. Use var(--text-12) … var(--text-40), or a text-* class.`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/**
 * The design problems in one file.
 * @param {string} file path relative to pixa/, with forward slashes
 * @param {string} text
 * @returns {Problem[]}
 */
export function checkSource(file, text) {
  if (TOKEN_FILES.includes(file) || /\.test\.tsx?$/.test(file)) return [];
  if (file.endsWith('.css')) return checkCss(file, text);
  if (/\.tsx?$/.test(file)) return checkScript(file, text);
  return [];
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function walk(dir) {
  /** @type {string[]} */
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (/\.(tsx?|css)$/.test(entry.name)) files.push(full);
  }
  return files;
}

/**
 * Every design problem under src/.
 * @param {string} [root] pixa/
 * @returns {Problem[]}
 */
export function checkProject(root = PIXA_ROOT) {
  return walk(path.join(root, 'src'))
    .sort()
    .flatMap((full) => checkSource(path.relative(root, full).split(path.sep).join('/'), readFileSync(full, 'utf8')));
}

/**
 * @param {Problem[]} problems
 * @returns {string}
 */
export function formatProblems(problems) {
  if (problems.length === 0) return 'check-design: no problems.';
  const lines = problems.map((problem) => `${problem.file}:${problem.line}:${problem.column}  ${problem.rule}  ${problem.message}`);
  return `${lines.join('\n')}\n\ncheck-design: ${problems.length} problem${problems.length === 1 ? '' : 's'}. The rules are in docs/design/direction.md and src/design/README.md.`;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (isMain) {
  const problems = checkProject();
  const output = formatProblems(problems);
  if (problems.length > 0) {
    console.error(output);
    process.exitCode = 1;
  } else {
    console.log(output);
  }
}
