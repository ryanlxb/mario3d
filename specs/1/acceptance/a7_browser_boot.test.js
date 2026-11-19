import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('A7 浏览器启动、WebGL、输入与无外部请求', () => {
  const out = execFileSync('python3', [path.join(here, 'browser_check.py')], {
    encoding: 'utf8', timeout: 180000,
  });
  assert.match(out, /A7 OK/);
});
