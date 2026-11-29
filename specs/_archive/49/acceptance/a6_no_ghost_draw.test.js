// A6：无残影时不新增 draw call；池上限与复用仍成立。
//
// 对应 specs/49/spec.md 目标 5 / 场景 S4 / 判据 A6。
//
// 第一半（浏览器实跑，可观测）：
//   - 跳跃中 count=0 的帧（第一张残影尚未生成）drawCalls 必须等于起跳前基线；
//   - 落地后残影清零（count=0 且 active=false）drawCalls 必须回到基线。
//   二者证明「隐藏的残影槽位不产生 draw call」。若实现把空池/隐藏残影仍然
//   渲染（例如常驻 InstancedMesh 且 instanceCount=0 仍提交绘制），这里会变红。
//
// 第二半（沿用 #44 A3）：池上限 8、连续 20 次跳跃实例数不增长 —— 直接重跑
// specs/44/acceptance/a3_trail_pool.test.js（只读）。
//
// 非空转证据：该判据在未修复基线上是绿的（隐藏槽位当前确实不出 draw call），
// 它是防「为实现 ≤4 而留下常驻可见残影/空池空转」的回归闸门。

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  measure,
  assertStageShape,
  runNodeTests,
  STAGES,
} from './helpers.mjs';

test('A6 无残影时 drawCalls 回到基线（两阶段）', () => {
  const data = measure();
  const failures = [];

  for (const name of STAGES) {
    const stage = data[name];
    assertStageShape(stage, name);
    console.log(
      `[A6] ${name} baseline=${stage.baseline}`
      + ` afterClear=${stage.afterClearCalls} takeoff=${JSON.stringify(stage.takeoffCalls)}`,
    );

    if (!stage.sawAfterClear) {
      failures.push(`${name}: 未观察到「残影清零后」的帧（count=0 且 active=false），无法判定`);
      continue;
    }
    if (stage.afterClearCalls !== stage.baseline) {
      failures.push(
        `${name}: 残影清零后 drawCalls=${stage.afterClearCalls} 未回到基线 ${stage.baseline}`
        + ' —— 隐藏的残影仍在产生 draw call',
      );
    }

    // 跳跃中第一张残影生成前的帧：也不得新增 draw call。
    for (const calls of stage.takeoffCalls) {
      if (calls !== stage.baseline) {
        failures.push(
          `${name}: 跳跃中 count=0 帧 drawCalls=${calls} 与基线 ${stage.baseline} 不符`
          + ' —— 未生成残影时不应新增 draw call',
        );
      }
    }
  }

  assert.equal(failures.length, 0, `无残影时仍新增 draw call：\n${failures.join('\n')}`);
});

test('A6 池上限与复用：#44 A3 仍通过', () => {
  const res = runNodeTests(['specs/44/acceptance/a3_trail_pool.test.js']);
  assert.equal(
    res.status,
    0,
    '复用 #44 A3 失败 —— 池上限/复用行为回归：\n'
    + `status=${res.status}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`,
  );
});
