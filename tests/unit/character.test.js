import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('A11/A12 浏览器：四态动画切换 + 角色加载成功', () => {
  const out = execFileSync('python3', [path.join(here, 'browser_character_check.py')], {
    encoding: 'utf8', timeout: 180000,
  });
  assert.match(out, /CHARACTER OK/);
});

test('A13 浏览器：模型加载失败时降级，不报 console.error', () => {
  const out = execFileSync(
    'python3',
    [path.join(here, 'browser_character_check.py'), '--fail-model'],
    { encoding: 'utf8', timeout: 180000 },
  );
  assert.match(out, /CHARACTER OK/);
});

test('A14 浏览器：全程零外部请求（含 GLTFLoader/GLB）', () => {
  const out = execFileSync(
    'python3',
    [path.join(here, 'browser_character_check.py'), '--only-network'],
    { encoding: 'utf8', timeout: 180000 },
  );
  assert.match(out, /CHARACTER OK/);
});
