// #39 玩家角色视觉升级：去方块化的原创低模。
//
// These tests encode the visual/structural requirements that the old 6-box
// figurine failed. They are intentionally geometry-based (not screenshots) so
// they run in `make verify` with no browser:
//   1. the model is richer than six boxes (>= 600 triangles, <= 3000);
//   2. the head is actually rounded (>= 80 triangles, > 12 normal directions);
//   3. the frozen size contract still holds (1.60 m, feet at y=0, <= 0.95 m wide);
//   4. the anchor band covers >= 40% of the silhouette height (art-direction §6.3);
//   5. heading cues survive: eyes on +Z, backpack on -Z.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MODEL = path.join(ROOT, 'assets/models/scout.glb');

const PALETTE = {
  primary: [0xd2, 0x4a, 0x33],
  anchor: [0x2e, 0x4a, 0x6b],
  accent: [0xf5, 0xe6, 0xc8],
};

function readGlb() {
  const buf = readFileSync(MODEL);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'GLB magic');
  const jsonLength = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, 'first chunk is JSON');
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));

  const binHeader = 20 + jsonLength;
  const binLength = buf.readUInt32LE(binHeader);
  assert.equal(buf.readUInt32LE(binHeader + 4), 0x004e4942, 'second chunk is BIN');
  const bin = buf.subarray(binHeader + 8, binHeader + 8 + binLength);
  return { json, bin };
}

function accessorFloats(json, bin, index) {
  const accessor = json.accessors[index];
  assert.equal(accessor.componentType, 5126, `accessor ${index} is FLOAT`);
  const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
  assert.ok(components, `accessor ${index} type ${accessor.type}`);
  const view = json.bufferViews[accessor.bufferView];
  const start = (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const values = [];
  for (let i = 0; i < accessor.count * components; i += 1) {
    values.push(bin.readFloatLE(start + i * 4));
  }
  return values;
}

// Rest-pose world bounds. The generator authors no rest rotations, so
// translation + positive scale is enough to place every primitive.
function collectPrimitives(json) {
  const out = [];
  const visit = (index, parentT, parentS) => {
    const node = json.nodes[index];
    const t = [0, 1, 2].map((i) => parentT[i] + parentS[i] * (node.translation?.[i] ?? 0));
    const s = [0, 1, 2].map((i) => parentS[i] * (node.scale?.[i] ?? 1));
    assert.ok(s.every((v) => v > 0), `${node.name}: positive scale`);

    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        const position = json.accessors[prim.attributes.POSITION];
        const indices = json.accessors[prim.indices];
        out.push({
          nodeName: node.name,
          materialIndex: prim.material,
          normalAccessor: prim.attributes.NORMAL,
          triangles: indices.count / 3,
          min: position.min.map((v, i) => t[i] + s[i] * v),
          max: position.max.map((v, i) => t[i] + s[i] * v),
        });
      }
    }
    for (const child of node.children || []) visit(child, t, s);
  };
  for (const root of json.scenes[json.scene ?? 0].nodes) visit(root, [0, 0, 0], [1, 1, 1]);
  return out;
}

function bounds(prims) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const prim of prims) {
    for (let i = 0; i < 3; i += 1) {
      min[i] = Math.min(min[i], prim.min[i]);
      max[i] = Math.max(max[i], prim.max[i]);
    }
  }
  return { min, max, size: max.map((v, i) => v - min[i]) };
}

function colorMatches(factor, rgb) {
  if (!Array.isArray(factor) || factor.length < 3) return false;
  return factor.slice(0, 3).every((c, i) => Math.abs(c * 255 - rgb[i]) < 1);
}

test('#39 the player is no longer six boxes: rounded low-poly model', () => {
  const { json } = readGlb();
  const prims = collectPrimitives(json);
  const triangles = prims.reduce((sum, prim) => sum + prim.triangles, 0);
  assert.ok(triangles >= 600, `triangles ${triangles} >= 600 (old box figurine was 36)`);
  assert.ok(triangles <= 3000, `triangles ${triangles} <= 3000 (art-direction §9)`);
});

test('#39 the head is round, not a box', () => {
  const { json, bin } = readGlb();
  const head = collectPrimitives(json).filter((prim) => prim.nodeName === 'Head');
  assert.ok(head.length > 0, 'a Head node exists');
  const triangles = head.reduce((sum, prim) => sum + prim.triangles, 0);
  assert.ok(triangles >= 80, `head triangles ${triangles} >= 80`);

  const normals = new Set();
  for (const prim of head) {
    const values = accessorFloats(json, bin, prim.normalAccessor);
    for (let i = 0; i < values.length; i += 3) {
      normals.add(values.slice(i, i + 3).map((v) => v.toFixed(3)).join(','));
    }
  }
  assert.ok(normals.size > 12, `head has ${normals.size} normal directions (> 12 means curved)`);
});

test('#39 the frozen size contract still holds', () => {
  const { json } = readGlb();
  const box = bounds(collectPrimitives(json));
  assert.ok(box.size[1] >= 1.55 && box.size[1] <= 1.65, `height ${box.size[1].toFixed(3)} in [1.55, 1.65]`);
  assert.ok(box.size[0] <= 0.95, `width ${box.size[0].toFixed(3)} <= 0.95`);
  assert.ok(box.size[2] <= 0.95, `depth ${box.size[2].toFixed(3)} <= 0.95`);
  assert.ok(box.min[1] >= -0.01 && box.min[1] <= 0.03, `feet at y=0 (min y ${box.min[1].toFixed(3)})`);
});

test('#39 the anchor band covers >= 40% of the silhouette (art-direction §6.3)', () => {
  const { json } = readGlb();
  const prims = collectPrimitives(json);
  const anchor = json.materials.findIndex((m) =>
    colorMatches(m.pbrMetallicRoughness?.baseColorFactor, PALETTE.anchor));
  assert.ok(anchor >= 0, 'anchor material exists');

  const height = bounds(prims).size[1];
  const anchorPrims = prims.filter((prim) => prim.materialIndex === anchor);
  assert.ok(anchorPrims.length > 0, 'anchor material is used');

  // The rule is about the *band* at the bottom of the silhouette. Small dark
  // details higher up (eyes) may reuse the anchor colour; they must not be
  // allowed to satisfy the 40% rule on their own.
  const lowerAnchor = anchorPrims.filter((prim) => prim.min[1] < 0.5 * height);
  assert.ok(lowerAnchor.length > 0, 'anchor colour forms a lower-body band');
  const anchorTop = Math.max(...lowerAnchor.map((prim) => prim.max[1]));
  assert.ok(anchorTop / height >= 0.40,
    `anchor band top ${(anchorTop / height * 100).toFixed(1)}% of height >= 40%`);
});

test('#39 heading cues survive: eyes on +Z, backpack on -Z', () => {
  const { json } = readGlb();
  const prims = collectPrimitives(json);
  assert.ok(
    prims.some((prim) => /eye/i.test(prim.nodeName || '') && prim.max[2] > 0.05),
    'eyes sit on the +Z face',
  );
  assert.ok(
    prims.some((prim) => /pack/i.test(prim.nodeName || '') && prim.max[2] < -0.05),
    'backpack sits on -Z (behind)',
  );
});
