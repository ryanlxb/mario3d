import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { FLAT, clone, finiteSnapshot } from './helpers.mjs';

test('A5 左右抵消、空中跳跃无效、状态量有限', () => {
  const w = createWorld(clone(FLAT));
  for (let i = 0; i < 120; i++) step(w, { left: true, right: true }, 1 / 120);
  assert.ok(Math.abs(snapshot(w).player.x - FLAT.spawn.x) <= 0.01);
  assert.ok(finiteSnapshot(snapshot(w)));

  const w2 = createWorld(clone(FLAT));
  w2.player.y = 5; w2.player.vy = 0;
  step(w2, { jump: true }, 1 / 120);
  assert.ok(snapshot(w2).player.vy <= 0.01, '空中按键不得产生向上速度');
});
