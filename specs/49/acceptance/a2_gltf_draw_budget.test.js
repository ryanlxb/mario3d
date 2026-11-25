// A2（glTF ready）：跳跃中 4 张残影同时可见的任意一帧，drawCalls ≤ 120。
//
// 对应 specs/49/spec.md 目标 1 / 场景 S2 / 判据 A2。
//
// 未修复实现实测 231（基线 111，+120），本判据现在为红 —— 这是预期的：
// 残影每张克隆整个 Player group（14 mesh / 6 材质），越线严重。

import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, assertStageShape, DRAW_BUDGET } from './helpers.mjs';

test('A2 glTF ready 跳跃中任意帧 drawCalls ≤ 120', () => {
  const stage = measure().ready;
  assertStageShape(stage, 'ready');

  assert.equal(
    stage.sawCount4,
    true,
    '测量必须覆盖到「4 张残影同时可见」的帧，否则无法验证最坏情况',
  );
  assert.ok(
    stage.maxCalls <= DRAW_BUDGET,
    `glTF ready 跳跃中最大 drawCalls=${stage.maxCalls} 超过 ART-03 预算 ${DRAW_BUDGET}`
    + `（基线=${stage.baseline}，4 张帧=${stage.maxCallsAtCount4}）`,
  );

  console.log(
    `[A2] ready baseline=${stage.baseline}`
    + ` maxCalls=${stage.maxCalls} count4=${stage.maxCallsAtCount4} delta=${stage.delta}`,
  );
});
