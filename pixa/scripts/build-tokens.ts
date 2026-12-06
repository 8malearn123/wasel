/**
 * Writes src/design/tokens.css from src/design/tokens.ts.
 *
 *   npm run tokens
 *
 * Runs on bare Node with type stripping (Node 22.18+ has it on by default; the
 * npm script passes the flag for earlier 22.x).
 */
import { writeFileSync } from 'node:fs';
import { renderTokensCss } from '../src/design/tokens.ts';

const target = new URL('../src/design/tokens.css', import.meta.url);
writeFileSync(target, renderTokensCss());
console.log(`wrote ${target.pathname}`);
