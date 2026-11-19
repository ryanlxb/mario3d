import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { FLAT, clone } from './helpers.mjs';

function fall(w) {
  w.player.y = -11;
  for (let i = 0; i < 120 * 0.6; i++) step(w, {}, 1 / 120);
}

test('A6 重生 2 次后按 R 完全复位', () => {
  const w = createWorld(clone(FLAT));
  fall(w); fall(w);
  assert.equal(snapshot(w).respawns, 2);
  step(w, { right: true }, 1 / 120);
  step(w, { restart: true }, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.state, 'running');
  assert.equal(s.respawns, 0);
  assert.equal(s.elapsedMs, 0);
  assert.ok(Math.abs(s.player.x - FLAT.spawn.x) < 1e-6);
  assert.ok(Math.abs(s.player.y - FLAT.spawn.y) < 1e-6);
  assert.equal(s.player.vx, 0);
  assert.equal(s.player.vy, 0);
  assert.equal(s.player.vz, 0);
});
