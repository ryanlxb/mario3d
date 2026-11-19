import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { FLAT, clone } from './helpers.mjs';

test('A1 从出生点走到终点后 elapsedMs 停止增长', () => {
  const w = createWorld(clone(FLAT));
  for (let i = 0; i < 60 * 120; i++) step(w, { right: true }, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.state, 'won');
  const t = s.elapsedMs;
  step(w, { right: true }, 1 / 120);
  assert.equal(snapshot(w).elapsedMs, t);
});
