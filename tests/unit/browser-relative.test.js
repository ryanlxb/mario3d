// Card #37 ⑤: camera-relative input through the real factory path (Playwright).
// The Node adapter tests prove the math; this proves main.js actually wires it
// (correct yaw source, latch, reset) against a live browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('卡 #37 浏览器：W/A/S 相机相对直线与相机收敛、重开清锁存', () => {
  const out = execFileSync('python3', [path.join(here, 'browser_relative_check.py')], {
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.match(out, /RELATIVE OK/);
});
