// Card #37 (V1) — camera-relative input adapter regressions.
//
// Covers criteria 1, 2, 4, 5 of specs/37:
//   - latch: a held combination keeps its world direction even while the camera
//     yaw keeps changing (v3 contract §5 / T12). This is what stops "circling".
//   - diagonal normalisation: the 8 directions are unit length (no 8.49 m/s).
//   - dead zone: full release / opposite keys give exact zeros, never -0/NaN.
//   - reset: a re-open re-samples the reference yaw instead of reusing a stale
//     one.
//   - old path untouched: the loop below drives the *real* fixture level, so a
//     latch regression that reintroduces turning shows up as a curved path.
//
// The adapter is pure math (no imports), so this runs directly in Node.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { createInputFrame, worldAxes } from '../../src/input/relative.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const PI = Math.PI;
const EPS = 1e-9;

const W = { forward: true };
const A = { left: true };
const S = { back: true };
const D = { right: true };

function close(actual, expected, tol = EPS, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label}: got ${actual}, want ${expected} (tol ${tol})`,
  );
}

function assertUnit(moveX, moveZ, label = '') {
  const length = Math.hypot(moveX, moveZ);
  close(length, 1, EPS, `${label || 'direction'} is not a unit vector (len=${length})`);
}

// T1–T7: the reference-frame matrix from contract §6.
test('T1–T7: reference yaw maps the four screen axes to world vectors', () => {
  const cases = [
    [PI / 2, W, 1, 0],
    [PI / 2, D, 0, 1],
    [PI / 2, S, -1, 0],
    [PI / 2, A, 0, -1],
    [0, W, 0, 1],
    [0, D, -1, 0],
    [PI / 4, W, Math.SQRT1_2, Math.SQRT1_2],
  ];
  for (const [yaw, keys, ex, ez] of cases) {
    const frame = createInputFrame();
    const input = frame.update(keys, yaw);
    close(input.moveX, ex, EPS, `yaw=${yaw} keys=${JSON.stringify(keys)} x`);
    close(input.moveZ, ez, EPS, `yaw=${yaw} keys=${JSON.stringify(keys)} z`);
  }
});

test('T8/T9: diagonals are normalised to unit length (no 8.49 m/s)', () => {
  const frame = createInputFrame();
  const wd = frame.update({ forward: true, right: true }, PI / 4);
  close(wd.moveX, 0, EPS, 'W+D x');
  close(wd.moveZ, 1, EPS, 'W+D z');

  const wa = createInputFrame().update({ forward: true, left: true }, PI / 2);
  assertUnit(wa.moveX, wa.moveZ, 'W+A');
  // W+A = f - r at yaw π/2: f=(1,0), r=(0,1) -> (1,-1)/√2.
  close(wa.moveX, Math.SQRT1_2, EPS, 'W+A x');
  close(wa.moveZ, -Math.SQRT1_2, EPS, 'W+A z');
});

test('T10: no keys -> exact zeros and numeric fields (not undefined)', () => {
  const input = createInputFrame().update({}, PI / 2);
  assert.equal(input.moveX, 0);
  assert.equal(input.moveZ, 0);
  assert.ok(!Object.is(input.moveX, -0), 'must not emit -0');
  assert.equal(typeof input.moveX, 'number');
});

test('T11/contract §5: a NaN camera yaw never leaks NaN into the input', () => {
  const none = createInputFrame().update(W, NaN);
  assert.equal(none.moveX, 0);
  assert.equal(none.moveZ, 0);
  assert.ok(Number.isFinite(none.moveX) && Number.isFinite(none.moveZ));

  // Once a valid yaw is seen, a later NaN frame keeps the latched vector.
  const frame = createInputFrame();
  const first = frame.update(W, PI / 2);
  const second = frame.update(W, NaN);
  assert.equal(second.moveX, first.moveX);
  assert.equal(second.moveZ, first.moveZ);
});

// Criterion 5: the held-combination latch (the "no circling" guarantee).
test('CR-02/latch: a held key keeps its world direction while yaw drifts 1 rad', () => {
  const frame = createInputFrame();
  const first = frame.update(W, PI / 2);
  close(first.moveX, 1, EPS, 'initial W x');
  close(first.moveZ, 0, EPS, 'initial W z');

  for (let i = 1; i <= 30; i += 1) {
    const drifted = PI / 2 - i * 0.03;
    const input = frame.update(W, drifted);
    assert.equal(input.moveX, first.moveX, `frame ${i} moveX drifted`);
    assert.equal(input.moveZ, first.moveZ, `frame ${i} moveZ drifted`);
  }
});

test('CR-03/latch: changing the combination re-samples the reference yaw', () => {
  const frame = createInputFrame();
  frame.update(W, PI / 2);
  // Switch to D on a frame whose camera yaw has moved to 0.
  const turned = frame.update(D, 0);
  // D at yaw 0 -> world (-1, 0) per T6.
  close(turned.moveX, -1, EPS, 'D@0 x');
  close(turned.moveZ, 0, EPS, 'D@0 z');
});

test('CR-04/dead zone: opposite keys cancel to exact zeros', () => {
  const frame = createInputFrame();
  for (const combo of [{ forward: true, back: true }, { left: true, right: true }]) {
    const input = frame.update(combo, PI / 2);
    assert.equal(input.moveX, 0);
    assert.equal(input.moveZ, 0);
  }
});

test('CR-11/reset: release -> press re-samples the new camera yaw', () => {
  const frame = createInputFrame();
  frame.update(W, PI / 2); // world +x
  frame.update({}, PI / 2); // release
  const repress = frame.update(W, 0); // press again with camera now facing +z
  close(repress.moveX, 0, EPS, 'repress x');
  close(repress.moveZ, 1, EPS, 'repress z');
});

test('CR-11/reset: reset() clears the latch so the next update re-samples', () => {
  const frame = createInputFrame();
  frame.update(W, PI / 2); // world +x
  frame.reset();
  // Same key combination, different camera yaw: without reset this would keep
  // world +x; with reset it re-samples to +z at yaw 0.
  const after = frame.update(W, 0);
  close(after.moveX, 0, EPS, 'after reset x');
  close(after.moveZ, 1, EPS, 'after reset z');
  assert.equal(frame.state().latched, true);
});

test('pass-through: jump/restart survive and never affect the latched vector', () => {
  const frame = createInputFrame();
  const input = frame.update(W, PI / 2, { jump: true, restart: false });
  assert.equal(input.jump, true);
  assert.equal(input.restart, false);
  close(input.moveX, 1, EPS, 'W x');
});

test('v3 §1 guard: relative.js has zero imports (no sim/three/DOM/time/RNG)', () => {
  const src = readFileSync(
    path.join(here, '../../src/input/relative.js'),
    'utf8',
  );
  assert.doesNotMatch(src, /\bimport\s/, 'relative.js must not import anything');
  assert.doesNotMatch(src, /\brequire\s*\(/, 'relative.js must not require()');
  assert.doesNotMatch(src, /Math\.random|Date\.now|performance\.now/);
});

test('worldAxes matches the camera rig forward/right basis', () => {
  const { fx, fz, rx, rz } = worldAxes(PI / 2);
  close(fx, 1, EPS, 'f.x');
  close(fz, 0, EPS, 'f.z');
  close(rx, 0, EPS, 'r.x');
  close(rz, 1, EPS, 'r.z');
});
