// R1-A7: raw input latch (short taps must not be lost) and no double jump.
// Browser feedback-latency (< 2 rAF) is covered by the Playwright check in
// tests/unit/browser-feel-check.py; the DOM-free latch logic is proven here.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createInputLatch, toInput } from '../../src/input/keys.js';
import { createWorld, step, snapshot } from '../../src/sim/index.js';

const T = 1 / 120;

test('R1-A7 IN-01: a press+release between consumes is still reported once', () => {
  const latch = createInputLatch();
  latch.press(' ');
  latch.release(' ');
  const first = latch.consume();
  assert.equal(first.jump, true, 'short tap must survive until next consume');
  const second = latch.consume();
  assert.equal(second.jump, false, 'edge fires exactly once');
});

test('R1-A7 IN-01: same guarantee for restart (r)', () => {
  const latch = createInputLatch();
  latch.press('r');
  latch.release('r');
  assert.equal(latch.consume().restart, true);
  assert.equal(latch.consume().restart, false);
});

test('R1-A7 IN-01: held keys keep reporting, released direction keys drop', () => {
  const latch = createInputLatch();
  latch.press('d');
  assert.equal(latch.consume().right, true);
  assert.equal(latch.consume().right, true);
  latch.release('d');
  assert.equal(latch.consume().right, false);
});

test('R1-A7 IN-01 control: reading held keys directly would lose the tap', () => {
  // Negative control for the latch: a naive "read the pressed set" model sees
  // nothing after keyup, which is exactly the bug the latch fixes.
  const pressed = new Set();
  pressed.add(' ');
  pressed.delete(' ');
  assert.equal(toInput(pressed).jump, false);
});

test('R1-A7 IN-04: toInput is case-insensitive and ignores unmapped keys', () => {
  const input = toInput(new Set(['A', 'D', 'R', ' ']));
  assert.equal(input.left, true);
  assert.equal(input.right, true);
  assert.equal(input.restart, true);
  assert.equal(input.jump, true);
  assert.equal(toInput(new Set(['m'])).jump, false);
});

test('R1-A7 ③: mashing jump in the air never exceeds the natural takeoff speed', () => {
  const FLAT = {
    spawn: { x: 0, y: 0.8, z: 0 },
    goal: { x: 1000, y: 0, z: 0, r: 1 },
    platforms: [{ x: 500, y: -0.5, z: 0, w: 2000, h: 1, d: 10 }],
  };
  const w = createWorld(structuredClone(FLAT));
  let maxUp = -Infinity;
  for (let i = 0; i < 120; i++) {
    // Press every other tick to hammer the jump edge.
    step(w, { jump: i % 2 === 0 }, T);
    maxUp = Math.max(maxUp, snapshot(w).player.vy);
  }
  assert.ok(maxUp <= 9 + 1e-6, `max vy=${maxUp}`);
});
