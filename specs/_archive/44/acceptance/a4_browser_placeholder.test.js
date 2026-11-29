// A4：placeholder 阶段残影可用，且全程不产生 console.error（浏览器检查）。
//
// 对应 specs/44/spec.md A4 与场景 S4，并通过真实页面验证 main.js 的接线：
//   view().effects.trail = { active, count } 可读、跳跃期间 count > 0。
//
// 由同目录 browser_trail_check.py 在 headless Chromium 里跑；两个阶段都验：
//   1. glTF 就绪（ready）
//   2. 模型加载失败降级为 placeholder（error）
// 任一阶段残影不出现、或出现 console.error，本测试即失败。

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('A4 placeholder 阶段残影可用且不产生 console.error', () => {
  const out = execFileSync('python3', [path.join(here, 'browser_trail_check.py')], {
    encoding: 'utf8',
    timeout: 240000,
  });
  assert.match(out, /TRAIL OK/);
});
