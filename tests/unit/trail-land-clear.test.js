// 卡 #56：跑动时不出现残影。
//
// 根因不在“跑动状态会生成残影”（起跳前的地面帧一直是 count=0），而在
// 落地后 #44 允许残影再保留 300ms（36 tick）：这 0.3 秒里玩家已经在地面
// 继续跑动，空中快照的残影就留在身后，看起来像跑步拖影。
//
// 本文件钉住新的可观测契约：
//   - 落地那一 tick 起 count 必须为 0（不再等 300ms）；
//   - 落地后继续跑动的地面帧 count 恒为 0；
//   - 空中段行为保持不变（每 5 tick 一张、最多 4 张、透明度递减）。

import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrail } from '../../src/render/trail.js';

const JUMP = Object.freeze([{ type: 'jump' }]);
const LAND = Object.freeze([{ type: 'land' }]);

function snap(stepCount, position = { x: 0, y: 0, z: 0 }) {
  return { stepCount, player: { ...position } };
}

test('#56 跳跃落地当 tick 起 count 立即归零（不再保留 300ms）', () => {
  const trail = createTrail();

  trail.update(snap(0), JUMP);
  for (let tick = 1; tick <= 20; tick += 1) trail.update(snap(tick), []);
  assert.equal(trail.ghosts().length, 4, '落地前空中应有 4 张残影');

  const atLand = trail.update(snap(21), LAND);
  assert.equal(atLand.count, 0, '落地那一 tick 起 count 必须为 0');
  assert.equal(atLand.active, false, '落地且无残影时 active 必须为 false');
  assert.equal(trail.ghosts().length, 0, '落地那一 tick 起 ghosts() 必须为空');
});

test('#56 落地后继续跑动：所有地面帧 count 恒为 0', () => {
  const trail = createTrail();

  trail.update(snap(0), JUMP);
  for (let tick = 1; tick <= 20; tick += 1) trail.update(snap(tick), []);
  trail.update(snap(21), LAND);

  // 落地后继续向前跑动（player 位置每 tick 前进），影不得重新出现。
  for (let tick = 22; tick <= 90; tick += 1) {
    const state = trail.update(snap(tick, { x: (tick - 21) * 0.05, y: 0, z: 0 }), []);
    assert.equal(state.count, 0, `落地后跑动第 ${tick} tick 不应有残影`);
    assert.equal(state.active, false, `落地后跑动第 ${tick} tick active 应为 false`);
  }
  assert.equal(trail.ghosts().length, 0, '整段落地后跑动都不应留下残影');
});

test('#56 最短跳跃（点按）落地当 tick 也清零', () => {
  const trail = createTrail();

  trail.update(snap(0), JUMP);
  for (let tick = 1; tick <= 4; tick += 1) trail.update(snap(tick), []);
  const firstGhost = trail.update(snap(5), []);
  assert.equal(firstGhost.count, 1, '起跳 +5 tick 应出现第 1 张残影');

  const atLand = trail.update(snap(6), LAND);
  assert.equal(atLand.count, 0, '最短跳跃落地那一 tick 起 count 也应为 0');
  assert.equal(trail.ghosts().length, 0);
});

test('#56 空中段行为不变：+5/+10/+15/+20 各一张、最多 4 张、透明度递减', () => {
  const trail = createTrail();
  trail.update(snap(0), JUMP);
  assert.equal(trail.ghosts().length, 0, '起跳 tick 不生成残影（C4）');

  const seen = [];
  for (let tick = 1; tick <= 60; tick += 1) {
    const state = trail.update(snap(tick), []);
    seen.push(state.count);
    assert.ok(state.count <= 4, `空中同时最多 4 张：tick ${tick} -> ${state.count}`);
  }
  // 第 1..20 tick 依次在 +5/+10/+15/+20 增长到 1/2/3/4；之后保持 4。
  assert.deepEqual(seen.slice(0, 21), [
    0, 0, 0, 0, 1,
    1, 1, 1, 1, 2,
    2, 2, 2, 2, 3,
    3, 3, 3, 3, 4,
    4,
  ], '空中生成节奏应保持每 5 tick 一张');
  for (let i = 21; i < seen.length; i += 1) {
    assert.equal(seen[i], 4, `第 4 张之后不再生成：tick ${i + 1}`);
  }

  const ghosts = trail.ghosts();
  assert.equal(ghosts.length, 4);
  for (let i = 1; i < ghosts.length; i += 1) {
    assert.ok(
      ghosts[i].opacity < ghosts[i - 1].opacity,
      `第 ${i + 1} 张应比第 ${i} 张更淡：${ghosts[i - 1].opacity} -> ${ghosts[i].opacity}`,
    );
  }
});

test('#56 无 jump 事件的落地（走出平台）不生成残影', () => {
  const trail = createTrail();
  for (let tick = 0; tick <= 30; tick += 1) {
    const state = trail.update(snap(tick), tick === 20 ? LAND : []);
    assert.equal(state.count, 0, `非跳跃离地不应生成残影：tick ${tick}`);
    assert.equal(state.active, false);
  }
});

test('#56 落地清空后再起跳，仍能正常生成 4 张', () => {
  const trail = createTrail();
  trail.update(snap(0), JUMP);
  for (let tick = 1; tick <= 20; tick += 1) trail.update(snap(tick), []);
  trail.update(snap(21), LAND);

  // 地面跑动一段后再次起跳。
  for (let tick = 22; tick <= 30; tick += 1) trail.update(snap(tick), []);
  trail.update(snap(31), JUMP);
  let state = null;
  for (let tick = 32; tick <= 51; tick += 1) state = trail.update(snap(tick), []);

  assert.equal(state.count, 4, '第二次跳跃空中仍应生成 4 张残影');
  assert.equal(state.active, true);
});
