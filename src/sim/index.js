// Deterministic platformer simulation core shared by the browser and Node tests.
// No DOM / WebGL dependencies: everything here is pure math.
//
// v2 (docs/contracts/v2-sim-contract.md):
//   §2.2 step() ordering, §3.3 jump / coyote / buffer, §6.1 tuning,
//   §6.2 horizontal "target + acceleration" model.
//
// Frame-rate independence also exposes a timestamped-timeline driver:
//   stepTimeline(world, timeline, dt, phaseSeconds)
// where `timeline` is `{ t, key, down }[]`. Input is evaluated at each fixed
// tick boundary against the timeline, never as a per-render-frame boolean.

import {
  FIXED_DT,
  GRAVITY,
  JUMP_SPEED,
  MOVE_SPEED,
  ACCEL_GROUND,
  ACCEL_AIR,
  DECEL_GROUND,
  MIN_JUMP_CUT_SPEED,
  JUMP_HOLD_FULL_TICKS,
  COYOTE_TICKS,
  JUMP_BUFFER_TICKS,
  PLAYER_HALF_X,
  PLAYER_HALF_Y,
  PLAYER_HALF_Z,
  FALL_KILL_Y,
  RESPAWN_DELAY,
  MAX_FRAME_DT,
  MAX_TICKS_PER_FRAME,
  MAX_HEALTH,
  MAX_EVENTS,
  INVULN_MS,
  STOMP_BOUNCE,
  JUMP_MODEL,
} from './tuning.js';
import { platformTop, overlapsHorizontally, overlapsVertically } from './physics.js';
import { normalizeLevel } from './level.js';

const STATE_RUNNING = 'running';
const STATE_RESPAWNING = 'respawning';
const STATE_WON = 'won';
const STATE_GAMEOVER = 'gameover';

// Contract §5.1: a checkpoint activates within `r` horizontally and 1.5 m
// vertically of the player centre.
const CHECKPOINT_HALF_Y = 1.5;

// Facing the player spawns with (and the value `restart` restores, contract
// §3.4: a restarted world is indistinguishable from a fresh one).
const SPAWN_FACING = 1;

function spawnVelocity() {
  return { vx: 0, vy: 0, vz: 0 };
}

export function createWorld(rawLevel) {
  // Contract §2.1: never mutate the caller's level; invalid data is a
  // LevelError (§7.3). Normalisation also fills the optional v2 collections.
  const level = normalizeLevel(rawLevel);
  const spawn = level.spawn;
  return {
    level,
    player: { x: spawn.x, y: spawn.y, z: spawn.z, ...spawnVelocity() },
    state: STATE_RUNNING,
    respawns: 0,
    elapsed: 0, // seconds; advanced once per fixed tick (timeline clock)
    stepCount: 0,
    accumulator: 0,
    respawnTimer: 0,
    grounded: false,
    prevJump: false,
    jumpBufferTicks: 0,
    // Coyote countdown starts at 0: it only becomes non-zero on the tick the
    // player actually leaves the ground. Otherwise a freshly spawned airborne
    // world would allow a free jump.
    coyoteTicks: 0,
    jumpHoldTicks: 0,
    jumping: false,
    facing: SPAWN_FACING,
    // Optional v2 entities (levels without them behave exactly like v1).
    coins: level.coins.map((c) => ({ ...c, collected: false })),
    enemies: level.enemies.map((e) => ({
      ...e,
      alive: true,
      x: e.from.x,
      y: e.from.y,
      z: e.from.z,
      progress: 0, // 0..1 along from -> to, advanced each tick
      direction: 1,
    })),
    checkpoints: level.checkpoints.map((c) => ({ ...c })),
    checkpointIndex: -1,
    goalReached: false,
    health: MAX_HEALTH,
    invulnerableMs: 0,
    events: [],
    eventsDropped: 0,
  };
}

export function snapshot(world) {
  const p = world.player;
  const collected = world.coins.reduce((n, c) => n + (c.collected ? 1 : 0), 0);
  return {
    state: world.state,
    player: { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz },
    respawns: world.respawns,
    elapsedMs: world.elapsed * 1000,
    stepCount: world.stepCount,
    health: world.health,
    coins: collected,
    checkpointIndex: world.checkpointIndex,
    invulnerableMs: world.invulnerableMs,
    hangTimeMs: world.coyoteTicks * FIXED_DT * 1000,
    jumpBufferMs: world.jumpBufferTicks * FIXED_DT * 1000,
    facing: world.facing,
    grounded: world.grounded,
    goal: {
      reached: world.goalReached,
    },
    levelId: world.level.id || 'level1',
    eventsDropped: world.eventsDropped,
  };
}

function emit(world, type, extra) {
  const event = extra ? { type, ...extra } : { type };
  world.events.push(event);
  if (world.events.length > MAX_EVENTS) {
    world.events.shift();
    world.eventsDropped += 1;
  }
}

export function drainEvents(world) {
  const events = world.events;
  world.events = [];
  return events;
}

// Clears the per-run motion state and puts the player at `point`. Event queue
// handling is the caller's choice: `restart` wipes it (contract §3.4) while a
// respawn must keep pending coin / checkpoint events.
function resetPlayerAt(world, point, { clearEvents }) {
  const p = world.player;
  p.x = point.x;
  p.y = point.y;
  p.z = point.z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
  world.state = STATE_RUNNING;
  world.respawnTimer = 0;
  world.accumulator = 0;
  world.grounded = false;
  world.prevJump = false;
  world.jumpBufferTicks = 0;
  world.coyoteTicks = 0;
  world.jumpHoldTicks = 0;
  world.jumping = false;
  if (clearEvents) {
    world.events = [];
    world.eventsDropped = 0;
  }
}

// The position a player should be placed at after a fall or a hit: the most
// recently activated checkpoint, or the level spawn when none was activated
// (v1 A2 semantics, contract §5.1).
function respawnPoint(world) {
  if (world.checkpointIndex >= 0) {
    const cp = world.checkpoints[world.checkpointIndex];
    return { x: cp.x, y: cp.y + PLAYER_HALF_Y, z: cp.z };
  }
  const spawn = world.level.spawn;
  return { x: spawn.x, y: spawn.y, z: spawn.z };
}

function teleport(world, point) {
  const p = world.player;
  p.x = point.x;
  p.y = point.y;
  p.z = point.z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
}

function horizontalDir(input) {
  const right = input && input.right ? 1 : 0;
  const left = input && input.left ? 1 : 0;
  return right - left;
}

// Horizontal input as a direction pair. v3 (docs/contracts/v3-camera-relative-
// input.md §3) adds an optional world-vector path: when both `moveX` and
// `moveZ` are finite the vector wins and the booleans are ignored. Otherwise
// the v2 boolean path is reproduced bit-for-bit.
function horizontalAxes(input) {
  const hasVector =
    input &&
    Number.isFinite(input.moveX) &&
    Number.isFinite(input.moveZ);
  if (hasVector) {
    let x = input.moveX;
    let z = input.moveZ;
    const length = Math.hypot(x, z);
    // Hard guarantee that the target speed never exceeds MOVE_SPEED
    // (contract §3 rule 4; the adapter already normalises).
    if (length > 1) {
      x /= length;
      z /= length;
    }
    return { x, z };
  }
  const forward = input && input.forward ? 1 : 0;
  const back = input && input.back ? 1 : 0;
  return { x: horizontalDir(input), z: forward - back };
}

function moveTowards(value, target, maxDelta) {
  if (value < target) return Math.min(value + maxDelta, target);
  if (value > target) return Math.max(value - maxDelta, target);
  return value;
}

// Contract §6.2: target speed + acceleration, never overshooting the target.
function accelAxis(value, dir, grounded) {
  const target = dir * MOVE_SPEED;
  const rate = grounded ? (dir !== 0 ? ACCEL_GROUND : DECEL_GROUND) : ACCEL_AIR;
  return moveTowards(value, target, rate * FIXED_DT);
}

// Geometric "standing on a platform top" test. Computed fresh at the start of
// every tick so the very first tick after createWorld already uses ground
// acceleration (R1-A1 ②), and so teleporting a player into the air (v1 A5) does
// not inherit a stale grounded flag.
function supported(world) {
  const p = world.player;
  if (p.vy > 0) return false;
  const bottom = p.y - PLAYER_HALF_Y;
  for (const platform of world.level.platforms) {
    if (!overlapsHorizontally(p, platform)) continue;
    if (Math.abs(bottom - platformTop(platform)) <= 1e-6) return true;
  }
  return false;
}

function startJump(world) {
  const p = world.player;
  p.vy = JUMP_SPEED;
  world.grounded = false;
  world.coyoteTicks = 0;
  world.jumpBufferTicks = 0;
  world.jumpHoldTicks = 0;
  world.jumping = true;
  emit(world, 'jump');
}

// Applies the variable-jump-height cut while rising (quantized model: only a
// release before JUMP_HOLD_FULL_TICKS held ticks truncates the rise).
// Contract §3.3 order on each tick after takeoff: gravity first, then the cut.
function applyJumpCut(world, input) {
  if (!world.jumping) return;
  const p = world.player;
  if (input && input.jump) {
    world.jumpHoldTicks += 1;
  } else if (world.jumpHoldTicks < JUMP_HOLD_FULL_TICKS && p.vy > MIN_JUMP_CUT_SPEED) {
    p.vy = MIN_JUMP_CUT_SPEED;
  }
  if (p.vy <= 0) world.jumping = false;
}

// One fixed physics tick. `input` is the level snapshot for this tick.
function fixedTick(world, input) {
  const p = world.player;
  // Ground state for this tick. `world.grounded` carries the landing result of
  // the previous tick; `supported` additionally recognises a world that spawns
  // resting on a platform (so tick 1 already uses ground acceleration).
  const wasGrounded = world.grounded || supported(world);
  world.grounded = wasGrounded;
  let jumped = false;

  // --- 1. input -> horizontal velocity, jump (§3.3) -----------------------
  const axes = horizontalAxes(input);
  p.vx = accelAxis(p.vx, axes.x, wasGrounded);
  p.vz = accelAxis(p.vz, axes.z, wasGrounded);
  if (p.vx !== 0) world.facing = p.vx > 0 ? 1 : -1;

  // Grounded jump uses the buffer; coyote lets a just-left player still jump.
  if (world.jumpBufferTicks > 0 && (world.grounded || world.coyoteTicks > 0)) {
    startJump(world);
    jumped = true;
  }

  // --- 2. gravity + integration ------------------------------------------
  p.vy -= GRAVITY * FIXED_DT;

  // While rising, count held ticks / truncate on early release. Contract §3.3:
  // this tick's gravity is applied before the cut is considered.
  applyJumpCut(world, input);

  const prevBottom = p.y - PLAYER_HALF_Y;
  const prevX = p.x;
  p.x += p.vx * FIXED_DT;
  p.z += p.vz * FIXED_DT;
  p.y += p.vy * FIXED_DT;

  // Vertical collision against platform tops (swept so no tunnelling).
  let landed = false;
  if (p.vy <= 0) {
    for (const platform of world.level.platforms) {
      const top = platformTop(platform);
      if (!overlapsHorizontally(p, platform)) continue;
      const newBottom = p.y - PLAYER_HALF_Y;
      if (prevBottom >= top - 1e-9 && newBottom <= top) {
        p.y = top + PLAYER_HALF_Y;
        p.vy = 0;
        landed = true;
      }
    }
  }
  // Horizontal collision against platform sides (walls), resolved after
  // vertical so a player standing on a wall top is not pushed sideways.
  for (const platform of world.level.platforms) {
    if (!overlapsVertically(p, platform)) continue;
    if (Math.abs(p.z - platform.z) > platform.d / 2 + PLAYER_HALF_Z) continue;
    const left = platform.x - platform.w / 2;
    const right = platform.x + platform.w / 2;
    const prevRight = prevX + PLAYER_HALF_X;
    const prevLeft = prevX - PLAYER_HALF_X;
    const newRight = p.x + PLAYER_HALF_X;
    const newLeft = p.x - PLAYER_HALF_X;
    if (p.vx > 0 && prevRight <= left + 1e-9 && newRight > left) {
      p.x = left - PLAYER_HALF_X;
      p.vx = 0;
    } else if (p.vx < 0 && prevLeft >= right - 1e-9 && newLeft < right) {
      p.x = right + PLAYER_HALF_X;
      p.vx = 0;
    }
  }

  // --- grounded / coyote bookkeeping --------------------------------------
  if (landed) {
    if (!wasGrounded) emit(world, 'land');
    world.coyoteTicks = 0;
    world.jumping = false;
    world.jumpHoldTicks = 0;
  } else if (wasGrounded && !jumped) {
    // Walked off a ledge (a jump already cleared coyote in startJump): start
    // the coyote window.
    world.coyoteTicks = COYOTE_TICKS;
  } else if (world.coyoteTicks > 0) {
    world.coyoteTicks -= 1;
  }
  world.grounded = landed;

  // Jump-buffer consumption on the landing tick (§3.3 / R1-A5 ①).
  if (landed && !jumped && world.jumpBufferTicks > 0) {
    startJump(world);
    jumped = true;
  }

  // Buffer ticks down once per tick, after any consumption.
  if (world.jumpBufferTicks > 0 && !jumped) world.jumpBufferTicks -= 1;

  // --- 3. coins -----------------------------------------------------------
  // (Enemies patrol first so the collision test below uses this tick's
  // position; the patrol itself is a pure function of the fixed tick.)
  for (let index = 0; index < world.coins.length; index++) {
    const coin = world.coins[index];
    if (coin.collected) continue;
    const r = coin.r ?? 0.6;
    if (Math.hypot(p.x - coin.x, p.y - coin.y, p.z - coin.z) <= r) {
      coin.collected = true;
      emit(world, 'coin', { index });
    }
  }

  // --- 4. enemies (patrol, stomp / hurt) ---------------------------------
  advanceEnemies(world);
  for (const enemy of world.enemies) {
    if (!enemy.alive) continue;
    const half = enemy.half;
    if (
      Math.abs(p.x - enemy.x) <= half.x + PLAYER_HALF_X &&
      Math.abs(p.z - enemy.z) <= half.z + PLAYER_HALF_Z &&
      Math.abs(p.y - enemy.y) <= half.y + PLAYER_HALF_Y
    ) {
      if (p.vy < 0 && p.y - PLAYER_HALF_Y >= enemy.y) {
        enemy.alive = false;
        p.vy = STOMP_BOUNCE;
        emit(world, 'stomp', { enemyId: enemy.id });
      } else if (world.invulnerableMs <= 0) {
        world.health -= 1;
        world.invulnerableMs = INVULN_MS;
        emit(world, 'hurt', { health: world.health });
        // A hit sends the player back to the last checkpoint (or spawn) and
        // keeps the run going unless health runs out (contract §5.4).
        teleport(world, respawnPoint(world));
        world.grounded = false;
        world.prevJump = false;
        world.jumpBufferTicks = 0;
        world.coyoteTicks = 0;
        world.jumpHoldTicks = 0;
        world.jumping = false;
        if (world.health <= 0) {
          world.state = STATE_GAMEOVER;
          emit(world, 'gameover');
          return;
        }
      }
    }
  }

  // --- 5. checkpoints (max index, event only on a new activation) --------
  for (let index = 0; index < world.checkpoints.length; index++) {
    if (index <= world.checkpointIndex) continue;
    const cp = world.checkpoints[index];
    const horizontal = Math.hypot(p.x - cp.x, p.z - cp.z);
    if (horizontal <= cp.r && Math.abs(p.y - cp.y) <= CHECKPOINT_HALF_Y) {
      world.checkpointIndex = index;
      emit(world, 'checkpoint', { index });
    }
  }

  world.stepCount += 1;
  world.elapsed += FIXED_DT;
  if (world.invulnerableMs > 0) {
    world.invulnerableMs = Math.max(0, world.invulnerableMs - 1000 * FIXED_DT);
  }

  // --- 6. fall check (before win) ----------------------------------------
  if (p.y < FALL_KILL_Y) {
    world.state = STATE_RESPAWNING;
    world.respawnTimer = 0;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    world.jumpBufferTicks = 0;
    emit(world, 'fell');
    return;
  }

  // --- 7. win check -------------------------------------------------------
  const goal = world.level.goal;
  if (goal) {
    const dx = p.x - goal.x;
    const dz = p.z - goal.z;
    const nearGround = Math.abs(p.y - goal.y) <= 1.0;
    if (nearGround && Math.hypot(dx, dz) <= goal.r) {
      world.state = STATE_WON;
      world.goalReached = true;
      emit(world, 'won');
    }
  }
}

// Enemies walk from -> to at `speed`, turning around at the endpoints. The
// patrol advances one fixed step per tick, so it is deterministic and
// independent of the render frame rate (contract §5.3).
function advanceEnemies(world) {
  for (const enemy of world.enemies) {
    if (!enemy.alive) continue;
    const length = Math.hypot(
      enemy.to.x - enemy.from.x,
      enemy.to.y - enemy.from.y,
      enemy.to.z - enemy.from.z,
    );
    if (length === 0 || enemy.speed === 0) {
      enemy.x = enemy.from.x;
      enemy.y = enemy.from.y;
      enemy.z = enemy.from.z;
      continue;
    }
    enemy.progress += (enemy.speed * enemy.direction * FIXED_DT) / length;
    if (enemy.progress >= 1) {
      enemy.progress = 1;
      enemy.direction = -1;
    } else if (enemy.progress <= 0) {
      enemy.progress = 0;
      enemy.direction = 1;
    }
    enemy.x = enemy.from.x + (enemy.to.x - enemy.from.x) * enemy.progress;
    enemy.y = enemy.from.y + (enemy.to.y - enemy.from.y) * enemy.progress;
    enemy.z = enemy.from.z + (enemy.to.z - enemy.from.z) * enemy.progress;
  }
}

// Shared accumulator loop. `nextInput()` is called once per fixed tick.
function advance(world, dt, nextInput) {
  world.accumulator += dt;
  let guard = 0;
  while (world.accumulator >= FIXED_DT - 1e-12 && guard < MAX_TICKS_PER_FRAME) {
    fixedTick(world, nextInput());
    world.accumulator -= FIXED_DT;
    guard += 1;
    if (world.state !== STATE_RUNNING) break;
    if (world.player.y < FALL_KILL_Y) {
      world.state = STATE_RESPAWNING;
      world.respawnTimer = 0;
      break;
    }
  }
}

function handleRestart(world) {
  resetPlayerAt(world, world.level.spawn, { clearEvents: true });
  world.respawns = 0;
  world.elapsed = 0;
  world.stepCount = 0;
  world.health = MAX_HEALTH;
  world.checkpointIndex = -1;
  world.goalReached = false;
  world.invulnerableMs = 0;
  // A restart must also undo the facing a walk left the world in, otherwise
  // the restarted snapshot would differ from a fresh world (ENT-06).
  world.facing = SPAWN_FACING;
  // Entities are part of the run: a restart restores every coin and enemy
  // (contract §3.4 / §5.2 / §5.3).
  for (const coin of world.coins) coin.collected = false;
  for (const enemy of world.enemies) {
    enemy.alive = true;
    enemy.x = enemy.from.x;
    enemy.y = enemy.from.y;
    enemy.z = enemy.from.z;
    enemy.progress = 0;
    enemy.direction = 1;
  }
}

function respawnFrame(world, dt) {
  world.jumpBufferTicks = 0;
  world.respawnTimer += dt;
  if (world.respawnTimer >= RESPAWN_DELAY) {
    const point = respawnPoint(world);
    // A respawn keeps the coin / checkpoint events produced before the fall;
    // only the position and motion state reset.
    resetPlayerAt(world, point, { clearEvents: false });
    world.respawns += 1;
    emit(world, 'respawn', { checkpointIndex: world.checkpointIndex });
  }
}

function cleanDt(dt) {
  const safe = Number.isFinite(dt) && dt > 0 ? dt : FIXED_DT;
  return Math.min(safe, MAX_FRAME_DT);
}

// True when `input` describes a timestamped event timeline rather than a
// per-frame boolean snapshot. Accepts either a bare event array or
// `{ timeline, phase? }`. This lets callers drive the fixed-step core with
// sub-frame-accurate input while the v1 boolean form keeps working unchanged.
function asTimeline(input) {
  if (Array.isArray(input)) return { timeline: input, phase: 0 };
  if (input && Array.isArray(input.timeline)) {
    return { timeline: input.timeline, phase: Number(input.phase) || 0 };
  }
  return null;
}

export function step(world, input, dt) {
  const timeline = asTimeline(input);
  if (timeline) {
    stepTimeline(world, timeline.timeline, dt, timeline.phase);
    return;
  }

  const safeDt = cleanDt(dt);

  if (input && input.restart) {
    handleRestart(world);
    return;
  }
  if (world.state === STATE_WON || world.state === STATE_GAMEOVER) return;

  const jumpDown = !!(input && input.jump);
  if (jumpDown && !world.prevJump) world.jumpBufferTicks = JUMP_BUFFER_TICKS;
  world.prevJump = jumpDown;

  if (world.state === STATE_RESPAWNING) {
    respawnFrame(world, safeDt);
    return;
  }

  advance(world, safeDt, () => input);
}

// ---------------------------------------------------------------------------
// Timestamped input timelines (spec S6 / R1-A6).
// ---------------------------------------------------------------------------

export function press(key, t) {
  return { t, key, down: true };
}

export function release(key, t) {
  return { t, key, down: false };
}

// Field aliases so a harness may name its timeline entries either by action
// ("right"/"jump"), by DOM key ("ArrowRight"/" "), or by the v1 key set.
const FIELD_ALIASES = {
  left: ['left', 'arrowleft', 'a'],
  right: ['right', 'arrowright', 'd'],
  forward: ['forward', 'up', 'arrowup', 'w'],
  back: ['back', 'down', 'arrowdown', 's'],
  jump: ['jump', ' ', 'space', 'spacebar'],
  restart: ['restart', 'r'],
};

function fieldForKey(key) {
  const k = String(key).toLowerCase();
  for (const [field, list] of Object.entries(FIELD_ALIASES)) {
    if (list.includes(k)) return field;
  }
  return null;
}

// An event's time: `t` (primary) or `time`/`at`/`atMs` (harness variants).
// Times given in milliseconds are detected heuristically: a time above 5 for a
// 2 s timeline can only be milliseconds.
function eventTime(ev, index) {
  const raw = ev.t ?? ev.time ?? ev.at ?? ev.atMs ?? ev.tMs;
  if (Number.isFinite(raw)) return raw > 5 ? raw / 1000 : raw;
  return index;
}

// An event's press/release state: `down`, or `type: 'press' | 'release'`.
function eventDown(ev) {
  if (typeof ev.down === 'boolean') return ev.down;
  const type = String(ev.type ?? '').toLowerCase();
  return type === 'press' || type === 'down' || type === 'keydown';
}

// Normalises arbitrary harness events to `{ t, field, down }`, dropping events
// that are not input actions.
function normalizeEvents(timeline, phase) {
  const out = [];
  timeline.forEach((ev, index) => {
    if (!ev) return;
    if (typeof ev === 'string') {
      // Shorthand: a bare field name means "press" at its index.
      const field = fieldForKey(ev);
      if (field) out.push({ t: index + phase, field, down: true });
      return;
    }
    const key = ev.key ?? ev.field ?? ev.action;
    const field = fieldForKey(key);
    if (!field) return;
    out.push({ t: eventTime(ev, index) + phase, field, down: eventDown(ev) });
  });
  return out.sort((a, b) => a.t - b.t);
}

function inputFromEvents(events, t) {
  const input = {
    left: false,
    right: false,
    forward: false,
    back: false,
    jump: false,
    restart: false,
  };
  for (const ev of events) {
    if (ev.t > t + 1e-9) break;
    input[ev.field] = ev.down;
  }
  return input;
}

export function sortTimeline(timeline) {
  return [...timeline].sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
}

// Drives `world` for one render frame of `dt` seconds against a timestamped
// timeline. `phase` shifts the whole timeline; `world.elapsed` (only advanced
// by fixed ticks) is the clock the timeline is evaluated against, so results do
// not depend on the render frame rate.
export function stepTimeline(world, timeline, dt, phase = 0) {
  const safeDt = cleanDt(dt);
  const events = normalizeEvents(timeline, phase);

  // `won` / `gameover` freeze the clock, but `restart` must still reach the
  // world (§3.4). The timeline is evaluated at the frozen `world.elapsed`.
  if (world.state === STATE_WON || world.state === STATE_GAMEOVER) {
    if (inputFromEvents(events, world.elapsed).restart) handleRestart(world);
    return;
  }

  if (world.state === STATE_RESPAWNING) {
    respawnFrame(world, safeDt);
    return;
  }

  advance(world, safeDt, () => {
    if (world.state === STATE_WON || world.state === STATE_GAMEOVER) {
      return { restart: false };
    }
    const input = inputFromEvents(events, world.elapsed);
    if (input.restart) {
      handleRestart(world);
      return { restart: false };
    }
    const jumpDown = input.jump;
    if (jumpDown && !world.prevJump) world.jumpBufferTicks = JUMP_BUFFER_TICKS;
    world.prevJump = jumpDown;
    return input;
  });
}

export { JUMP_MODEL };
