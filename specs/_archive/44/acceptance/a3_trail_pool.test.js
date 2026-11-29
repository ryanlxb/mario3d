// A3：实例池上限 8；连续 20 次跳跃后实例数不变（池复用，不产生新分配）。
//
// 对应 specs/44/spec.md A3 与场景 S3。
//
// 关键点：断言 stats().allocated 在第一次跳稳定之后**不再增长**。若实现每次
// 生成都 new 一个 Mesh，allocated 会随跳跃次数线性上涨 —— 这条断言就会变红。

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeTrail,
  snapAt,
  JUMP,
  LAND,
  assertStats,
} from './helpers.mjs';

test('A3 池上限 8：连续 20 次跳跃后实例数不增长', async () => {
  const trail = await makeTrail();
  let firstAllocated = null;

  for (let cycle = 0; cycle < 20; cycle += 1) {
    const base = cycle * 100;

    trail.update(snapAt(base), JUMP);
    for (let d = 1; d <= 20; d += 1) {
      const state = trail.update(snapAt(base + d), []);
      assert.ok(state.count <= 4, `单次跳跃同时残影应 ≤4：tick ${base + d} -> ${state.count}`);
      const stats = trail.stats();
      assertStats(stats, `A3@${base + d}`);
      assert.ok(stats.allocated <= 8, `实例数应 ≤8：${stats.allocated}`);
      assert.ok(stats.live <= 4, `活动残影应 ≤4：${stats.live}`);
    }

    trail.update(snapAt(base + 20), LAND);
    for (let d = 21; d <= 56; d += 1) trail.update(snapAt(base + d), []); // 等待 300ms 清除

    const stats = trail.stats();
    assertStats(stats, `A3-end-${cycle}`);
    assert.equal(stats.live, 0, `第 ${cycle + 1} 次跳跃结束后应无活动残影`);
    assert.ok(stats.allocated <= 8, `第 ${cycle + 1} 次跳跃后实例数 ${stats.allocated} 超过池上限 8`);
    assert.ok(stats.poolSize <= 8, `第 ${cycle + 1} 次跳跃后池大小 ${stats.poolSize} 超过上限 8`);

    if (firstAllocated === null) firstAllocated = stats.allocated;
    assert.equal(
      stats.allocated,
      firstAllocated,
      `实例数应保持不变（池复用）：第 ${cycle + 1} 次=${stats.allocated}，首次=${firstAllocated}`,
    );
  }

  assert.ok(firstAllocated <= 8, `池常驻实例数 ${firstAllocated} 不应超过 8`);
});
