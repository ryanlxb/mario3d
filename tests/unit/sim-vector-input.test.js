// Card #37 — simulation vector input path (v3 contract §3 / ADR 0003 §4.3).
//
// Criteria 4 & 5 of specs/37:
//   - sim does not read the camera: this file drives `step()` with pure world
//     vectors, no camera involved.
//   - old boolean path is bit-for-bit v1: driving the same boolean sequence
//     reproduces the legacy velocity, including the √2 diagonal (8.49 m/s).
//   - the vector path is capped at MOVE_SPEED on every axis combination: a
//     fixed world direction produces a straight line at 6.0 m/s, never 8.49.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { createWorld, step, snapshot } from '../../src/sim/index.js';
import { MOVE_SPEED } from '../../src/sim/tuning.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function flatLevel() {
  return {
    spawn: { x: 0, y: 0.8, z: 0 },
    goal: { x: 9999, y: 0, z: 0, r: 1 },
    platforms: [{ x: 0, y: -0.5, z: 0, w: 400, h: 1, d: 400 }],
  };
}

const DT = 1 / 120;

function run(input, ticks) {
  const world = createWorld(flatLevel());
  for (let i = 0; i < ticks; i += 1) step(world, input, DT);
  return snapshot(world);
}

// Drive every tick with the same input object; step() reads fields only.
function steadyVelocity(input) {
  const world = createWorld(flatLevel());
  for (let i = 0; i < 60; i += 1) step(world, input, DT); // 0.5 s: fully settled
  const p = snapshot(world).player;
  return { speed: Math.hypot(p.vx, p.vz), vx: p.vx, vz: p.vz };
}

test('C4: old boolean path keeps v1 semantics incl. the √2 diagonal', () => {
  const single = steadyVelocity({ right: true });
  assert.ok(Math.abs(single.speed - MOVE_SPEED) <= 1e-9, `straight=${single.speed}`);

  const diagonal = steadyVelocity({ right: true, forward: true });
  assert.ok(
    Math.abs(diagonal.speed - Math.SQRT2 * MOVE_SPEED) <= 1e-9,
    `boolean diagonal must stay ${Math.SQRT2 * MOVE_SPEED} m/s, got ${diagonal.speed}`,
  );
});

test('C5/CR-06: vector path is unit speed on every axis combination', () => {
  const directions = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [-Math.SQRT1_2, Math.SQRT1_2],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [-Math.SQRT1_2, -Math.SQRT1_2],
  ];
  for (const [moveX, moveZ] of directions) {
    const { speed } = steadyVelocity({ moveX, moveZ });
    assert.ok(
      Math.abs(speed - MOVE_SPEED) <= 1e-6,
      `vector (${moveX}, ${moveZ}) speed=${speed}, want ${MOVE_SPEED}`,
    );
    assert.ok(speed < Math.SQRT2 * MOVE_SPEED - 1e-3, 'vector path must never reach 8.49');
  }
});

test('C5/CR-07: an over-length vector is clamped to MOVE_SPEED', () => {
  const { speed } = steadyVelocity({ moveX: 3, moveZ: 4 });
  assert.ok(speed <= MOVE_SPEED + 1e-9, `(3,4) speed=${speed} exceeds ${MOVE_SPEED}`);
});

test('C5: a fixed world vector walks a straight line after the ramp', () => {
  const world = createWorld(flatLevel());
  // Pick a heading that is not axis-aligned so any spurious rotation shows.
  const moveX = Math.cos(0.7);
  const moveZ = Math.sin(0.7);
  // The two axes reach their (unequal) target speeds on different ticks, so the
  // velocity direction rotates only during the 0.5 s ramp and the run settles
  // onto a fixed line. Sample after that: from then on every step must stay on
  // the through-line, i.e. the cross-track of each successive displacement
  // relative to the first settled point is ~0 (heading *angle* via atan2 is
  // dominated by ULP noise for small coordinates, so cross-track is used).
  for (let i = 0; i < 120; i += 1) step(world, { moveX, moveZ }, DT);
  const origin = snapshot(world).player;
  let maxCross = 0;
  for (let i = 0; i < 120; i += 1) {
    step(world, { moveX, moveZ }, DT);
    const p = snapshot(world).player;
    const dx = p.x - origin.x;
    const dz = p.z - origin.z;
    const cross = Math.abs(dx * moveZ - dz * moveX);
    maxCross = Math.max(maxCross, cross);
    assert.ok(dx * moveX + dz * moveZ > 0, 'player must keep moving forward');
  }
  assert.ok(maxCross <= 1e-9, `cross-track drift ${maxCross} m over a straight run`);
});

test('C4: restart via the vector path returns to a fresh world', () => {
  const world = createWorld(flatLevel());
  for (let i = 0; i < 60; i += 1) step(world, { moveX: 1, moveZ: 0 }, DT);
  step(world, { moveX: 1, moveZ: 0, restart: true }, DT);
  const snap = snapshot(world);
  assert.equal(snap.stepCount, 0);
  assert.equal(snap.player.x, 0);
  assert.equal(snap.player.z, 0);
});

test('C4: sim never imports the adapter or reads a camera yaw', () => {
  const simIndex = readFileSync(
    path.resolve(here, '../../src/sim/index.js'),
    'utf8',
  );
  // Structural: no import of the adapter, no camera-yaw field, no view() call.
  assert.doesNotMatch(simIndex, /from\s+['"][^'"]*input\/relative[^'"]*['"]/);
  assert.doesNotMatch(simIndex, /createInputFrame/);
  assert.doesNotMatch(simIndex, /\.yaw\b/);
  assert.doesNotMatch(simIndex, /view\(\)/);
});
