import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../src/sim/index.js';

const LEVEL = {
  spawn: { x: 0, y: 0.8, z: 0 },
  goal: { x: 20, y: 0, z: 0, r: 1.5 },
  platforms: [{ x: 10, y: -0.5, z: 0, w: 40, h: 1, d: 10 }],
};

test('createWorld exposes the snapshot contract', () => {
  const s = snapshot(createWorld(structuredClone(LEVEL)));
  assert.equal(s.state, 'running');
  assert.equal(s.stepCount, 0);
  assert.equal(s.respawns, 0);
  assert.equal(s.elapsedMs, 0);
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) {
    assert.ok(Number.isFinite(s.player[k]), k);
  }
  step(createWorld(structuredClone(LEVEL)), { right: true }, 1 / 120);
});
