// A2：残影透明度按生成顺序递减；落地后 ≤300ms 内 count 归零。
//
// 对应 specs/44/spec.md A2。
//
// 注：spec 的 A2 写“并断言材质 opacity”，但同一行又标注“自动化，纯状态机
// 模块”。纯状态机不持有 three 材质，因此这里断言状态机暴露的 ghost.opacity
// 字段（第 1 张最不透明、第 4 张最淡），并由 A4 的浏览器检查兜住“适配层把
// opacity 写进材质”这一环。这处口径冲突见 README。

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeTrail,
  snapAt,
  JUMP,
  LAND,
  assertTrailState,
} from './helpers.mjs';

test('A2 4 张残影的透明度按生成顺序严格递减', async () => {
  const trail = await makeTrail();
  trail.update(snapAt(0), JUMP);
  for (let tick = 1; tick <= 20; tick += 1) trail.update(snapAt(tick), []);

  const ghosts = trail.ghosts();
  assert.equal(ghosts.length, 4, '应有 4 张残影');
  for (const [index, ghost] of ghosts.entries()) {
    assert.equal(typeof ghost.opacity, 'number', `ghosts()[${index}].opacity 应为数字`);
    assert.ok(
      ghost.opacity > 0 && ghost.opacity <= 1,
      `第 ${index + 1} 张 opacity 应在 (0, 1]：${ghost.opacity}`,
    );
  }
  for (let i = 1; i < ghosts.length; i += 1) {
    assert.ok(
      ghosts[i].opacity < ghosts[i - 1].opacity,
      `第 ${i + 1} 张应比第 ${i} 张更淡：${ghosts[i - 1].opacity} -> ${ghosts[i].opacity}`
      + '（第 1 张最不透明、第 4 张最淡）',
    );
  }
});

test('A2 落地后 ≤300ms（36 tick）内 count 归零、active 转 false', async () => {
  const trail = await makeTrail();
  trail.update(snapAt(0), JUMP);
  for (let tick = 1; tick <= 20; tick += 1) trail.update(snapAt(tick), []);

  // 落地前（仍在空中）残影应保持 4 张 —— 证明清零由 land 事件驱动，
  // 而不是单纯按生成后计时淡出。
  for (let tick = 21; tick <= 29; tick += 1) {
    const state = trail.update(snapAt(tick), []);
    assertTrailState(state, `A2-pre-land@${tick}`);
    assert.equal(state.count, 4, `落地前残影不应提前消失：tick ${tick}`);
  }

  const LAND_TICK = 30;
  let state = trail.update(snapAt(LAND_TICK), LAND);
  assertTrailState(state, 'A2-land');
  for (let tick = LAND_TICK + 1; tick <= LAND_TICK + 36; tick += 1) {
    state = trail.update(snapAt(tick), []);
  }
  assert.equal(state.count, 0, '落地后 300ms（36 tick）内 count 应为 0');
  assert.equal(state.active, false, '残影全部消失后 active 应为 false');
  assert.equal(trail.ghosts().length, 0, '残影全部消失后 ghosts() 应为空');
});
