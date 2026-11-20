// Card 16 acceptance (specs/16/spec.md A1–A9, S1–S6) plus the TD1 §3.5 matrix
// rows ENT-01..10 / CP-01..04 that back them.
//
// Everything here reads only `snapshot()` / `drainEvents()` except the enemy
// patrol tests, which read the documented `world.enemies[i]` shape (spec Q4 /
// TD1 S5). Fixtures are local and deterministic; no Math.random, no timers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  createWorld,
  step,
  snapshot,
  drainEvents,
  press,
  stepTimeline,
} from '../../src/sim/index.js';
import {
  FIXED_DT,
  MAX_HEALTH,
  INVULN_MS,
  STOMP_BOUNCE,
  MOVE_SPEED,
} from '../../src/sim/tuning.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const LEVEL1 = JSON.parse(
  readFileSync(path.join(here, '../../assets/levels/level1.json'), 'utf8'),
);

const clone = (value) => structuredClone(value);

// --- fixtures ---------------------------------------------------------------

// FIX-ENT as specified by TD1 §3.5: flat platform (top 0), a coin at x=2, a
// checkpoint at x=1 and one stationary enemy at x=5. Components are split so
// tests can drop the parts they do not want (e.g. a checkpoint would activate
// on tick 1 because the spawn sits inside its radius).
function baseLevel(over = {}) {
  return {
    spawn: { x: 0, y: 0.8, z: 0 },
    goal: { x: 999, y: 0, z: 0, r: 1 },
    platforms: [{ x: 0, y: -0.5, z: 0, w: 40, h: 1, d: 20 }],
    ...over,
  };
}

const COIN_LEVEL = () =>
  baseLevel({ coins: [{ x: 2, y: 1.3, z: 0, r: 0.6 }] });

const stationaryEnemy = (id, x, y = 0.5, z = 0) => ({
  id,
  from: { x, y, z },
  to: { x, y, z },
  speed: 0,
  half: { x: 0.5, y: 0.5, z: 0.5 },
});

const ENEMY_LEVEL = (health = MAX_HEALTH) => {
  const world = createWorld(
    baseLevel({ enemies: [stationaryEnemy('e', 5)] }),
  );
  world.health = health;
  return world;
};

const COIN_AND_ENEMY_LEVEL = () =>
  baseLevel({
    coins: [{ x: 2, y: 1.3, z: 0, r: 0.6 }],
    enemies: [stationaryEnemy('e', 5)],
  });

function drive(world, input, ticks) {
  for (let i = 0; i < ticks; i += 1) step(world, input, FIXED_DT);
}

function ticksOf(seconds) {
  return Math.round(seconds / FIXED_DT);
}

// ---------------------------------------------------------------------------
// A1 / ENT-01 / ENT-02: coin pickup counts once and never repeats.
// ---------------------------------------------------------------------------

test('A1 coin pickup: coins 0→1, exactly one {type:"coin", index:0}', () => {
  const world = createWorld(COIN_LEVEL());
  assert.equal(snapshot(world).coins, 0);

  drive(world, { right: true }, ticksOf(0.8));
  const snap = snapshot(world);
  const events = drainEvents(world);

  assert.equal(snap.coins, 1);
  const coinEvents = events.filter((e) => e.type === 'coin');
  assert.deepEqual(coinEvents, [{ type: 'coin', index: 0 }]);
  assert.equal(snap.health, MAX_HEALTH);
  assert.equal(snap.checkpointIndex, -1);

  // Walk back to the origin and pause: the coin is not counted twice and no
  // second coin event is emitted (ENT-02).
  drive(world, { left: true }, ticksOf(1.0));
  drive(world, {}, ticksOf(0.2));
  assert.equal(snapshot(world).coins, 1);
  assert.equal(drainEvents(world).filter((e) => e.type === 'coin').length, 0);
});

// ---------------------------------------------------------------------------
// A2: pickup uses a 3D centre distance (vertical offset counts).
// ---------------------------------------------------------------------------

test('A2 coin pickup is a 3D centre distance (dy 0.7 misses, dy 0.5 hits)', () => {
  const miss = createWorld(
    baseLevel({ coins: [{ x: 0, y: 1.5, z: 0, r: 0.6 }] }), // dy = 0.7
  );
  drive(miss, {}, 5);
  assert.equal(snapshot(miss).coins, 0, 'dy 0.7 > r 0.6 must not pick up');

  const hit = createWorld(
    baseLevel({ coins: [{ x: 0, y: 1.3, z: 0, r: 0.6 }] }), // dy = 0.5
  );
  drive(hit, {}, 5);
  assert.equal(snapshot(hit).coins, 1, 'dy 0.5 ≤ r 0.6 must pick up');
});

// ---------------------------------------------------------------------------
// A3 / ENT-04 / ENT-09: stomp kills, bounces, and a dead enemy stops hurting.
// ---------------------------------------------------------------------------

test('A3 stomp: kills the enemy, bounces at STOMP_BOUNCE, health unchanged', () => {
  const world = ENEMY_LEVEL();
  world.player.x = 5;
  world.player.y = 3;
  world.player.vy = 0;

  let stomp = null;
  let snap = null;
  for (let i = 0; i < ticksOf(2); i += 1) {
    step(world, {}, FIXED_DT);
    const events = drainEvents(world);
    const hit = events.find((e) => e.type === 'stomp');
    if (hit) {
      stomp = hit;
      snap = snapshot(world);
      break;
    }
  }

  assert.ok(stomp, 'expected a stomp event while falling onto the enemy');
  assert.equal(stomp.enemyId, 'e');
  assert.equal(world.enemies[0].alive, false, 'stomped enemy is dead');
  assert.equal(snap.health, MAX_HEALTH, 'stomping does not cost health');
  assert.ok(
    Math.abs(snap.player.vy - STOMP_BOUNCE) <= 0.3,
    `stomp bounce vy ${snap.player.vy} should be ≈ ${STOMP_BOUNCE}`,
  );

  // A dead enemy no longer collides: stand inside its box on the ground.
  const healthBefore = snapshot(world).health;
  world.player.x = 5;
  world.player.y = 0.8;
  world.player.vx = 0;
  world.player.vy = 0;
  drive(world, {}, ticksOf(0.5));
  const after = drainEvents(world);
  assert.equal(snapshot(world).health, healthBefore, 'dead enemy deals no damage');
  assert.equal(after.filter((e) => e.type === 'stomp' || e.type === 'hurt').length, 0);
});

// ---------------------------------------------------------------------------
// A4 / ENT-05 / ENT-10: sideways hit → -1 health, 1.5 s i-frames, back to CP.
// ---------------------------------------------------------------------------

function hurtOnce() {
  const world = createWorld(
    baseLevel({
      checkpoints: [{ x: 1, y: 0, z: 0, r: 1.0 }],
      enemies: [stationaryEnemy('e', 5)],
    }),
  );
  // The spawn is inside CP1's radius, so it activates on the first tick.
  drive(world, {}, 1);
  assert.equal(snapshot(world).checkpointIndex, 0);
  drainEvents(world);

  world.player.x = 4.2; // just inside the enemy box, on the ground
  world.player.y = 0.8;
  world.player.vx = 0;
  world.player.vy = 0;

  for (let i = 0; i < ticksOf(1); i += 1) {
    step(world, { right: true }, FIXED_DT);
    const events = drainEvents(world);
    if (events.some((e) => e.type === 'hurt')) {
      return { world, snap: snapshot(world), events };
    }
  }
  assert.fail('player never took damage walking into the enemy');
}

test('A4 side contact: 3→2 health, invuln ≈1500 ms, respawn at CP1, v=0', () => {
  const { world, snap, events } = hurtOnce();

  assert.equal(snap.health, 2);
  assert.ok(
    Math.abs(snap.invulnerableMs - INVULN_MS) <= 20,
    `invulnerableMs ${snap.invulnerableMs} should be ≈ ${INVULN_MS}`,
  );
  assert.deepEqual(
    { x: snap.player.x, y: snap.player.y, z: snap.player.z },
    { x: 1, y: 0 + 0.8, z: 0 },
    'hurt teleports to the checkpoint respawn point',
  );
  assert.equal(snap.player.vx, 0);
  assert.equal(snap.player.vy, 0);
  assert.equal(snap.player.vz, 0);
  assert.equal(snap.state, 'running');
  assert.deepEqual(
    events.filter((e) => e.type === 'hurt'),
    [{ type: 'hurt', health: 2 }],
  );
  assert.ok(world.enemies[0].alive, 'side contact does not kill the enemy');
});

// ---------------------------------------------------------------------------
// A5 / ENT-06: i-frames block damage until they expire.
// ---------------------------------------------------------------------------

test('A5 invulnerability: no damage at T+150 ticks, damage again at T+190', () => {
  const { world } = hurtOnce();
  const hurtTick = snapshot(world).stepCount;

  const walkIntoEnemy = () => {
    world.player.x = 4.2;
    world.player.y = 0.8;
    world.player.vx = 0;
    world.player.vy = 0;
    step(world, { right: true }, FIXED_DT);
    return snapshot(world);
  };

  // Advance to 150 ticks after the hit; still invulnerable (≈250 ms left).
  while (snapshot(world).stepCount - hurtTick < 150) {
    step(world, {}, FIXED_DT);
  }
  const guarded = walkIntoEnemy();
  assert.equal(guarded.health, 2, 'still invulnerable at ~1.25 s');
  assert.ok(guarded.invulnerableMs > 0);
  assert.equal(drainEvents(world).filter((e) => e.type === 'hurt').length, 0);

  // Step back out of the enemy box so it cannot hit us between probes.
  world.player.x = 1;
  while (snapshot(world).stepCount - hurtTick < 190) {
    step(world, {}, FIXED_DT);
  }
  assert.equal(snapshot(world).invulnerableMs, 0, 'i-frames have expired');
  const exposed = walkIntoEnemy();
  assert.equal(exposed.health, 1, 'damage resumes after the window');
  assert.equal(drainEvents(world).filter((e) => e.type === 'hurt').length, 1);
});

// ---------------------------------------------------------------------------
// A6 / ENT-07 / TIM-03: gameover freezes time; restart equals a fresh world.
// This is the reviewer's left-walk repro: walking left must leave facing = -1
// before the restart, and restart must reset it to the createWorld value.
// ---------------------------------------------------------------------------

test('A6 gameover then restart deep-equals a fresh world (facing included)', () => {
  const level = baseLevel({ enemies: [stationaryEnemy('e', -2)] });
  const world = createWorld(level);
  world.health = 1;

  // Walk left into the enemy → health 1 → gameover.
  let gameoverEvents = null;
  for (let i = 0; i < ticksOf(3); i += 1) {
    step(world, { left: true }, FIXED_DT);
    const events = drainEvents(world);
    if (events.some((e) => e.type === 'gameover')) {
      gameoverEvents = events;
      break;
    }
  }
  assert.ok(gameoverEvents, 'expected gameover');
  assert.deepEqual(
    gameoverEvents.map((e) => e.type),
    ['hurt', 'gameover'],
  );
  assert.equal(gameoverEvents[0].health, 0);

  const dead = snapshot(world);
  assert.equal(dead.state, 'gameover');
  assert.equal(dead.facing, -1, 'the left-walk really did set facing to -1');

  // Time is frozen: movement input is ignored and the clocks do not advance.
  drive(world, { right: true }, 30);
  const frozen = snapshot(world);
  assert.equal(frozen.elapsedMs, dead.elapsedMs);
  assert.equal(frozen.stepCount, dead.stepCount);
  assert.deepEqual(frozen.player, dead.player);

  // Restart restores every field, facing explicitly compared too.
  step(world, { restart: true }, FIXED_DT);
  const restarted = snapshot(world);
  const fresh = snapshot(createWorld(clone(level)));
  assert.deepEqual(restarted, fresh);
  assert.equal(restarted.facing, fresh.facing);
  assert.equal(restarted.facing, 1);
  assert.equal(restarted.health, MAX_HEALTH);
  assert.equal(restarted.coins, 0);
  assert.equal(restarted.checkpointIndex, -1);
  assert.equal(restarted.elapsedMs, 0);
  assert.equal(restarted.state, 'running');
});

// ---------------------------------------------------------------------------
// A7 / ENT-03 / ENT-09: respawn keeps coins/dead enemies; restart restores.
// ---------------------------------------------------------------------------

test('A7 respawn preserves coins and dead enemies; restart restores both', () => {
  const world = createWorld(COIN_AND_ENEMY_LEVEL());

  // Pick up the coin.
  drive(world, { right: true }, ticksOf(0.65));
  assert.equal(snapshot(world).coins, 1);

  // Stomp the enemy from above.
  world.player.x = 5;
  world.player.y = 3;
  world.player.vx = 0;
  world.player.vy = 0;
  let stomped = false;
  for (let i = 0; i < ticksOf(2) && !stomped; i += 1) {
    step(world, {}, FIXED_DT);
    stomped = drainEvents(world).some((e) => e.type === 'stomp');
  }
  assert.ok(stomped, 'enemy should have been stomped');
  assert.equal(world.enemies[0].alive, false);

  // Fall off the world and finish the 0.5 s respawn.
  world.player.y = -11;
  world.player.vy = 0;
  drive(world, {}, ticksOf(1.2));
  const respawnEvents = drainEvents(world);

  assert.equal(snapshot(world).state, 'running');
  assert.equal(snapshot(world).coins, 1, 'respawn keeps collected coins');
  assert.equal(world.enemies[0].alive, false, 'respawn keeps dead enemies');
  assert.equal(
    respawnEvents.filter((e) => e.type === 'coin' || e.type === 'stomp').length,
    0,
    'respawn emits no new coin/stomp events',
  );

  // Restart restores the world to a fresh state.
  step(world, { restart: true }, FIXED_DT);
  assert.equal(snapshot(world).coins, 0);
  assert.equal(world.enemies[0].alive, true);
  assert.deepEqual(
    { x: world.enemies[0].x, y: world.enemies[0].y, z: world.enemies[0].z },
    { x: 5, y: 0.5, z: 0 },
  );
});

// ---------------------------------------------------------------------------
// A8 / ENT-08: patrol is bounded, deterministic, and ignores the player.
// ---------------------------------------------------------------------------

const PATROL_LEVEL = () =>
  baseLevel({
    // Wide platform so the patrol AABB never leaves it.
    platforms: [{ x: 0, y: -0.5, z: 0, w: 40, h: 1, d: 10 }],
    enemies: [
      {
        id: 'p',
        from: { x: 5, y: 0.5, z: 0 },
        to: { x: 9, y: 0.5, z: 0 },
        speed: 1.5,
        half: { x: 0.5, y: 0.5, z: 0.5 },
      },
    ],
  });

function patrolTrace(playerX) {
  const world = createWorld(PATROL_LEVEL());
  if (playerX !== undefined) world.player.x = playerX;
  const trace = [];
  for (let i = 0; i < ticksOf(10); i += 1) {
    step(world, {}, FIXED_DT);
    const e = world.enemies[0];
    trace.push([e.x, e.y, e.z]);
  }
  return trace;
}

test('A8 patrol stays on the segment, reverses at the ends, and is deterministic', () => {
  const a = patrolTrace();
  const b = patrolTrace();

  for (let i = 0; i < a.length; i += 1) {
    assert.ok(a[i][0] >= 5 - 0.02 && a[i][0] <= 9 + 0.02, `tick ${i} x=${a[i][0]}`);
    assert.ok(Math.abs(a[i][1] - 0.5) < 1e-9 && Math.abs(a[i][2]) < 1e-9);
    assert.deepEqual(a[i], b[i], `tick ${i} is not deterministic`);
  }

  // Direction reverses at both endpoints (10 s at 1.5 m/s over a 4 m segment).
  const signs = [];
  for (let i = 1; i < a.length; i += 1) {
    const d = Math.sign(a[i][0] - a[i - 1][0]);
    if (d !== 0) signs.push(d);
  }
  const reversals = signs.filter((s, i) => i > 0 && s !== signs[i - 1]).length;
  assert.ok(reversals >= 2, `expected endpoint reversals, saw ${reversals}`);

  // Standing on the far side of the patrol line does not change its path.
  assert.deepEqual(patrolTrace(12), a, 'the enemy must not chase the player');
});

test('A8 level1 data: every patrol AABB sits inside a platform with ≥0.5 m margin', () => {
  for (const enemy of LEVEL1.enemies) {
    const half = enemy.half;
    const minX = Math.min(enemy.from.x, enemy.to.x) - half.x;
    const maxX = Math.max(enemy.from.x, enemy.to.x) + half.x;
    const minZ = Math.min(enemy.from.z, enemy.to.z) - half.z;
    const maxZ = Math.max(enemy.from.z, enemy.to.z) + half.z;

    const host = LEVEL1.platforms.find(
      (p) =>
        enemy.from.x - half.x >= p.x - p.w / 2 - 1e-9 &&
        enemy.from.x + half.x <= p.x + p.w / 2 + 1e-9 &&
        enemy.from.z - half.z >= p.z - p.d / 2 - 1e-9 &&
        enemy.from.z + half.z <= p.z + p.d / 2 + 1e-9,
    );
    assert.ok(host, `${enemy.id} patrol start has no host platform`);

    const top = host.y + host.h / 2;
    assert.ok(
      Math.abs(enemy.from.y - half.y - top) <= 0.01,
      `${enemy.id} floats off the platform top`,
    );
    assert.ok(minX - (host.x - host.w / 2) >= 0.5 - 1e-9, `${enemy.id} minX margin`);
    assert.ok(host.x + host.w / 2 - maxX >= 0.5 - 1e-9, `${enemy.id} maxX margin`);
    assert.ok(minZ - (host.z - host.d / 2) >= 0.5 - 1e-9, `${enemy.id} minZ margin`);
    assert.ok(host.z + host.d / 2 - maxZ >= 0.5 - 1e-9, `${enemy.id} maxZ margin`);
    assert.ok(enemy.speed <= MOVE_SPEED / 2, `${enemy.id} speed ≤ half the player`);
  }
});

// ---------------------------------------------------------------------------
// A9 / CON-03 / ENT-10: snapshot fields always present, coins monotonic,
// event payload types correct.
// ---------------------------------------------------------------------------

test('A9 snapshot always exposes finite health/coins/invulnerableMs', () => {
  const world = createWorld(COIN_AND_ENEMY_LEVEL());
  const check = (label) => {
    const s = snapshot(world);
    for (const key of ['health', 'coins', 'invulnerableMs']) {
      assert.ok(Number.isFinite(s[key]), `${label}: ${key} is not finite`);
    }
    assert.ok(s.coins >= 0 && s.invulnerableMs >= 0, `${label}: negative counters`);
    const again = snapshot(world);
    assert.deepEqual(again, s, `${label}: snapshot is stable`);
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(s)));
    return s;
  };

  let last = check('spawn').coins;
  drive(world, { right: true }, ticksOf(1.0));
  let s = check('after walking');
  assert.ok(s.coins >= last, 'coins never decrease before restart');
  last = s.coins;

  world.player.y = -11;
  drive(world, {}, ticksOf(1.2));
  s = check('after respawn');
  assert.ok(s.coins >= last);

  step(world, { restart: true }, FIXED_DT);
  s = check('after restart');
  assert.equal(s.coins, 0, 'restart is the one place coins drop');
});

test('A9 event payloads carry the documented fields and types', () => {
  // Coin payload.
  const coinWorld = createWorld(COIN_LEVEL());
  drive(coinWorld, { right: true }, ticksOf(0.8));
  const coinEvent = drainEvents(coinWorld).find((e) => e.type === 'coin');
  assert.equal(typeof coinEvent.index, 'number');

  // Stomp payload.
  const stompWorld = ENEMY_LEVEL();
  stompWorld.player.x = 5;
  stompWorld.player.y = 3;
  let stompEvent = null;
  for (let i = 0; i < ticksOf(2) && !stompEvent; i += 1) {
    step(stompWorld, {}, FIXED_DT);
    stompEvent = drainEvents(stompWorld).find((e) => e.type === 'stomp');
  }
  assert.equal(typeof stompEvent.enemyId, 'string');
  assert.equal(stompEvent.enemyId, 'e');

  // Hurt payload.
  const { events } = hurtOnce();
  const hurtEvent = events.find((e) => e.type === 'hurt');
  assert.equal(typeof hurtEvent.health, 'number');
  assert.equal(hurtEvent.health, 2);
});

// ---------------------------------------------------------------------------
// CP-01..CP-04 (TD1 §3.5): checkpoints record the highest index and drive the
// respawn point.
// ---------------------------------------------------------------------------

test('CP-01 walking into a checkpoint records index 0 exactly once', () => {
  const world = createWorld(
    baseLevel({ checkpoints: [{ x: 3, y: 0, z: 0, r: 1.0 }] }),
  );
  drive(world, { right: true }, ticksOf(2));
  const events = drainEvents(world);
  assert.equal(snapshot(world).checkpointIndex, 0);
  assert.deepEqual(
    events.filter((e) => e.type === 'checkpoint'),
    [{ type: 'checkpoint', index: 0 }],
  );

  // Walking back over it again does not re-emit or change the index.
  drive(world, { left: true }, ticksOf(1.5));
  drive(world, { right: true }, ticksOf(1.5));
  assert.equal(snapshot(world).checkpointIndex, 0);
  assert.equal(drainEvents(world).filter((e) => e.type === 'checkpoint').length, 0);
});

test('CP-02 three checkpoints advance 0→1→2 and never go backwards', () => {
  const world = createWorld(
    baseLevel({
      checkpoints: [
        { x: 2, y: 0, z: 0, r: 0.8 },
        { x: 6, y: 0, z: 0, r: 0.8 },
        { x: 10, y: 0, z: 0, r: 0.8 },
      ],
    }),
  );
  const seen = [];
  for (let i = 0; i < ticksOf(3); i += 1) {
    step(world, { right: true }, FIXED_DT);
    const index = snapshot(world).checkpointIndex;
    if (seen.at(-1) !== index) seen.push(index);
  }
  assert.deepEqual(seen, [-1, 0, 1, 2]);

  // Running back over the earlier checkpoints leaves the index at 2.
  drive(world, { left: true }, ticksOf(3));
  assert.equal(snapshot(world).checkpointIndex, 2);
});

test('CP-03 falling after a checkpoint respawns at the checkpoint point', () => {
  const world = createWorld(
    baseLevel({ checkpoints: [{ x: 3, y: 0, z: 0, r: 0.8 }] }),
  );
  drive(world, { right: true }, ticksOf(2));
  assert.equal(snapshot(world).checkpointIndex, 0);
  drainEvents(world);

  world.player.y = -11;
  world.player.vy = 0;
  drive(world, {}, ticksOf(1.0));
  const s = snapshot(world);
  assert.equal(s.state, 'running');
  assert.equal(s.respawns, 1);
  assert.ok(Math.abs(s.player.x - 3) <= 1e-3);
  assert.ok(Math.abs(s.player.y - 0.8) <= 1e-3);
  assert.ok(Math.abs(s.player.z - 0) <= 1e-3);
  assert.deepEqual(
    [s.player.vx, s.player.vy, s.player.vz],
    [0, 0, 0],
  );
});

test('CP-04 falling with no checkpoint respawns at the level spawn', () => {
  const world = createWorld(baseLevel());
  world.player.x = 12;
  world.player.y = -11;
  world.player.vy = 0;
  drive(world, {}, ticksOf(1.0));
  const s = snapshot(world);
  assert.equal(s.state, 'running');
  assert.equal(s.respawns, 1);
  assert.deepEqual(
    { x: s.player.x, y: s.player.y, z: s.player.z },
    { x: 0, y: 0.8, z: 0 },
  );
});

// ---------------------------------------------------------------------------
// Restart must work through the timestamped-timeline driver too (the path the
// frame-rate-independent step() uses), including out of a frozen gameover.
// ---------------------------------------------------------------------------

test('restart via the timestamped timeline recovers from gameover', () => {
  const level = baseLevel({ enemies: [stationaryEnemy('e', -2)] });
  const world = createWorld(level);
  world.health = 1;

  // Walk left into the enemy until gameover.
  let frame = 0;
  const left = [press('left', 0)];
  while (snapshot(world).state !== 'gameover' && frame < 600) {
    stepTimeline(world, left, FIXED_DT);
    frame += 1;
  }
  assert.equal(snapshot(world).state, 'gameover');
  const frozen = snapshot(world).stepCount;

  // Restart through the timeline; the frozen clock does not advance first.
  stepTimeline(world, [press('restart', 0)], FIXED_DT);
  const restarted = snapshot(world);
  assert.equal(restarted.state, 'running');
  assert.equal(restarted.stepCount, 0);
  assert.ok(frozen > 0);
  assert.deepEqual(restarted, snapshot(createWorld(clone(level))));
});
