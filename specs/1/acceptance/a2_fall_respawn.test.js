import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { FLAT, clone } from './helpers.mjs';

test('A2 坠落进入 respawning，0.5s 后回出生点并计数', () => {
  const w = createWorld(clone(FLAT));
  w.player.x = 100; w.player.y = 5; w.player.vy = 0;
  let seen = false;
  for (let i = 0; i < 120 * 3; i++) {
    step(w, {}, 1 / 120);
    if (snapshot(w).state === 'respawning') { seen = true; break; }
  }
  assert.ok(seen, '应进入 respawning');
  // 重生期间输入必须被忽略：位置停在坠落点
  for (let i = 0; i < 120 * 0.45; i++) step(w, { right: true }, 1 / 120);
  assert.equal(snapshot(w).player.x, 100);
  // 空输入完成剩余的重生计时
  for (let i = 0; i < 120 * 0.1; i++) step(w, {}, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.state, 'running');
  assert.equal(s.respawns, 1);
  assert.ok(Math.abs(s.player.x - FLAT.spawn.x) < 1e-6);
  assert.equal(s.player.vx, 0);
  assert.equal(s.player.vy, 0);
});

test('A2b 终点 xz 下方坠落不得判赢', () => {
  const w = createWorld(clone(FLAT));
  w.player.x = FLAT.goal.x; w.player.z = FLAT.goal.z;
  w.player.y = -10.5; w.player.vy = -30;
  step(w, {}, 1 / 120);
  assert.notEqual(snapshot(w).state, 'won');
  assert.equal(snapshot(w).state, 'respawning');
});
