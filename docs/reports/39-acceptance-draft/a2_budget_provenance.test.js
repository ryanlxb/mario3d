// Spec #39 A2 — rounded geometry, the fixed six-colour palette, and recorded
// original (non-Nintendo) provenance.
//
// Observable: glTF JSON counters and glTF.extras. No implementation module is
// imported or mocked.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlbJson, triangleCount } from './glb_helpers.mjs';

test('#39 A2: triangle budget, exactly six materials, nintendoAssets === false', () => {
  const glb = readGlbJson();

  const triangles = triangleCount(glb);
  assert.ok(triangles >= 800, `spec A2 requires >= 800 triangles, got ${triangles}`);
  assert.ok(triangles <= 3000, `spec A2 caps the model at 3000 triangles, got ${triangles}`);

  const materials = (glb.materials || []).length;
  assert.equal(materials, 6, `spec A2 fixes the palette at exactly 6 materials, got ${materials}`);

  assert.equal(
    glb.extras?.nintendoAssets,
    false,
    'glTF.extras.nintendoAssets must be false (original geometry, no Nintendo asset copied)',
  );
});
