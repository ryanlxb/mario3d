// A3：残影相对「同场景、同一时刻无残影」的 drawCalls 增量 ≤ 4。
//
// 对应 specs/49/spec.md 目标 2 / 判据 A3。#44 冻结口径：+4（4 张残影）。
//
// 测量方式（浏览器实跑）：在 level1 出生点原地起跳。
//   baseline        = 起跳前静止（count=0）的 drawCalls；
//   maxCallsAtCount4= 4 张残影同时可见帧的最大 drawCalls；
//   delta           = 二者之差。
// 同场景原地起跳、相机水平位置不变，实测该场景 draw call 只随残影数量变化
// （逐帧稳定），因此减去基线即可隔离残影的增量。
//
// 两阶段都收集结果再统一断言，避免 ready 红时掩盖 placeholder 的数值。
//
// 未修复实现：ready +120、placeholder +28 —— 本判据为红。

import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, assertStageShape, STAGES, GHOST_DELTA_BUDGET } from './helpers.mjs';

test('A3 残影增量 ≤ 4（placeholder 与 glTF ready 两阶段）', () => {
  const data = measure();
  const failures = [];

  for (const name of STAGES) {
    const stage = data[name];
    assertStageShape(stage, name);
    console.log(
      `[A3] ${name} baseline=${stage.baseline}`
      + ` count4=${stage.maxCallsAtCount4} delta=${stage.delta}`,
    );

    if (!stage.sawCount4) {
      failures.push(`${name}: 未覆盖到 4 张残影同时可见的帧，无法测量最坏增量`);
      continue;
    }
    if (stage.baselineMin !== stage.baselineMax) {
      failures.push(
        `${name}: 起跳前基线不稳定（${stage.baselineMin}..${stage.baselineMax}），`
        + '增量测量不可信 —— 需固定机位/场景后重测',
      );
      continue;
    }
    if (typeof stage.delta !== 'number') {
      failures.push(`${name}: 未计算出残影增量`);
      continue;
    }
    if (stage.delta > GHOST_DELTA_BUDGET) {
      failures.push(
        `${name}: 残影增量=${stage.delta}`
        + `（基线 ${stage.baseline} → 4 张 ${stage.maxCallsAtCount4}）`
        + ` 超过 #44 冻结口径 ${GHOST_DELTA_BUDGET}`,
      );
    }
  }

  assert.equal(failures.length, 0, `残影增量超出预算：\n${failures.join('\n')}`);
});
