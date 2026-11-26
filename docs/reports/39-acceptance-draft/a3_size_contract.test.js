// Spec #39 A3 — the frozen size contract survives the model swap: feet on the
// ground, ~1.60 m tall, no wider than 0.90 m, cap brim on the +Z facing side.
//
// Observable: rest-pose world AABB from the GLB JSON plus the Brim node's
// translation. No implementation module is imported or mocked.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, worldBounds, nodesByName } from './glb_helpers.mjs';

// "脚底 y≈0" (spec) needs a tolerance; 2 cm is well under the 1.60 m height and
// far tighter than a collision step (1/120 s at 6 m/s = 5 cm).
const FOOT_TOLERANCE_M = 0.02;

test('#39 A3: feet at y=0, height 1.55-1.65 m, width <= 0.90 m, brim on +Z', () => {
  const glb = readGlbJson();
  const { min, max } = worldBounds(glb);

  assert.ok(
    Math.abs(min[1]) <= FOOT_TOLERANCE_M,
    `feet must rest at y=0 (spec 目标), got min.y=${min[1].toFixed(3)}`,
  );

  const height = max[1] - min[1];
  assert.ok(
    height >= 1.55 && height <= 1.65,
    `visual height ${height.toFixed(3)} m is outside the 1.60 ± 0.05 m contract`,
  );

  const width = max[0] - min[0];
  assert.ok(width <= 0.90, `horizontal extent ${width.toFixed(3)} m exceeds the 0.90 m contract`);

  const brim = nodesByName(glb).get('Brim');
  assert.ok(brim, 'a Brim node is required so the +Z facing cue exists');
  const brimZ = brim.translation?.[2] ?? 0;
  assert.ok(brimZ > 0.15, `cap brim must sit on +Z (character faces +Z), got z=${brimZ}`);
});
