import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('browser: view() camera tracks the player, resize reprojects, respawn hides character', () => {
  const out = execFileSync('python3', [path.join(here, 'browser_camera_check.py')], {
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.match(out, /CAMERA OK/);
});
