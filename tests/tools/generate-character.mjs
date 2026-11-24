// Generates the original low-poly character used by the game.
//
// #39: the character is a rounded low-poly mascot assembled from icosphere
// parts instead of six boxes. Still authored in-repo with plain geometry (no
// third-party art): a 3.5-head-tall figurine, feet at origin, facing +Z,
// 1.59 m tall, with four canonical node animations: idle / run / jump / fall.
// Output is a self-contained GLB (JSON + BIN chunk) so the page never needs an
// external domain.
//
// Palette and proportions follow docs/design/art-direction.md §4.1, §6.2,
// §6.3. The forbidden Mario-recognisable combination (red cap + moustache +
// round nose + double-breasted overalls) is deliberately absent.
//
// Usage: node tests/tools/generate-character.mjs
// Output: assets/models/scout.glb

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '../../assets/models/scout.glb');

// Palette — docs/design/art-direction.md §4.1 (PLAYER_*).
const COLORS = {
  primary: [0xd2, 0x4a, 0x33], // #D24A33 upper body
  anchor: [0x2e, 0x4a, 0x6b], // #2E4A6B hips / legs / boots (also the eye dots)
  accent: [0xf5, 0xe6, 0xc8], // #F5E6C8 head / mittens / backpack (facing cue)
};

// ---------------------------------------------------------------------------
// Rounded low-poly geometry: icosphere + ellipsoid, flat-shaded, non-indexed.
// ---------------------------------------------------------------------------
function normalize3(v) {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function icosahedron() {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map(normalize3);
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  return { verts, faces };
}

function subdividedSphere(source) {
  const verts = source.verts.slice();
  const midpoints = new Map();
  const midpoint = (a, b) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (midpoints.has(key)) return midpoints.get(key);
    const va = verts[a];
    const vb = verts[b];
    verts.push(normalize3([va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]]));
    midpoints.set(key, verts.length - 1);
    return verts.length - 1;
  };
  const faces = [];
  for (const [a, b, c] of source.faces) {
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    faces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }
  return { verts, faces };
}

const SPHERES = new Map();
function unitSphere(subdivisions) {
  if (!SPHERES.has(subdivisions)) {
    let sphere = icosahedron();
    for (let i = 0; i < subdivisions; i += 1) sphere = subdividedSphere(sphere);
    SPHERES.set(subdivisions, sphere);
  }
  return SPHERES.get(subdivisions);
}

function faceNormal(a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return normalize3([
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ]);
}

function newMesh() {
  return { positions: [], normals: [] };
}

// Bakes an ellipsoid into a mesh. `center`/`scale` are in the owning node's
// local space, so the node transform stays identity and rotations pivot where
// the nodes say they do.
function addEllipsoid(mesh, {
  center = [0, 0, 0], scale = [1, 1, 1], subdivisions = 1,
} = {}) {
  const { verts, faces } = unitSphere(subdivisions);
  for (const [ia, ib, ic] of faces) {
    const points = [ia, ib, ic].map((index) => {
      const v = verts[index];
      return [
        center[0] + v[0] * scale[0],
        center[1] + v[1] * scale[1],
        center[2] + v[2] * scale[2],
      ];
    });
    const normal = faceNormal(points[0], points[1], points[2]);
    for (const point of points) {
      mesh.positions.push(point[0], point[1], point[2]);
      mesh.normals.push(normal[0], normal[1], normal[2]);
    }
  }
  return mesh;
}

// One material per palette entry; each part references exactly one of them.
const MATERIALS = [
  { name: 'primary', color: COLORS.primary },
  { name: 'anchor', color: COLORS.anchor },
  { name: 'accent', color: COLORS.accent },
].map((material) => ({
  name: material.name,
  pbrMetallicRoughness: {
    baseColorFactor: material.color.map((c) => c / 255).concat(1),
    metallicFactor: 0,
    roughnessFactor: 1,
  },
}));
const MAT = { primary: 0, anchor: 1, accent: 2 };

// ---------------------------------------------------------------------------
// Parts. Each mesh is baked in its node's local space, one material per mesh.
// ---------------------------------------------------------------------------
const M = {
  hips: addEllipsoid(newMesh(), { center: [0, 0.60, 0], scale: [0.24, 0.11, 0.19] }),
  torso: addEllipsoid(newMesh(), {
    center: [0, 0.31, 0], scale: [0.28, 0.32, 0.20], subdivisions: 2,
  }),
  head: addEllipsoid(newMesh(), {
    center: [0, 0.21, 0], scale: [0.21, 0.21, 0.20], subdivisions: 2,
  }),
  eyeL: addEllipsoid(newMesh(), { center: [0, 0, 0], scale: [0.04, 0.04, 0.02], subdivisions: 0 }),
  eyeR: addEllipsoid(newMesh(), { center: [0, 0, 0], scale: [0.04, 0.04, 0.02], subdivisions: 0 }),
  pack: addEllipsoid(newMesh(), { scale: [0.15, 0.14, 0.07] }),
  armL: addEllipsoid(newMesh(), {
    center: [0, -0.19, 0], scale: [0.07, 0.20, 0.075],
  }),
  armR: addEllipsoid(newMesh(), {
    center: [0, -0.19, 0], scale: [0.07, 0.20, 0.075],
  }),
  handL: addEllipsoid(newMesh(), { scale: [0.075, 0.075, 0.075] }),
  handR: addEllipsoid(newMesh(), { scale: [0.075, 0.075, 0.075] }),
  legL: addEllipsoid(newMesh(), {
    center: [0, -0.22, 0], scale: [0.09, 0.22, 0.10],
  }),
  legR: addEllipsoid(newMesh(), {
    center: [0, -0.22, 0], scale: [0.09, 0.22, 0.10],
  }),
  bootL: addEllipsoid(newMesh(), { scale: [0.10, 0.07, 0.15] }),
  bootR: addEllipsoid(newMesh(), { scale: [0.10, 0.07, 0.15] }),
};

// Which palette material each part uses (§4.1: primary = upper body,
// anchor = hips/legs/boots (and the dark eye dots), accent = head/gloves/pack).
const PART_MATERIAL = {
  hips: MAT.anchor,
  torso: MAT.primary,
  head: MAT.accent,
  eyeL: MAT.anchor,
  eyeR: MAT.anchor,
  pack: MAT.accent,
  armL: MAT.primary,
  armR: MAT.primary,
  handL: MAT.accent,
  handR: MAT.accent,
  legL: MAT.anchor,
  legR: MAT.anchor,
  bootL: MAT.anchor,
  bootR: MAT.anchor,
};

// ---------------------------------------------------------------------------
// Buffers / accessors
// ---------------------------------------------------------------------------
const chunks = [];
let binaryLength = 0;

function pushView(typedArray, target) {
  const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
  padded.set(bytes);
  const view = { buffer: 0, byteOffset: binaryLength, byteLength: bytes.byteLength };
  if (target) view.target = target;
  chunks.push({ data: padded });
  binaryLength += padded.byteLength;
  return view;
}

const accessors = [];
const bufferViews = [];

function addAccessor(typedArray, {
  type, componentType, target, min, max,
}) {
  bufferViews.push(pushView(typedArray, target));
  const components = type === 'VEC3' ? 3 : type === 'VEC4' ? 4 : 1;
  const accessor = {
    bufferView: bufferViews.length - 1,
    componentType,
    count: typedArray.length / components,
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

const meshes = [];
const meshIndex = {};
for (const [name, mesh] of Object.entries(M)) {
  const positions = new Float32Array(mesh.positions);
  const normals = new Float32Array(mesh.normals);
  const indices = new Uint16Array(positions.length / 3);
  for (let i = 0; i < indices.length; i += 1) indices[i] = i;

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], positions[i + axis]);
      max[axis] = Math.max(max[axis], positions[i + axis]);
    }
  }

  const material = PART_MATERIAL[name];
  if (material === undefined) throw new Error(`part ${name} has no material`);

  const position = addAccessor(positions, {
    type: 'VEC3', componentType: FLOAT, target: ARRAY_BUFFER, min, max,
  });
  const normal = addAccessor(normals, {
    type: 'VEC3', componentType: FLOAT, target: ARRAY_BUFFER,
  });
  const index = addAccessor(indices, {
    type: 'SCALAR', componentType: UNSIGNED_SHORT, target: ELEMENT_ARRAY_BUFFER,
  });

  meshIndex[name] = meshes.length;
  meshes.push({
    name: `scout_${name}`,
    primitives: [{
      attributes: { POSITION: position, NORMAL: normal },
      indices: index,
      material,
    }],
  });
}

// ---------------------------------------------------------------------------
// Scene graph
// ---------------------------------------------------------------------------
// Character is authored feet-at-origin, facing +Z, 1.59 m tall.
// Node transforms are pivots; geometry above is baked relative to them.
//   0 Scout   1 Hips   2 Torso   3 Head   4 ArmL   5 ArmR   6 Pack
//   7 EyeL    8 EyeR   9 HandL  10 HandR 11 LegL  12 LegR  13 BootL 14 BootR
const nodes = [
  { name: 'Scout', children: [1, 2, 11, 12] },
  { name: 'Hips', mesh: meshIndex.hips },
  {
    name: 'Torso',
    translation: [0, 0.55, 0],
    mesh: meshIndex.torso,
    children: [3, 4, 5, 6],
  },
  {
    name: 'Head',
    translation: [0, 0.62, 0],
    mesh: meshIndex.head,
    children: [7, 8],
  },
  {
    name: 'ArmL',
    translation: [0.31, 0.51, 0],
    mesh: meshIndex.armL,
    children: [9],
  },
  {
    name: 'ArmR',
    translation: [-0.31, 0.51, 0],
    mesh: meshIndex.armR,
    children: [10],
  },
  { name: 'Pack', translation: [0, 0.40, -0.255], mesh: meshIndex.pack },
  { name: 'EyeL', translation: [0.075, 0.22, 0.18], mesh: meshIndex.eyeL },
  { name: 'EyeR', translation: [-0.075, 0.22, 0.18], mesh: meshIndex.eyeR },
  { name: 'HandL', translation: [0, -0.37, 0], mesh: meshIndex.handL },
  { name: 'HandR', translation: [0, -0.37, 0], mesh: meshIndex.handR },
  {
    name: 'LegL',
    translation: [0.13, 0.55, 0],
    mesh: meshIndex.legL,
    children: [13],
  },
  {
    name: 'LegR',
    translation: [-0.13, 0.55, 0],
    mesh: meshIndex.legR,
    children: [14],
  },
  { name: 'BootL', translation: [0, -0.48, 0.035], mesh: meshIndex.bootL },
  { name: 'BootR', translation: [0, -0.48, 0.035], mesh: meshIndex.bootR },
];

// ---------------------------------------------------------------------------
// Animations (node channels -> canonical clip names)
// ---------------------------------------------------------------------------
const NODE = {
  torso: 2, head: 3, armL: 4, armR: 5, legL: 11, legR: 12,
};

function qx(angle) {
  return [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
}
function qz(angle) {
  return [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
}
function translationKeys(times, ys, x = 0, z = 0) {
  return { times, values: ys.map((y) => [x, y, z]) };
}
function channel(node, path, keys) {
  return { node, path, keys };
}

const CLIPS = [
  {
    name: 'idle',
    channels: [
      channel(NODE.torso, 'translation', translationKeys([0, 1, 2], [0.55, 0.565, 0.55])),
      channel(NODE.head, 'rotation', { times: [0, 1, 2], values: [qx(0.05), qx(-0.03), qx(0.05)] }),
      channel(NODE.armL, 'rotation', { times: [0, 1, 2], values: [qx(0.08), qx(-0.04), qx(0.08)] }),
      channel(NODE.armR, 'rotation', { times: [0, 1, 2], values: [qx(-0.08), qx(0.04), qx(-0.08)] }),
    ],
  },
  {
    name: 'run',
    channels: [
      channel(NODE.torso, 'translation', translationKeys(
        [0, 0.175, 0.35, 0.525, 0.7], [0.55, 0.575, 0.55, 0.575, 0.55],
      )),
      channel(NODE.torso, 'rotation', {
        times: [0, 0.35, 0.7], values: [qx(0.10), qx(0.10), qx(0.10)],
      }),
      channel(NODE.legL, 'rotation', {
        times: [0, 0.175, 0.35, 0.525, 0.7],
        values: [qx(0.75), qx(0), qx(-0.75), qx(0), qx(0.75)],
      }),
      channel(NODE.legR, 'rotation', {
        times: [0, 0.175, 0.35, 0.525, 0.7],
        values: [qx(-0.75), qx(0), qx(0.75), qx(0), qx(-0.75)],
      }),
      channel(NODE.armL, 'rotation', {
        times: [0, 0.175, 0.35, 0.525, 0.7],
        values: [qx(-0.6), qx(0), qx(0.6), qx(0), qx(-0.6)],
      }),
      channel(NODE.armR, 'rotation', {
        times: [0, 0.175, 0.35, 0.525, 0.7],
        values: [qx(0.6), qx(0), qx(-0.6), qx(0), qx(0.6)],
      }),
    ],
  },
  {
    name: 'jump',
    channels: [
      channel(NODE.armL, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-1.9), qx(-2.3), qx(-1.9)] }),
      channel(NODE.armR, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-1.9), qx(-2.3), qx(-1.9)] }),
      channel(NODE.legL, 'rotation', { times: [0, 0.2, 0.45], values: [qx(0.35), qx(0.5), qx(0.35)] }),
      channel(NODE.legR, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-0.35), qx(-0.5), qx(-0.35)] }),
      channel(NODE.torso, 'translation', translationKeys([0, 0.2, 0.45], [0.55, 0.59, 0.55])),
    ],
  },
  {
    name: 'fall',
    channels: [
      channel(NODE.armL, 'rotation', { times: [0, 0.3, 0.6], values: [qz(1.1), qz(1.35), qz(1.1)] }),
      channel(NODE.armR, 'rotation', { times: [0, 0.3, 0.6], values: [qz(-1.1), qz(-1.35), qz(-1.1)] }),
      channel(NODE.legL, 'rotation', { times: [0, 0.3, 0.6], values: [qx(0.2), qx(0.05), qx(0.2)] }),
      channel(NODE.legR, 'rotation', { times: [0, 0.3, 0.6], values: [qx(-0.2), qx(-0.05), qx(-0.2)] }),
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
  asset: { version: '2.0', generator: 'mario3d original rounded scout generator (#39)' },
  scene: 0,
  scenes: [{ nodes: [0] }],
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

const binTotal = chunks.reduce((sum, chunk) => sum + chunk.data.byteLength, 0);
const binPadded = Buffer.alloc(Math.ceil(binTotal / 4) * 4, 0);
let offset = 0;
for (const chunk of chunks) {
  binPadded.set(chunk.data, offset);
  offset += chunk.data.byteLength;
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

console.log(`wrote ${OUT} (${glb.length} bytes, ${animations.length} clips: ${animations.map((a) => a.name).join(', ')})`);
