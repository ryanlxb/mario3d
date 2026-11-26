// Shared GLB readers for the card #39 acceptance DRAFT.
//
// Node-only: parses the GLB JSON chunk, no browser and no three.js, so the
// structural criteria run in `node --test` exactly like the frozen suites.
//
// Both supported locations are three levels below the repo root:
//   specs/39/acceptance/            (after the human installs the draft)
//   docs/reports/39-acceptance-draft/ (this draft)
// so ROOT resolves identically in either place.
//
// SCOUT_GLB may point at another GLB; it exists to prove these assertions are
// discriminating (run them against the pre-#39 six-box baseline). CI and the
// frozen suite leave it unset and read the real asset.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(HERE, '../../..');
export const MODEL = process.env.SCOUT_GLB
  ? path.resolve(process.env.SCOUT_GLB)
  : path.join(ROOT, 'assets/models/scout.glb');

export function readGlbJson(file = MODEL) {
  const buf = readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(`${file}: not a GLB (bad magic 0x${buf.readUInt32LE(0).toString(16)})`);
  }
  if (buf.readUInt32LE(4) !== 2) {
    throw new Error(`${file}: GLB container version must be 2`);
  }
  const chunkLength = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) {
    throw new Error(`${file}: first chunk is not the JSON chunk`);
  }
  return JSON.parse(buf.subarray(20, 20 + chunkLength).toString('utf8'));
}

export function nodesByName(glb) {
  return new Map((glb.nodes || []).map((node) => [node.name, node]));
}

// Mesh-bearing nodes are what the renderer actually draws. The v2 figurine had
// 7 of them over 3 shared meshes; the card-meta criterion is "not a single
// BoxGeometry", so the acceptance floor is 2.
export function meshNodeNames(glb) {
  return (glb.nodes || [])
    .filter((node) => node.mesh !== undefined)
    .map((node) => node.name);
}

export function triangleCount(glb) {
  let triangles = 0;
  for (const mesh of glb.meshes || []) {
    for (const prim of mesh.primitives || []) {
      if (prim.indices === undefined) continue;
      triangles += glb.accessors[prim.indices].count / 3;
    }
  }
  return triangles;
}

// Rest-pose world-space AABB.
//
// The in-repo generator writes translation + positive scale only (no
// rotation/matrix), so a translate/scale walk is exact for this asset. If a
// future model introduces rotation, fail loudly instead of returning a wrong
// box: the caller then needs a matrix-aware bounds computation.
export function worldBounds(glb) {
  const nodes = glb.nodes || [];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  function visit(index, parentT, parentS) {
    const node = nodes[index];
    if (node.rotation || node.matrix) {
      throw new Error(
        `bounds helper cannot flatten node "${node.name}" with rotation/matrix; ` +
          'use a matrix-aware AABB for this model',
      );
    }
    const t = node.translation || [0, 0, 0];
    const s = node.scale || [1, 1, 1];
    const worldT = [0, 1, 2].map((i) => parentT[i] + parentS[i] * t[i]);
    const worldS = [0, 1, 2].map((i) => parentS[i] * s[i]);

    if (node.mesh !== undefined) {
      for (const prim of glb.meshes[node.mesh].primitives) {
        const accessor = glb.accessors[prim.attributes.POSITION];
        for (const x of [accessor.min[0], accessor.max[0]]) {
          for (const y of [accessor.min[1], accessor.max[1]]) {
            for (const z of [accessor.min[2], accessor.max[2]]) {
              const p = [
                worldT[0] + worldS[0] * x,
                worldT[1] + worldS[1] * y,
                worldT[2] + worldS[2] * z,
              ];
              for (let k = 0; k < 3; k += 1) {
                min[k] = Math.min(min[k], p[k]);
                max[k] = Math.max(max[k], p[k]);
              }
            }
          }
        }
      }
    }

    for (const child of node.children || []) visit(child, worldT, worldS);
  }

  const scene = (glb.scenes || [])[glb.scene ?? 0] || { nodes: [] };
  for (const root of scene.nodes || []) visit(root, [0, 0, 0], [1, 1, 1]);
  return { min, max };
}
