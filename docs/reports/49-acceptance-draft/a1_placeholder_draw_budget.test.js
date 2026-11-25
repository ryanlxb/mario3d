// A1（placeholder）：跳跃中 4 张残影同时可见的任意一帧，drawCalls ≤ 120。
//
// 对应 specs/49/spec.md 目标 1 / 场景 S1 / 判据 A1。
//
// 断言的是真实页面（src/main.js 接线 → renderer.info.render.calls）逐帧采样
// 的最大值，不 mock 渲染逻辑。基线（无残影）数值一并记录，供 A3 与报告使用。
//
// ⚠️ 当前实现（#49 未修复）实测 placeholder 最大 116 ≤ 120 —— 本判据在未修复
// 基线上就是绿的，对 placeholder 不具区分力；真正区分修复前后的是 A3（增量
// ≤4）。这是 spec 静态估算（≈121）与实测不符造成的，见 README「待澄清的
// spec 冲突」C1。保留 A1 是因为它是 ART-03 的绝对硬门禁。

import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, assertStageShape, DRAW_BUDGET } from './helpers.mjs';

test('A1 placeholder 跳跃中任意帧 drawCalls ≤ 120，并记录实测基线', () => {
  const stage = measure().placeholder;
  assertStageShape(stage, 'placeholder');

  assert.equal(
    stage.sawCount4,
    true,
    '测量必须覆盖到「4 张残影同时可见」的帧，否则无法验证最坏情况',
  );
  assert.equal(
    typeof stage.baseline,
    'number',
    'A1 要求记录实测基线（无残影时的 drawCalls）',
  );
  assert.ok(
    stage.maxCalls <= DRAW_BUDGET,
    `placeholder 跳跃中最大 drawCalls=${stage.maxCalls} 超过 ART-03 预算 ${DRAW_BUDGET}`
    + `（基线=${stage.baseline}，4 张帧=${stage.maxCallsAtCount4}）`,
  );

  console.log(
    `[A1] placeholder baseline=${stage.baseline}`
    + ` maxCalls=${stage.maxCalls} count4=${stage.maxCallsAtCount4} delta=${stage.delta}`,
  );
});
