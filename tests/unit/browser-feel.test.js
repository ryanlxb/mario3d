// R1-A7 ②④: browser feedback latency and no-console-error, via Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('R1-A7 浏览器：keydown 后 ≤ 2 rAF 反映、无二段跳、无 console.error', () => {
  const out = execFileSync('python3', [path.join(here, 'browser-feel-check.py')], {
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.match(out, /FEEL OK/);
});
