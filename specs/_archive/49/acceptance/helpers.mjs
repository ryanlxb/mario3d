// 卡 #49 验收草案共享工具。
//
// 草案目录 docs/reports/49-acceptance-draft/ 与冻结后 specs/49/acceptance/ 深度
// 相同（parents[3] 都是仓库根），promote 后相对路径无需修改。
//
// 测量由同目录 browser_draw_check.py 在 headless Chromium 里完成：真实页面
// （src/main.js 接线）逐帧读 `__MARIO3D__.metrics().drawCalls`，不 mock 任何
// 被测逻辑。本模块只负责：跑一次测量（进程内缓存，避免每个判据重复启动
// 浏览器）、提供阈值常量、跑冻结的 #44 验收做回归。

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../../..');

// 硬门禁：art-direction §9 / ART-03（任意一帧 drawCalls ≤ 120）。
export const DRAW_BUDGET = 120;
// #44 冻结口径：残影相对同场景无残影的增量 ≤ 4。
export const GHOST_DELTA_BUDGET = 4;

export const STAGES = ['ready', 'placeholder'];

let cached = null;

// 跑一次浏览器测量并缓存（同一 node 进程内只启动一次 Chromium）。
export function measure() {
  if (cached) return cached;
  const script = path.join(here, 'browser_draw_check.py');
  const res = spawnSync('python3', [script], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 300000,
  });
  if (res.error) {
    assert.fail(`无法启动浏览器测量（python3 + playwright）：${res.error.message}`);
  }
  if (res.status !== 0) {
    assert.fail(
      `浏览器测量失败（exit=${res.status}）——验收无法判定，非“通过”：\n`
      + `stdout:\n${res.stdout}\nstderr:\n${res.stderr}`,
    );
  }
  const line = String(res.stdout)
    .split('\n')
    .find((item) => item.startsWith('DRAW_CHECK_JSON '));
  assert.ok(line, `测量输出缺少 DRAW_CHECK_JSON 行：\n${res.stdout}`);
  cached = JSON.parse(line.slice('DRAW_CHECK_JSON '.length));
  return cached;
}

// 跑一批 node:test 文件，返回 {status, stdout, stderr}。供回归闸门使用。
//
// 关键：本函数自身已在 `node --test` 子进程里运行，环境里带着
// NODE_TEST_CONTEXT=child-v8。若原样传给子进程，node:test 会判定为「测试文件
// 内递归调用 run()」而**直接跳过并 exit 0** —— 闸门会假绿。必须清掉该变量，
// 让子进程成为独立的一次测试运行。
export function runNodeTests(files) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;
  const res = spawnSync(
    process.execPath,
    ['--test', '--test-concurrency=1', ...files],
    { cwd: ROOT, encoding: 'utf8', timeout: 300000, env },
  );
  // 防假绿：若子进程被 node:test 递归跳过（或根本没跑出测试），即使 exit=0
  // 也不能算通过。
  const combined = `${res.stdout}\n${res.stderr}`;
  if (res.status === 0 && (
    combined.includes('skipping running files')
    || !/# pass \d+/.test(String(res.stdout))
  )) {
    assert.fail(
      '子测试未真正运行（疑似 node:test 递归跳过或空输出），拒绝判为通过：\n'
      + combined,
    );
  }
  return res;
}

// 形状校验：把“测量缺失/字段缺位”与“判据不达标”区分开，失败信息更可读。
export function assertStageShape(stage, label) {
  assert.ok(stage && typeof stage === 'object', `${label}: 缺少 ${label} 阶段数据`);
  for (const key of ['baseline', 'maxCalls', 'sawCount4', 'sawAfterClear']) {
    assert.ok(
      key in stage,
      `${label}: 测量结果缺少字段 ${key}（browser_draw_check.py 未产出有效数据）`,
    );
  }
}
