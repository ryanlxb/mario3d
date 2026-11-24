// Card #39: the player character must be a rounded, Mario-inspired original
// model — not the six-box figurine that shipped in v2.
//
// These assertions are structural (GLB JSON only), so they run in Node without
// a browser while still pinning the parts a reviewer can see in-game:
//   - far more geometry than a box stack (triangle count);
//   - a real palette (>= 6 materials), not the three-box palette;
//   - named face/cap/overall/shoe parts, mirrored left/right;
//   - the frozen size contract (feet at y=0, height ~1.60 m, width <= 0.90 m);
//   - +Z facing (cap brim is on the +Z side, matching CHARACTER_FORWARD).
//
// No Nintendo asset is involved: the GLB is generated in-repo by
// tests/tools/generate-character.mjs and says so in glTF.extras.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODEL = path.join(ROOT, 'assets/models/scout.glb');

function readGlbJson(file) {
  const buf = readFileSync(file);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'GLB magic');
  assert.equal(buf.readUInt32LE(4), 2, 'GLB version 2');
  const chunkLength = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, 'first chunk is JSON');
  return JSON.parse(buf.subarray(20, 20 + chunkLength).toString('utf8'));
}

function triangleCount(glb) {
  // Count node instances: shared meshes are rendered once per mesh node.
  let triangles = 0;
  for (const node of glb.nodes || []) {
    if (node.mesh === undefined) continue;
    for (const prim of glb.meshes[node.mesh].primitives || []) {
      triangles += glb.accessors[prim.indices].count / 3;
    }
  }
  return triangles;
}

// Rest-pose world AABB. The generator writes translation + (positive) scale
// only; animation channels are not part of the rest pose, so a pure
// translate/scale walk is exact for this asset.
function worldBounds(glb) {
  const nodes = glb.nodes || [];
  const meshes = glb.meshes || [];
  const scene = (glb.scenes || [])[glb.scene ?? 0] || { nodes: [] };
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  function visit(index, parentT, parentS) {
    const node = nodes[index];
    const t = node.translation || [0, 0, 0];
    const s = node.scale || [1, 1, 1];
    const worldT = [0, 1, 2].map((i) => parentT[i] + parentS[i] * t[i]);
    const worldS = [0, 1, 2].map((i) => parentS[i] * s[i]);

    if (node.mesh !== undefined) {
      for (const prim of meshes[node.mesh].primitives) {
        const accessor = glb.accessors[prim.attributes.POSITION];
        for (const x of [accessor.min[0], accessor.max[0]]) {
          for (const y of [accessor.min[1], accessor.max[1]]) {
            for (const z of [accessor.min[2], accessor.max[2]]) {
              const px = worldT[0] + worldS[0] * x;
              const py = worldT[1] + worldS[1] * y;
              const pz = worldT[2] + worldS[2] * z;
              min[0] = Math.min(min[0], px); max[0] = Math.max(max[0], px);
              min[1] = Math.min(min[1], py); max[1] = Math.max(max[1], py);
              min[2] = Math.min(min[2], pz); max[2] = Math.max(max[2], pz);
            }
          }
        }
      }
    }
    for (const child of node.children || []) visit(child, worldT, worldS);
  }

  for (const root of scene.nodes || []) visit(root, [0, 0, 0], [1, 1, 1]);
  return { min, max };
}

function nodeNames(glb) {
  return new Map((glb.nodes || []).map((node) => [node.name, node]));
}

test('card #39: character is an articulated Mario-inspired original, not a box stack', () => {
  const glb = readGlbJson(MODEL);
  const nodes = nodeNames(glb);

  const required = [
    'Head', 'Nose', 'MustacheL', 'MustacheR',
    'Cap', 'Brim',
    'EyeL', 'EyeR', 'PupilL', 'PupilR',
    'Overalls', 'OverallsBib', 'ButtonL', 'ButtonR',
    'ArmL', 'ArmR', 'GloveL', 'GloveR',
    'LegL', 'LegR', 'ShoeL', 'ShoeR',
  ];
  for (const name of required) {
    assert.ok(nodes.has(name), `model is missing part "${name}"`);
  }

  const triangles = triangleCount(glb);
  assert.ok(triangles >= 800, `expected a rounded model, got only ${triangles} triangles`);
  assert.ok(triangles <= 3000, `${triangles} triangles exceeds the 3000 budget`);

  const materials = (glb.materials || []).length;
  assert.ok(materials >= 6, `expected a >= 6 colour palette, got ${materials} materials`);
  assert.ok(materials <= 6, `materials must stay within the §9 budget of 6, got ${materials}`);

  // Provenance: generated original geometry, not a Nintendo asset.
  assert.match(String(glb.extras?.style || ''), /mario-inspired-original/,
    'glTF.extras.style must record the original Mario-inspired provenance');
  assert.equal(glb.extras?.nintendoAssets, false,
    'glTF.extras.nintendoAssets must be false (no Nintendo asset copied)');
});

test('card #39: character keeps the frozen size contract (feet y=0, 1.60 m, +Z facing)', () => {
  const glb = readGlbJson(MODEL);
  const { min, max } = worldBounds(glb);

  assert.ok(Math.abs(min[1]) <= 0.03, `feet must sit at y=0, min.y=${min[1].toFixed(3)}`);
  const height = max[1] - min[1];
  assert.ok(height >= 1.55 && height <= 1.65, `visual height ${height.toFixed(3)} m outside 1.60±0.05`);

  const width = max[0] - min[0];
  assert.ok(width <= 0.90, `visual width ${width.toFixed(3)} m exceeds 0.90 m`);

  const brim = nodeNames(glb).get('Brim');
  assert.ok(brim.translation[2] > 0.15, 'cap brim must sit on the +Z side (character faces +Z)');
});

test('card #39: model file stays self-contained and within the single-GLB budget', () => {
  const size = statSync(MODEL).size;
  assert.ok(size <= 2.5 * 1024 * 1024, `GLB ${size} bytes <= 2.5 MiB`);
  const glb = readGlbJson(MODEL);
  for (const buffer of glb.buffers || []) assert.equal(buffer.uri, undefined);
  for (const image of glb.images || []) assert.equal(image.uri, undefined);
});
