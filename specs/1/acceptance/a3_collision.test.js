import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { HIGH, clone } from './helpers.mjs';

const TOP = 2.0;

test('A3 落在平台顶面且高速不穿透', () => {
  const w = createWorld(clone(HIGH));
  for (let i = 0; i < 120 * 2; i++) step(w, {}, 1 / 120);
  const s = snapshot(w);
  assert.ok(Math.abs(s.player.y - (TOP + 0.8)) <= 0.01, `y=${s.player.y}`);
  assert.equal(s.player.vy, 0);

  const w2 = createWorld(clone(HIGH));
  w2.player.y = 20; w2.player.vy = -20;
  for (let i = 0; i < 120 * 2; i++) step(w2, {}, 1 / 120);
  const s2 = snapshot(w2);
  assert.ok(Math.abs(s2.player.y - (TOP + 0.8)) <= 0.01, `high y=${s2.player.y}`);
  assert.equal(s2.player.vy, 0);
});
