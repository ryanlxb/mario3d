// Card #18 A1 / A8: level 1 data is schema-valid AND passes every geometry gate
// from spec §S5 / DSN1-B §6, with one negative control per gate so the test can
// never silently stop checking.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createWorld, snapshot } from '../../src/sim/index.js';
import { LevelError } from '../../src/sim/level.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const LEVEL = JSON.parse(
  readFileSync(path.join(root, 'assets/levels/level1.json'), 'utf8'),
);
const SCHEMA = JSON.parse(
  readFileSync(path.join(root, 'docs/contracts/v2-level.schema.json'), 'utf8'),
);
const clone = (o) => structuredClone(o);

// --- Minimal JSON-Schema validator (the subset v2-level.schema.json uses) ---
// Supports $ref/#/$defs, type, required, properties, additionalProperties,
// minLength, pattern, minimum, exclusiveMinimum, minItems, default.
function validate(value, schema, rootSchema = SCHEMA, where = '$') {
  const errors = [];
  if (schema.$ref) {
    const name = schema.$ref.replace('#/$defs/', '');
    return validate(value, rootSchema.$defs[name], rootSchema, where);
  }
  if (schema.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return [`${where} must be object`];
    }
    for (const key of schema.required || []) {
      if (!(key in value)) errors.push(`${where}.${key} missing`);
    }
    for (const [key, sub] of Object.entries(schema.properties || {})) {
      if (key in value) errors.push(...validate(value[key], sub, rootSchema, `${where}.${key}`));
    }
    if (schema.additionalProperties === false) {
      const extra = Object.keys(value).filter(
        (k) => !(schema.properties || {})[k],
      );
      for (const k of extra) errors.push(`${where}.${k} not allowed`);
    }
    return errors;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return [`${where} must be array`];
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${where} needs >= ${schema.minItems} items`);
    }
    value.forEach((item, i) => {
      errors.push(...validate(item, schema.items, rootSchema, `${where}[${i}]`));
    });
    return errors;
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') return [`${where} must be string`];
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${where} too short`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${where} does not match ${schema.pattern}`);
    }
    return errors;
  }
  if (schema.type === 'number' || schema.type === 'integer') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return [`${where} must be finite number`];
    }
    if (schema.type === 'integer' && !Number.isInteger(value)) {
      errors.push(`${where} must be integer`);
    }
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push(`${where} < ${schema.minimum}`);
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      errors.push(`${where} <= ${schema.exclusiveMinimum}`);
    }
    return errors;
  }
  if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') return [`${where} must be boolean`];
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${where} not in ${JSON.stringify(schema.enum)}`);
  }
  return errors;
}

function assertSchema(level, label) {
  const errors = validate(level, SCHEMA);
  assert.deepEqual(errors, [], `${label || 'level'} schema errors: ${errors.join('; ')}`);
}

// --- Geometry helpers (spec §S5 / A8) --------------------------------------
const top = (p) => p.y + p.h / 2;

function byX(level) {
  return [...level.platforms].sort((a, b) => a.x - b.x);
}

function edgeGap(a, b) {
  const dx = Math.max(0, b.x - b.w / 2 - (a.x + a.w / 2));
  const dz = Math.max(0, b.z - b.d / 2 - (a.z + a.d / 2));
  return { gap: Math.hypot(dx, dz), dx, dz };
}

function footprintDistance(x, z, p) {
  const dx = Math.max(0, Math.abs(x - p.x) - p.w / 2);
  const dz = Math.max(0, Math.abs(z - p.z) - p.d / 2);
  return Math.hypot(dx, dz);
}

function patrolAabb(enemy) {
  const { half } = enemy;
  return {
    minX: Math.min(enemy.from.x, enemy.to.x) - half.x,
    maxX: Math.max(enemy.from.x, enemy.to.x) + half.x,
    minY: Math.min(enemy.from.y, enemy.to.y) - half.y,
    maxY: Math.max(enemy.from.y, enemy.to.y) + half.y,
    minZ: Math.min(enemy.from.z, enemy.to.z) - half.z,
    maxZ: Math.max(enemy.from.z, enemy.to.z) + half.z,
  };
}

function xzDistanceToAabb(x, z, box) {
  const dx = Math.max(0, box.minX - x, x - box.maxX);
  const dz = Math.max(0, box.minZ - z, z - box.maxZ);
  return Math.hypot(dx, dz);
}

function climbablePair(a, b) {
  const { gap } = edgeGap(a, b);
  return gap <= 3.5 && gap > 0 && Math.abs(top(a) - top(b)) <= 1.2;
}

// --- A1: schema + counts + createWorld + initial snapshot ------------------
test('A1 level1.json passes v2-level.schema.json and the design thresholds', () => {
  assertSchema(LEVEL);
  assert.equal(LEVEL.id, 'level1');
  assert.ok(typeof LEVEL.name === 'string' && LEVEL.name.length > 0);
  assert.ok(LEVEL.platforms.length >= 6, `platforms=${LEVEL.platforms.length}`);
  assert.ok(LEVEL.coins.length >= 10, `coins=${LEVEL.coins.length}`);
  assert.ok(LEVEL.enemies.length >= 1, `enemies=${LEVEL.enemies.length}`);
  assert.ok(LEVEL.checkpoints.length >= 1, `checkpoints=${LEVEL.checkpoints.length}`);
  assert.ok(LEVEL.goal.r > 0);

  const s = snapshot(createWorld(clone(LEVEL)));
  assert.equal(s.levelId, 'level1');
  assert.equal(s.checkpointIndex, -1);
  assert.equal(s.goal.reached, false);
  assert.equal(s.state, 'running');
  assert.equal(s.coins, 0);
  assert.equal(s.health, 3);
});

test('A1 negative control: removing goal.r is a LevelError', () => {
  const broken = clone(LEVEL);
  delete broken.goal.r;
  assert.throws(() => createWorld(broken), (e) => {
    assert.ok(e instanceof LevelError);
    assert.equal(e.name, 'LevelError');
    return true;
  });
  assert.notDeepEqual(validate(broken, SCHEMA), []);
});

test('A1 negative control: a zero-size platform is a LevelError', () => {
  const broken = clone(LEVEL);
  broken.platforms[0].w = 0;
  assert.throws(() => createWorld(broken), LevelError);
});

test('A1 v1 levels still load (contract §7.1 backward compatibility)', () => {
  const flat = {
    spawn: { x: 0, y: 0.8, z: 0 },
    goal: { x: 20, y: 0, z: 0, r: 1.5 },
    platforms: [{ x: 10, y: -0.5, z: 0, w: 40, h: 1, d: 10 }],
  };
  const s = snapshot(createWorld(flat));
  assert.equal(s.levelId, 'level1');
  assert.equal(s.coins, 0);
});

// --- A8: geometry gates -----------------------------------------------------
function geometryErrors(level) {
  const errors = [];
  const platforms = byX(level);

  // Adjacent platforms: edge gap <= 3.5, > 0, |dh| <= 1.2.
  for (let i = 0; i + 1 < platforms.length; i++) {
    const a = platforms[i];
    const b = platforms[i + 1];
    const { gap } = edgeGap(a, b);
    if (!(gap > 0)) errors.push(`platforms ${i}->${i + 1} overlap (gap ${gap})`);
    if (gap > 3.5) errors.push(`platforms ${i}->${i + 1} gap ${gap} > 3.5`);
    const dh = top(b) - top(a);
    if (Math.abs(dh) > 1.2) errors.push(`platforms ${i}->${i + 1} dh ${dh} > 1.2`);
  }

  // Coins: within 2.5 m of a platform, not above top + 2.4, away from respawns.
  const respawns = level.checkpoints.map((c) => ({ x: c.x, y: c.y + 0.8, z: c.z }));
  level.coins.forEach((coin, i) => {
    const near = platforms.filter((p) => footprintDistance(coin.x, coin.z, p) <= 2.5);
    if (near.length === 0) errors.push(`coin ${i} has no platform within 2.5 m`);
    const ceilings = near.map((p) => top(p));
    if (ceilings.length && coin.y > Math.max(...ceilings) + 2.4) {
      errors.push(`coin ${i} y ${coin.y} > top + 2.4`);
    }
    for (const r of respawns) {
      const d = Math.hypot(coin.x - r.x, coin.y - r.y, coin.z - r.z);
      if (d <= 0.9) errors.push(`coin ${i} only ${d.toFixed(2)} m from a respawn`);
    }
  });

  // Enemies: base on a platform top, patrol AABB inside it with >= 0.5 m margin.
  level.enemies.forEach((enemy) => {
    const base = enemy.from.y - enemy.half.y;
    const host = platforms.find(
      (p) =>
        Math.abs(top(p) - base) <= 0.01 &&
        footprintDistance(enemy.from.x, enemy.from.z, p) === 0,
    );
    if (!host) {
      errors.push(`enemy ${enemy.id} base is not on a platform top`);
      return;
    }
    const box = patrolAabb(enemy);
    const marginX = Math.min(box.minX - (host.x - host.w / 2), host.x + host.w / 2 - box.maxX);
    const marginZ = Math.min(box.minZ - (host.z - host.d / 2), host.z + host.d / 2 - box.maxZ);
    if (marginX < 0.5 || marginZ < 0.5) {
      errors.push(`enemy ${enemy.id} patrol margin ${marginX.toFixed(2)}/${marginZ.toFixed(2)} < 0.5`);
    }
    if (enemy.speed > 3.0) errors.push(`enemy ${enemy.id} speed ${enemy.speed} > 3.0`);
  });

  // Checkpoints: centre on a platform top + inside it; respawn clear of enemy
  // patrol sweeps; neighbours <= 60 m apart.
  level.checkpoints.forEach((cp, i) => {
    const host = platforms.find(
      (p) =>
        Math.abs(top(p) - cp.y) <= 0.01 &&
        Math.abs(cp.x - p.x) <= p.w / 2 &&
        Math.abs(cp.z - p.z) <= p.d / 2,
    );
    if (!host) errors.push(`checkpoint ${i} is not on a platform top`);
    for (const enemy of level.enemies) {
      const d = xzDistanceToAabb(cp.x, cp.z, patrolAabb(enemy));
      if (d <= 1.0) errors.push(`checkpoint ${i} only ${d.toFixed(2)} m from enemy ${enemy.id}`);
    }
  });
  for (let i = 0; i + 1 < level.checkpoints.length; i++) {
    const a = level.checkpoints[i];
    const b = level.checkpoints[i + 1];
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    if (d > 60) errors.push(`checkpoints ${i}->${i + 1} spacing ${d.toFixed(1)} > 60`);
  }

  return errors;
}

test('A8 every adjacent platform pair is a reachable, non-overlapping jump', () => {
  const platforms = byX(LEVEL);
  assert.ok(platforms.length >= 6);
  for (let i = 0; i + 1 < platforms.length; i++) {
    assert.ok(climbablePair(platforms[i], platforms[i + 1]),
      `platforms ${i}->${i + 1}: gap ${edgeGap(platforms[i], platforms[i + 1]).gap}`);
  }
});

test('A8 coins / enemies / checkpoints satisfy every placement rule', () => {
  assert.deepEqual(geometryErrors(LEVEL), []);
});

test('A8 negative controls each turn the geometry gate red', () => {
  // P09.x -> 61 : P08->P09 gap becomes 5.0 m.
  const wideGap = clone(LEVEL);
  wideGap.platforms.find((p) => p.x === 58.5).x = 61;
  assert.ok(geometryErrors(wideGap).some((e) => /gap 5/.test(e)), geometryErrors(wideGap));

  // P05.y -> 1.7 : P04->P05 height difference becomes 1.6 m.
  const highStep = clone(LEVEL);
  highStep.platforms.find((p) => p.x === 28).y = 1.7;
  assert.ok(geometryErrors(highStep).some((e) => /dh 1.6/.test(e)), geometryErrors(highStep));

  // CP2 back to (67.5, 2.4, 2): sits on the E2 patrol line.
  const badCp = clone(LEVEL);
  const cp2 = badCp.checkpoints.find((c) => c.x === 65);
  cp2.x = 67.5; cp2.y = 2.4; cp2.z = 2;
  assert.ok(geometryErrors(badCp).some((e) => /from enemy e2/.test(e)), geometryErrors(badCp));

  // A coin lifted beyond top + 2.4 is caught too.
  const highCoin = clone(LEVEL);
  highCoin.coins[0].y += 4;
  assert.ok(geometryErrors(highCoin).some((e) => /top \+ 2.4/.test(e)), geometryErrors(highCoin));
});
