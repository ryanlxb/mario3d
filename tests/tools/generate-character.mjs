// Generates the original low-poly character used by the game.
//
// The model is authored in-repo with plain geometry (no third-party art):
// a 3.5-head-tall figurine built from six box parts, with four canonical
// node animations: idle / run / jump / fall. Output is a self-contained GLB
// (JSON + BIN chunk) so the page never needs an external domain.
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
  anchor: [0x2e, 0x4a, 0x6b], // #2E4A6B legs / boots
  accent: [0xf5, 0xe6, 0xc8], // #F5E6C8 head + backpack (facing cue)
};

// ---------------------------------------------------------------------------
// Unit box geometry (1 × 1 × 1 centred at origin), 24 verts / 36 indices.
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Buffers / accessors
// ---------------------------------------------------------------------------
const chunks = []; // { data: Uint8Array, target?: number }
let binaryLength = 0;

function pushView(typedArray, target) {
  const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  const padded = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
  padded.set(bytes);
  const view = { buffer: 0, byteOffset: binaryLength, byteLength: bytes.byteLength };
  if (target) view.target = target;
  chunks.push({ data: padded, view });
  binaryLength += padded.byteLength;
  return { viewIndex: chunks.length - 1, byteLength: bytes.byteLength };
}

const accessors = [];
const bufferViews = [];

function addAccessor(typedArray, { type, componentType, target, min, max }) {
  const { viewIndex } = pushView(typedArray, target);
  if (!chunks[viewIndex].view) throw new Error('unreachable');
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

const box = buildBox();
const minPos = [0, 0, 0];
const maxPos = [0, 0, 0];
for (let i = 0; i < 3; i += 1) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let v = i; v < box.positions.length; v += 3) {
    lo = Math.min(lo, box.positions[v]);
    hi = Math.max(hi, box.positions[v]);
  }
  minPos[i] = lo;
  maxPos[i] = hi;
}
const positionAccessor = addAccessor(box.positions, {
  type: 'VEC3', componentType: FLOAT, target: ARRAY_BUFFER, min: minPos, max: maxPos,
});
const normalAccessor = addAccessor(box.normals, {
  type: 'VEC3', componentType: FLOAT, target: ARRAY_BUFFER,
});
const indexAccessor = addAccessor(box.indices, {
  type: 'SCALAR', componentType: UNSIGNED_SHORT, target: ELEMENT_ARRAY_BUFFER,
});

// ---------------------------------------------------------------------------
// Materials + meshes (one box mesh per palette material)
// ---------------------------------------------------------------------------
const MATERIALS = [
  { name: 'primary', color: COLORS.primary },
  { name: 'anchor', color: COLORS.anchor },
  { name: 'accent', color: COLORS.accent },
].map((m) => ({
  name: m.name,
  pbrMetallicRoughness: {
    baseColorFactor: m.color.map((c) => c / 255).concat(1),
    metallicFactor: 0,
    roughnessFactor: 1,
  },
}));

const meshes = MATERIALS.map((m, i) => ({
  name: `scout_box_${m.name}`,
  primitives: [{
    attributes: { POSITION: positionAccessor, NORMAL: normalAccessor },
    indices: indexAccessor,
    material: i,
  }],
}));

// ---------------------------------------------------------------------------
// Scene graph
// ---------------------------------------------------------------------------
// Character is authored feet-at-origin, facing +Z, 1.56 m tall (§6.1).
const NODE = {
  character: 0, torso: 1, head: 2, armL: 3, armR: 4, legL: 5, legR: 6,
  pack: 7, armLMesh: 8, armRMesh: 9, legLMesh: 10, legRMesh: 11,
};
const nodes = [
  { name: 'Scout', children: [1, 2, 3, 4, 5, 6] },
  { name: 'Torso', translation: [0, 0.825, 0], scale: [0.56, 0.55, 0.32], mesh: 0, children: [7] },
  { name: 'Head', translation: [0, 1.33, 0], scale: [0.42, 0.46, 0.42], mesh: 2 },
  { name: 'ArmL', translation: [0.33, 1.05, 0], children: [8] },
  { name: 'ArmR', translation: [-0.33, 1.05, 0], children: [9] },
  { name: 'LegL', translation: [0.16, 0.52, 0], children: [10] },
  { name: 'LegR', translation: [-0.16, 0.52, 0], children: [11] },
  { name: 'Pack', translation: [0, 0, -0.2], scale: [0.34, 0.3, 0.16], mesh: 2 },
  { name: 'ArmLMesh', translation: [0, -0.22, 0], scale: [0.15, 0.44, 0.18], mesh: 0 },
  { name: 'ArmRMesh', translation: [0, -0.22, 0], scale: [0.15, 0.44, 0.18], mesh: 0 },
  { name: 'LegLMesh', translation: [0, -0.26, 0], scale: [0.2, 0.52, 0.24], mesh: 1 },
  { name: 'LegRMesh', translation: [0, -0.26, 0], scale: [0.2, 0.52, 0.24], mesh: 1 },
];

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

function channel(node, path, keys) {
  return { node, path, keys };
}

const CLIPS = [
  {
    name: 'idle',
    channels: [
      channel(NODE.torso, 'translation', translationKeys([0, 1, 2], [0.825, 0.845, 0.825])),
      channel(NODE.armL, 'rotation', { times: [0, 1, 2], values: [qx(0.06), qx(-0.04), qx(0.06)] }),
      channel(NODE.armR, 'rotation', { times: [0, 1, 2], values: [qx(-0.06), qx(0.04), qx(-0.06)] }),
    ],
  },
  {
    name: 'run',
    channels: [
      channel(NODE.torso, 'translation', translationKeys([0, 0.175, 0.35, 0.525, 0.7], [0.825, 0.86, 0.825, 0.86, 0.825])),
      channel(NODE.legL, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(0.75), qx(0), qx(-0.75), qx(0), qx(0.75)] }),
      channel(NODE.legR, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(-0.75), qx(0), qx(0.75), qx(0), qx(-0.75)] }),
      channel(NODE.armL, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(-0.6), qx(0), qx(0.6), qx(0), qx(-0.6)] }),
      channel(NODE.armR, 'rotation', { times: [0, 0.175, 0.35, 0.525, 0.7], values: [qx(0.6), qx(0), qx(-0.6), qx(0), qx(0.6)] }),
    ],
  },
  {
    name: 'jump',
    channels: [
      channel(NODE.armL, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-1.9), qx(-2.3), qx(-1.9)] }),
      channel(NODE.armR, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-1.9), qx(-2.3), qx(-1.9)] }),
      channel(NODE.legL, 'rotation', { times: [0, 0.2, 0.45], values: [qx(0.35), qx(0.5), qx(0.35)] }),
      channel(NODE.legR, 'rotation', { times: [0, 0.2, 0.45], values: [qx(-0.35), qx(-0.5), qx(-0.35)] }),
      channel(NODE.torso, 'translation', translationKeys([0, 0.2, 0.45], [0.825, 0.87, 0.825])),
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
    samplers.push({ input, output, interpolation: isRotation ? 'LINEAR' : 'LINEAR' });
    animChannels.push({ sampler: samplers.length - 1, target: { node: ch.node, path: ch.path } });
  }
  return { name: clip.name, samplers, channels: animChannels };
});

// ---------------------------------------------------------------------------
// Assemble GLB
// ---------------------------------------------------------------------------
const gltf = {
  asset: { version: '2.0', generator: 'mario3d original scout generator' },
  scene: 0,
  scenes: [{ nodes: [NODE.character] }],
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

console.log(`wrote ${OUT} (${glb.length} bytes, ${animations.length} clips: ${animations.map((a) => a.name).join(', ')})`);
