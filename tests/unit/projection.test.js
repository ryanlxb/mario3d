// Regression test for reviewer defect 3: after the render camera was split out
// of the follow rig, onResize only touched the rig and never updated
// renderCamera.aspect / updateProjectionMatrix(), so a window resize stretched
// the image. These tests pin the helper main.js uses and prove the negative
// control (skipping updateProjectionMatrix leaves a stale matrix).

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../assets/vendor/three.module.js';
import {
  applyViewport,
  viewportAspect,
  projectionXScale,
  projectionAspect,
} from '../../src/render/projection.js';

test('viewportAspect rejects degenerate sizes instead of producing NaN/Infinity', () => {
  assert.equal(viewportAspect(1600, 900), 1600 / 900);
  assert.equal(viewportAspect(0, 900), 1);
  assert.equal(viewportAspect(800, 0), 1);
  assert.equal(viewportAspect(-5, 300), 1);
  assert.equal(viewportAspect(Number.NaN, 300), 1);
});

test('applyViewport updates both aspect and the projection matrix', () => {
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 200);
  applyViewport(camera, 1000, 500);

  assert.equal(camera.aspect, 2);
  // (0,0) of a vertical-FOV perspective matrix is 1 / (aspect * tan(fov/2)).
  const expected = projectionXScale(2, 55);
  assert.ok(Math.abs(camera.projectionMatrix.elements[0] - expected) < 1e-9,
    `matrix x-scale ${camera.projectionMatrix.elements[0]} != ${expected}`);
});

test('negative control: assigning aspect without updateProjectionMatrix leaves it stale', () => {
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 200);
  const before = camera.projectionMatrix.elements[0];
  camera.aspect = 4 / 3; // the buggy onResize did only this
  assert.equal(camera.projectionMatrix.elements[0], before,
    'test setup: the matrix should be stale without the update call');
  // projectionAspect reads the matrix, so it must still report the old aspect.
  assert.ok(Math.abs(projectionAspect(camera) - 16 / 9) < 1e-9,
    'projectionAspect must expose the stale matrix');
  camera.updateProjectionMatrix();
  assert.ok(Math.abs(camera.projectionMatrix.elements[0] - projectionXScale(4 / 3, 55)) < 1e-9);
  assert.ok(Math.abs(projectionAspect(camera) - 4 / 3) < 1e-9);
});

test('resizing across 16:9 -> 4:3 -> 16:9 keeps the projection in sync', () => {
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 200);
  for (const [w, h] of [[1280, 720], [800, 600], [1280, 720]]) {
    const aspect = applyViewport(camera, w, h);
    assert.ok(Math.abs(camera.projectionMatrix.elements[0] - projectionXScale(aspect, 55)) < 1e-9,
      `stale projection at ${w}x${h}`);
  }
});
