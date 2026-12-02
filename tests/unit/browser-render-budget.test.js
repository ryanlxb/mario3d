// ISS-04 / #66: spawn-scene render budget gate (ADR 0004 V1 + V3), via
// Playwright. The filename contains `browser`, so scripts/verify.sh moves it to
// the SKIP list (not a failure) when the python3 playwright package is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('ISS-04 浏览器：出生点 drawCalls ≤ 120 且 triangles ≤ 60000', () => {
  const out = execFileSync(
    'python3',
    [path.join(here, 'browser_render_budget_check.py')],
    { encoding: 'utf8', timeout: 180000 },
  );
  assert.match(out, /RENDER BUDGET OK/);
});
