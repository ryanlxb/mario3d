// Contract §1: src/sim/** must stay free of DOM / three / time / RNG imports so
// the simulation can be imported directly from Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const simDir = path.resolve(here, '../../src/sim');

const FORBIDDEN = [
  { pattern: /from\s+['"]three['"]/, why: "imports 'three'" },
  { pattern: /\bwindow\./, why: 'accesses window' },
  { pattern: /\bdocument\./, why: 'accesses document' },
  { pattern: /Date\.now/, why: 'uses Date.now' },
  { pattern: /performance\.now/, why: 'uses performance.now' },
  { pattern: /Math\.random/, why: 'uses Math.random' },
  { pattern: /\bfetch\s*\(/, why: 'uses fetch' },
];

// Strip line and block comments so prose like "the coyote window." does not
// trip the `window.` check.
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

test('src/sim/** has no DOM / three / time / RNG dependencies', () => {
  for (const file of readdirSync(simDir)) {
    if (!file.endsWith('.js')) continue;
    const src = stripComments(readFileSync(path.join(simDir, file), 'utf8'));
    for (const { pattern, why } of FORBIDDEN) {
      assert.doesNotMatch(src, pattern, `${file} ${why}`);
    }
  }
});
