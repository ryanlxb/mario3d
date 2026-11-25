// A4：#44 A1–A4 冻结验收不回归。
//
// 对应 specs/49/spec.md 判据 A4 的前半句与目标 3。
//
// 直接重跑 specs/44/acceptance/ 下四个冻结测试（只读，不修改）：
//   a1 生成节奏 / a2 透明度与清零 / a3 池上限与复用 / a4 placeholder 可用性。
// 任一失败 → 本测试红。这保证 #49 的改动没有破坏 #44 已冻结的行为。
//
// A4 的后半句「make verify 退出码 0」是**外层闸门**，不能写进这里：
// verify.sh 会自动发现 specs/*/acceptance/*.test.js，若在本文件里再调
// `make verify` 会递归。该闸门由 owner/CI 执行，`VERIFY.log` 首行须为
// `exit=0`（见 a4_verify_gate 说明与 README）。
//
// 说明（非空转证据）：本判据是回归闸门，当前为绿。它会在 dev 改动破坏 #44
// 任一冻结行为时变红；#44 套件本身在 #44 实现交付前是红的（见
// docs/reports/44-acceptance-draft/README.md），其区分力已由 #44 卡证明。

import test from 'node:test';
import assert from 'node:assert/strict';
import { runNodeTests } from './helpers.mjs';

const CARD_44_FILES = [
  'specs/44/acceptance/a1_trail_spawn_cadence.test.js',
  'specs/44/acceptance/a2_trail_opacity_clear.test.js',
  'specs/44/acceptance/a3_trail_pool.test.js',
  'specs/44/acceptance/a4_browser_placeholder.test.js',
];

test('A4 #44 A1–A4 冻结验收不回归', () => {
  const res = runNodeTests(CARD_44_FILES);
  assert.equal(
    res.status,
    0,
    '重跑 #44 冻结验收失败 —— #49 的改动回归了已冻结行为：\n'
    + `status=${res.status}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`,
  );
});
