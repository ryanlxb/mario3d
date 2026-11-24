// Generates the original, Mario-inspired low-poly character used by the game.
//
// Card #39 replaced the six-box "square" figurine with a rounded figure built
// from generated primitives (sphere / hemisphere / box):
//   red cap + brim, big round nose, moustache, red shirt, blue dungarees,
//   white gloves, dark shoes, yellow buttons.
//
// IMPORTANT: no Nintendo model, texture, or audio asset is used or copied.
// Every vertex below is produced by this script; the visual style is inspired
// by the genre, not traced from any published character. The provenance is
// recorded in glTF.extras and in assets/credits.json.
//
// The asset stays self-contained (JSON + BIN chunks in one GLB), feet-first at
// y=0, facing +Z, and ships the four canonical node clips:
// idle / run / jump / fall. Node animation only — no skinning, no textures.
//
// Usage: node tests/tools/generate-character.mjs
// Output: assets/models/scout.glb

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../../assets/models/scout.glb');

// ---------------------------------------------------------------------------
// Palette — six materials, matching the art-direction §9 material budget.
// PLAYER_PRIMARY keeps its published hue; PLAYER_OVERALL is the #39
// dungaree blue; PLAYER_ACCENT supplies gloves/eyes; skin, dark and yellow
// are the extra Mario-reading colours registered in §4.1.
// ---------------------------------------------------------------------------
const COLORS = {
  red: [0xd2, 0x4a, 0x33], // #D24A33 cap / shirt
  blue: [0x2e, 0x5a, 0xa8], // #2E5AA8 dungarees / legs
  skin: [0xf2, 0xb9, 0x8c], // #F2B98C face / hands-less arms / nose
  dark: [0x3a, 0x24, 0x16], // #3A2416 moustache / pupils / shoes
  white: [0xf5, 0xe6, 0xc8], // #F5E6C8 = PLAYER_ACCENT, gloves / eyes
  yellow: [0xf2, 0xc2, 0x30], // #F2C230 buttons
};
const MATERIAL_NAMES = Object.keys(COLORS);

// ---------------------------------------------------------------------------
// Geometry builders. Every builder returns triangle-soup with per-face normals
// (flat shading is part of the low-poly look):
//   positions: Float32Array, normals: Float32Array, indices: Uint16Array
// All primitives fit a 1×1×1 unit box centred at the origin.
// ---------------------------------------------------------------------------

function pushTriangle(pos, nor, idx, a, b, c) {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  // Skip degenerate pole triangles instead of emitting NaN normals.
  if (length < 1e-9) return;
  nx /= length;
  ny /= length;
  nz /= length;
  const base = pos.length / 3;
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  idx.push(base, base + 1, base + 2);
}

function finish(pos, nor, idx) {
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint16Array(idx),
  };
}

function buildBox() {
  const faces = [
    { n: [1, 0, 0], v: [[0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [0.5, -0.5, 0.5]] },
    { n: [-1, 0, 0], v: [[-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, -0.5]] },
    { n: [0, 1, 0], v: [[-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], v: [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5]] },
    { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
  ];
  const positions = [];
  const normals = [];
  const indices = [];
  for (const face of faces) {
    const base = positions.length / 3;
    for (const vertex of face.v) {
      positions.push(...vertex);
      normals.push(...face.n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

// Unit sphere, radius 0.5. `theta` runs from the north pole (y=+0.5) to the
// south pole; triangles are wound outward.
function buildSphere(segments, rings) {
  const pos = [];
  const nor = [];
  const idx = [];
  const point = (i, j) => {
    const theta = (Math.PI * i) / rings;
    const phi = (2 * Math.PI * j) / segments;
    return [
      0.5 * Math.sin(theta) * Math.cos(phi),
      0.5 * Math.cos(theta),
      0.5 * Math.sin(theta) * Math.sin(phi),
    ];
  };
  for (let i = 0; i < rings; i += 1) {
    for (let j = 0; j < segments; j += 1) {
      const a = point(i, j);
      const b = point(i + 1, j);
      const c = point(i + 1, j + 1);
      const d = point(i, j + 1);
      pushTriangle(pos, nor, idx, a, c, b);
      pushTriangle(pos, nor, idx, a, d, c);
    }
  }
  return finish(pos, nor, idx);
}

// Upper half of a unit sphere (y from 0 to +0.5) with a flat bottom cap.
// Used for the cap dome so it can sit over the forehead without hiding eyes.
function buildHemisphere(segments, rings) {
  const pos = [];
  const nor = [];
  const idx = [];
  const point = (i, j) => {
    const theta = (Math.PI / 2) * (i / rings);
    const phi = (2 * Math.PI * j) / segments;
    return [
      0.5 * Math.sin(theta) * Math.cos(phi),
      0.5 * Math.cos(theta),
      0.5 * Math.sin(theta) * Math.sin(phi),
    ];
  };
  for (let i = 0; i < rings; i += 1) {
    for (let j = 0; j < segments; j += 1) {
      const a = point(i, j);
      const b = point(i + 1, j);
      const c = point(i + 1, j + 1);
      const d = point(i, j + 1);
      pushTriangle(pos, nor, idx, a, c, b);
      pushTriangle(pos, nor, idx, a, d, c);
    }
  }
  // Bottom cap (normal -Y), hidden inside the head but keeps the solid closed.
  const equator = (j) => point(rings, j);
  const center = [0, 0, 0];
  for (let j = 0; j < segments; j += 1) {
    pushTriangle(pos, nor, idx, center, equator(j), equator(j + 1));
  }
  return finish(pos, nor, idx);
}

// Unit cylinder, radius 0.5, height 1 (y from -0.5 to +0.5), capped. Legs use
// it so the top stays attached under the dungarees (an ellipsoid tapers to a
// point and reads as a floating sausage).
function buildCylinder(segments) {
  const pos = [];
  const nor = [];
  const idx = [];
  const ring = (j, y) => {
    const phi = (2 * Math.PI * j) / segments;
    return [0.5 * Math.cos(phi), y, 0.5 * Math.sin(phi)];
  };
  for (let j = 0; j < segments; j += 1) {
    const t0 = ring(j, 0.5);
    const t1 = ring(j + 1, 0.5);
    const b0 = ring(j, -0.5);
    const b1 = ring(j + 1, -0.5);
    pushTriangle(pos, nor, idx, t0, b1, b0);
    pushTriangle(pos, nor, idx, t0, t1, b1);
  }
  const topCenter = [0, 0.5, 0];
  const bottomCenter = [0, -0.5, 0];
  for (let j = 0; j < segments; j += 1) {
    const t0 = ring(j, 0.5);
    const t1 = ring(j + 1, 0.5);
    const b0 = ring(j, -0.5);
    const b1 = ring(j + 1, -0.5);
    pushTriangle(pos, nor, idx, topCenter, t1, t0);
    pushTriangle(pos, nor, idx, bottomCenter, b0, b1);
  }
  return finish(pos, nor, idx);
}

// Resolution tiers keep the total under the 3000-triangle budget (§9).
const GEOMETRY = {
  box: buildBox(),
  sphereLo: buildSphere(8, 5),
  sphereMid: buildSphere(10, 6),
  sphere: buildSphere(12, 8),
  sphereHi: buildSphere(16, 10),
  hemisphere: buildHemisphere(16, 5),
  cylinder: buildCylinder(10),
};

// ---------------------------------------------------------------------------
// Buffers / accessors
// ---------------------------------------------------------------------------
const chunks = []; // { data: Uint8Array, view: object }
let binaryLength = 0;

function pushView(typedArray, target) {
  const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
  padded.set(bytes);
  const view = { buffer: 0, byteOffset: binaryLength, byteLength: bytes.byteLength };
  if (target) view.target = target;
  chunks.push({ data: padded, view });
  binaryLength += padded.byteLength;
  return chunks.length - 1;
}

const accessors = [];
const bufferViews = [];

function addAccessor(typedArray, { type, componentType, target, min, max }) {
  const viewIndex = pushView(typedArray, target);
  bufferViews.push(chunks[viewIndex].view);
  const accessor = {
    bufferView: bufferViews.length - 1,
    componentType,
    count: typedArray.length / (type === 'VEC3' ? 3 : type === 'VEC4' ? 4 : 1),
    type,
  };
  if (min) accessor.min = min;
  if (max) accessor.max = max;
  accessors.push(accessor);
  return accessors.length - 1;
}

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

const geometryAccessors = new Map();

function accessorsFor(kind) {
  if (geometryAccessors.has(kind)) return geometryAccessors.get(kind);
  const geometry = GEOMETRY[kind];
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < geometry.positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], geometry.positions[i + axis]);
      max[axis] = Math.max(max[axis], geometry.positions[i + axis]);
    }
  }
  const cached = {
    position: addAccessor(geometry.positions, {
      type: 'VEC3', componentType: FLOAT, target: ARRAY_BUFFER, min, max,
    }),
    normal: addAccessor(geometry.normals, {
      type: 'VEC3', componentType: FLOAT, target: ARRAY_BUFFER,
    }),
    indices: addAccessor(geometry.indices, {
      type: 'SCALAR', componentType: UNSIGNED_SHORT, target: ELEMENT_ARRAY_BUFFER,
    }),
  };
  geometryAccessors.set(kind, cached);
  return cached;
}

// ---------------------------------------------------------------------------
// Materials + meshes. One mesh per (geometry, material) pair: the GLB stays
// small and every part shares a flat colour (no textures at all).
// ---------------------------------------------------------------------------
const MATERIALS = MATERIAL_NAMES.map((name) => ({
  name,
  pbrMetallicRoughness: {
    baseColorFactor: COLORS[name].map((c) => c / 255).concat(1),
    metallicFactor: 0,
    roughnessFactor: 1,
  },
}));
const materialIndex = new Map(MATERIAL_NAMES.map((name, i) => [name, i]));

const meshes = [];
const meshCache = new Map();

function meshFor(kind, material) {
  const key = `${kind}:${material}`;
  if (meshCache.has(key)) return meshCache.get(key);
  const accessors = accessorsFor(kind);
  const index = meshes.length;
  meshes.push({
    name: `scout_${kind}_${material}`,
    primitives: [{
      attributes: { POSITION: accessors.position, NORMAL: accessors.normal },
      indices: accessors.indices,
      material: materialIndex.get(material),
    }],
  });
  meshCache.set(key, index);
  return index;
}

// ---------------------------------------------------------------------------
// Scene graph. Origin is at the feet, character faces +Z.
// ---------------------------------------------------------------------------
const nodes = [];

function node(name, props = {}) {
  const index = nodes.length;
  nodes.push({ name, ...props });
  return index;
}

function part(name, kind, material, translation, scale) {
  return node(name, { translation, scale, mesh: meshFor(kind, material) });
}

const root = node('Scout');
const torso = node('Torso', { translation: [0, 0.85, 0] });
const head = node('Head', { translation: [0, 0.53, 0] });

// Torso: red shirt over blue dungarees, bib + back panel + straps + buttons.
const shirt = part('Shirt', 'sphere', 'red', [0, 0.22, 0], [0.46, 0.34, 0.32]);
const overalls = part('Overalls', 'sphere', 'blue', [0, -0.03, 0], [0.46, 0.34, 0.33]);
const bib = part('OverallsBib', 'box', 'blue', [0, 0.17, 0.165], [0.22, 0.26, 0.035]);
const back = part('OverallsBack', 'box', 'blue', [0, 0.17, -0.165], [0.3, 0.24, 0.035]);
const strapFL = part('StrapFL', 'box', 'blue', [0.1, 0.31, 0.145], [0.045, 0.18, 0.03]);
const strapFR = part('StrapFR', 'box', 'blue', [-0.1, 0.31, 0.145], [0.045, 0.18, 0.03]);
const strapBL = part('StrapBL', 'box', 'blue', [0.1, 0.31, -0.145], [0.045, 0.18, 0.03]);
const strapBR = part('StrapBR', 'box', 'blue', [-0.1, 0.31, -0.145], [0.045, 0.18, 0.03]);
const buttonL = part('ButtonL', 'sphereLo', 'yellow', [0.095, 0.265, 0.19], [0.07, 0.07, 0.05]);
const buttonR = part('ButtonR', 'sphereLo', 'yellow', [-0.095, 0.265, 0.19], [0.07, 0.07, 0.05]);

// Head: skin sphere, big nose, moustache, eyes, ears, cap dome + forward brim.
const headMesh = part('HeadMesh', 'sphereHi', 'skin', [0, 0, 0], [0.44, 0.4, 0.4]);
const nose = part('Nose', 'sphere', 'skin', [0, -0.04, 0.215], [0.15, 0.12, 0.12]);
const mustacheL = part('MustacheL', 'sphereLo', 'dark', [0.07, -0.09, 0.19], [0.16, 0.06, 0.08]);
const mustacheR = part('MustacheR', 'sphereLo', 'dark', [-0.07, -0.09, 0.19], [0.16, 0.06, 0.08]);
const eyeL = part('EyeL', 'sphereLo', 'white', [0.09, 0.02, 0.18], [0.075, 0.1, 0.05]);
const eyeR = part('EyeR', 'sphereLo', 'white', [-0.09, 0.02, 0.18], [0.075, 0.1, 0.05]);
const pupilL = part('PupilL', 'sphereLo', 'dark', [0.09, 0.02, 0.205], [0.035, 0.06, 0.03]);
const pupilR = part('PupilR', 'sphereLo', 'dark', [-0.09, 0.02, 0.205], [0.035, 0.06, 0.03]);
const earL = part('EarL', 'sphereLo', 'skin', [0.215, -0.02, 0], [0.07, 0.1, 0.06]);
const earR = part('EarR', 'sphereLo', 'skin', [-0.215, -0.02, 0], [0.07, 0.1, 0.06]);
const cap = part('Cap', 'hemisphere', 'red', [0, 0.05, 0], [0.48, 0.34, 0.46]);
const brim = part('Brim', 'sphere', 'red', [0, 0.06, 0.24], [0.36, 0.05, 0.22]);

// Arms pivot at the shoulder so the run/jump clips can swing them.
const armL = node('ArmL', { translation: [0.27, 0.36, 0] });
const armR = node('ArmR', { translation: [-0.27, 0.36, 0] });
// Rounded ellipsoid sleeves read as arms instead of the old rectangular
// columns, and still pivot cleanly at the shoulder.
const sleeveL = part('SleeveL', 'sphereMid', 'red', [0, -0.17, 0], [0.16, 0.36, 0.16]);
const sleeveR = part('SleeveR', 'sphereMid', 'red', [0, -0.17, 0], [0.16, 0.36, 0.16]);
const gloveL = part('GloveL', 'sphereMid', 'white', [0, -0.36, 0], [0.19, 0.17, 0.19]);
const gloveR = part('GloveR', 'sphereMid', 'white', [0, -0.36, 0], [0.19, 0.17, 0.19]);

// Legs pivot at the hip; shoe bottoms sit exactly on y=0.
const legL = node('LegL', { translation: [0.115, 0.64, 0] });
const legR = node('LegR', { translation: [-0.115, 0.64, 0] });
const legMeshL = part('LegMeshL', 'cylinder', 'blue', [0, -0.25, 0], [0.20, 0.52, 0.20]);
const legMeshR = part('LegMeshR', 'cylinder', 'blue', [0, -0.25, 0], [0.20, 0.52, 0.20]);
const shoeL = part('ShoeL', 'sphereMid', 'dark', [0, -0.575, 0.045], [0.2, 0.13, 0.3]);
const shoeR = part('ShoeR', 'sphereMid', 'dark', [0, -0.575, 0.045], [0.2, 0.13, 0.3]);

nodes[torso].children = [
  shirt, overalls, bib, back, strapFL, strapFR, strapBL, strapBR, buttonL, buttonR,
  head, armL, armR,
];
nodes[head].children = [
  headMesh, nose, mustacheL, mustacheR, eyeL, eyeR, pupilL, pupilR, earL, earR, cap, brim,
];
nodes[armL].children = [sleeveL, gloveL];
nodes[armR].children = [sleeveR, gloveR];
nodes[legL].children = [legMeshL, shoeL];
nodes[legR].children = [legMeshR, shoeR];
nodes[root].children = [torso, legL, legR];

// ---------------------------------------------------------------------------
// Animations (node channels -> canonical clip names)
// ---------------------------------------------------------------------------
function qx(angle) {
  return [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
}
function qz(angle) {
  return [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
}
function translationKeys(times, ys, x = 0, z = 0) {
  return { times, values: ys.map((y) => [x, y, z]) };
}

function channel(target, path, keys) {
  return { node: target, path, keys };
}

const CLIPS = [
  {
    name: 'idle',
    channels: [
      channel(torso, 'translation', translationKeys([0, 1, 2], [0.85, 0.865, 0.85])),
      channel(armL, 'rotation', { times: [0, 1, 2], values: [qx(0.05), qx(-0.03), qx(0.05)] }),
      channel(armR, 'rotation', { times: [0, 1, 2], values: [qx(-0.05), qx(0.03), qx(-0.05)] }),
    ],
  },
  {
    name: 'run',
    channels: [
      channel(torso, 'translation', translationKeys([0, 0.175, 0.35, 0.525, 0.7], [0.85, 0.88, 0.85, 0.88, 0.85])),
      channel(legL, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(0.8), qx(0), qx(-0.8), qx(0), qx(0.8)] }),
      channel(legR, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(-0.8), qx(0), qx(0.8), qx(0), qx(-0.8)] }),
      channel(armL, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(-0.7), qx(0), qx(0.7), qx(0), qx(-0.7)] }),
      channel(armR, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(0.7), qx(0), qx(-0.7), qx(0), qx(0.7)] }),
    ],
  },
  {
    name: 'jump',
    channels: [
      channel(armL, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-2.2), qx(-2.5), qx(-2.2)] }),
      channel(armR, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-2.2), qx(-2.5), qx(-2.2)] }),
      channel(legL, 'rotation', { times: [0, 0.2, 0.45], values: [qx(0.4), qx(0.55), qx(0.4)] }),
      channel(legR, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-0.4), qx(-0.55), qx(-0.4)] }),
      channel(torso, 'translation', translationKeys([0, 0.2, 0.45], [0.85, 0.89, 0.85])),
    ],
  },
  {
    name: 'fall',
    channels: [
      channel(armL, 'rotation', { times: [0, 0.3, 0.6], values: [qz(1.1), qz(1.35), qz(1.1)] }),
      channel(armR, 'rotation', { times: [0, 0.3, 0.6], values: [qz(-1.1), qz(-1.35), qz(-1.1)] }),
      channel(legL, 'rotation', { times: [0, 0.3, 0.6], values: [qx(0.2), qx(0.05), qx(0.2)] }),
      channel(legR, 'rotation', { times: [0, 0.3, 0.6], values: [qx(-0.2), qx(-0.05), qx(-0.2)] }),
    ],
  },
];

const animations = CLIPS.map((clip) => {
  const samplers = [];
  const animChannels = [];
  for (const ch of clip.channels) {
    const input = addAccessor(new Float32Array(ch.keys.times), {
      type: 'SCALAR',
      componentType: FLOAT,
      min: [Math.min(...ch.keys.times)],
      max: [Math.max(...ch.keys.times)],
    });
    const flat = ch.keys.values.flat();
    const isRotation = ch.path === 'rotation';
    const output = addAccessor(new Float32Array(flat), {
      type: isRotation ? 'VEC4' : 'VEC3',
      componentType: FLOAT,
    });
    samplers.push({ input, output, interpolation: 'LINEAR' });
    animChannels.push({ sampler: samplers.length - 1, target: { node: ch.node, path: ch.path } });
  }
  return { name: clip.name, samplers, channels: animChannels };
});

// ---------------------------------------------------------------------------
// Assemble GLB
// ---------------------------------------------------------------------------
const gltf = {
  asset: { version: '2.0', generator: 'mario3d original mario-inspired scout generator' },
  extras: {
    style: 'mario-inspired-original',
    nintendoAssets: false,
    note: 'All geometry generated in-repo from primitives; no Nintendo model, texture, or audio asset is used.',
    card: 39,
  },
  scene: 0,
  scenes: [{ nodes: [root] }],
  nodes,
  meshes,
  materials: MATERIALS,
  accessors,
  bufferViews,
  buffers: [{ byteLength: binaryLength }],
  animations,
};

const jsonBytes = Buffer.from(JSON.stringify(gltf), 'utf8');
const jsonPadded = Buffer.alloc(Math.ceil(jsonBytes.length / 4) * 4, 0x20);
jsonBytes.copy(jsonPadded);

const binTotal = chunks.reduce((sum, c) => sum + c.data.byteLength, 0);
const binPadded = Buffer.alloc(Math.ceil(binTotal / 4) * 4, 0);
let offset = 0;
for (const c of chunks) {
  binPadded.set(c.data, offset);
  offset += c.data.byteLength;
}

const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); // 'glTF'
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonPadded.length + 8 + binPadded.length, 8);

const jsonHeader = Buffer.alloc(8);
jsonHeader.writeUInt32LE(jsonPadded.length, 0);
jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(binPadded.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN'

const glb = Buffer.concat([header, jsonHeader, jsonPadded, binHeader, binPadded]);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, glb);

// Count per node instance, not per shared mesh: two glove nodes sharing one
// mesh still cost two draw calls and two copies of the triangles.
const triangles = nodes.reduce((sum, meshNode) => {
  if (meshNode.mesh === undefined) return sum;
  return sum + meshes[meshNode.mesh].primitives
    .reduce((pSum, prim) => pSum + accessors[prim.indices].count / 3, 0);
}, 0);
console.log(
  `wrote ${OUT} (${glb.length} bytes, ${animations.length} clips: `
  + `${animations.map((a) => a.name).join(', ')}, ${nodes.length} nodes, `
  + `${meshes.length} meshes, ${triangles} triangles)`,
);
