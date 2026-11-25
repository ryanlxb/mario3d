// A1：跳跃期间每 5 tick 生成一张残影，count 从 0 单调增到 4。
//
// 对应 specs/44/spec.md A1，并覆盖场景 S2（最短跳跃至少 1 张）、S5（由模拟
// tick 驱动、与渲染帧率无关）、S6（非跳跃离地不生成残影）。
//
// 断言的是“可观测的返回结构”：update() 返回的 { active, count }、ghosts()
// 的数量。不 mock 被测逻辑 —— 直接驱动真实的 src/render/trail.js 状态机。

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeTrail,
  snapAt,
  JUMP,
  LAND,
  assertTrailState,
} from './helpers.mjs';

test('A1 起跳后 count 从 0 单调增到 4，且每 5 tick 恰好新增一张', async () => {
  const trail = await makeTrail();

  // 起跳那一 tick：active 为真、count 仍为 0 —— 第一张在 +5 tick 才出现。
  const atJump = trail.update(snapAt(0), JUMP);
  assertTrailState(atJump, 'A1@0');
  assert.equal(atJump.active, true, '起跳后 active 应为 true');
  assert.equal(atJump.count, 0, '起跳那一 tick 不应立即生成残影（count 应从 0 开始）');

  const spawnTicks = [];
  let prev = 0;
  for (let tick = 1; tick <= 20; tick += 1) {
    const state = trail.update(snapAt(tick), []);
    assertTrailState(state, `A1@${tick}`);
    assert.ok(state.count >= prev, `count 不应回退：tick ${tick} ${prev} -> ${state.count}`);
    if (state.count > prev) {
      assert.equal(state.count, prev + 1, `每 tick 最多新增一张：tick ${tick}`);
      spawnTicks.push(tick);
    }
    prev = state.count;
    assert.ok(state.count <= 4, `同时最多 4 张：tick ${tick} -> ${state.count}`);
  }
  assert.deepEqual(
    spawnTicks,
    [5, 10, 15, 20],
    `残影应在起跳后每 5 tick 生成一张，实际生成 tick：${spawnTicks}`,
  );
  assert.equal(prev, 4, '20 tick 后应恰好 4 张');

  // 第 4 张之后不再增长（长时间空中仍只有 4 张）。
  for (let tick = 21; tick <= 60; tick += 1) {
    const state = trail.update(snapAt(tick), []);
    assert.equal(state.count, 4, `第 4 张之后不应再生成：tick ${tick}`);
  }
});

test('A1 S5 一次跨多 tick 的 update 仍按 tick 补齐（帧率无关）', async () => {
  const trail = await makeTrail();
  trail.update(snapAt(0), JUMP);
  // 模拟 30fps 渲染：一帧覆盖 20 个 120Hz 固定步。生成必须由 tick 驱动，
  // 因此一次 update 就应补齐到 4 张，而不是“每渲染帧一张”。
  const state = trail.update(snapAt(20), []);
  assertTrailState(state, 'A1-S5');
  assert.equal(
    state.count,
    4,
    '跨 20 tick 的一帧应补齐 4 张 —— 生成由模拟 tick 驱动，不由渲染帧驱动',
  );
});

test('A1 同一 tick 重复 update 不会重复生成（幂等）', async () => {
  const trail = await makeTrail();
  trail.update(snapAt(0), JUMP);
  trail.update(snapAt(5), []);
  const again = trail.update(snapAt(5), []); // 同一 stepCount 再调一次
  assert.equal(again.count, 1, '同一 tick 重复 update 不应新增残影');
  assert.equal(trail.ghosts().length, 1, 'ghosts() 数量与 count 应一致');
});

test('A1 S2 最短跳跃（早落）至少 1 张残影，且落地后 300ms 内清零', async () => {
  const trail = await makeTrail();
  trail.update(snapAt(0), JUMP);

  let peak = 0;
  for (let tick = 1; tick <= 8; tick += 1) {
    const state = trail.update(snapAt(tick), tick === 8 ? LAND : []);
    peak = Math.max(peak, state.count);
  }
  assert.ok(peak >= 1, `点按最短跳跃应至少出现 1 张残影，实际峰值 ${peak}`);

  let state = null;
  for (let tick = 9; tick <= 8 + 36; tick += 1) {
    state = trail.update(snapAt(tick), []);
  }
  assert.equal(state.count, 0, '最短跳跃落地后 300ms（36 tick）内残影应全部消失，不残留到下一次跳跃');
});

test('A1 S6 没有 jump 事件（走出平台边缘下落）不生成残影', async () => {
  const trail = await makeTrail();
  // 只有落地事件、没有起跳事件：拖尾只跟跳跃，不应出现任何残影。
  trail.update(snapAt(0), []);
  for (let tick = 1; tick <= 30; tick += 1) {
    const state = trail.update(snapAt(tick), tick === 20 ? LAND : []);
    assert.equal(state.count, 0, `非跳跃离地不应生成残影：tick ${tick}`);
    assert.equal(state.active, false, `非跳跃离地 active 应为 false：tick ${tick}`);
  }
});
