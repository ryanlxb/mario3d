// Deterministic level-1 bot (spec #18 S2/S3).
//
// The bot is a pure function of the current snapshot plus its own integer state:
// it reads no clock, no RNG, and no DOM, so a fixed tick sequence always
// produces the same run. Strategy:
//
//   * platforms are visited in +x order; the bot steers to the next platform's
//     lane (a z value that keeps it clear of that platform's patrol enemy and
//     passes through its checkpoint),
//   * while grounded it first aligns z (hopping any patrol line it has to
//     cross), then runs to the launch edge and jumps, steering in the air
//     toward the next lane,
//   * it never reads Math.random / Date (contract §9.4: "bot 与关卡可改").

import { PLAYER_HALF_X, PLAYER_HALF_Y, PLAYER_HALF_Z } from '../../src/sim/tuning.js';

// z clearance kept from an enemy patrol AABB (on top of the player half width).
const ENEMY_MARGIN = 1.0;
// How close to the launch edge the bot starts its jump.
const EDGE_JUMP_DISTANCE = 0.55;
// Grounded z alignment tolerance.
const Z_ALIGN_TOLERANCE = 0.2;
// Ticks to hold the jump key for a full-height jump (>= JUMP_HOLD_FULL_TICKS).
const JUMP_HOLD_TICKS = 8;

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

function platformTop(p) {
  return p.y + p.h / 2;
}

// The platform the player is standing on, or -1 when airborne / in the void.
export function platformUnder(level, player) {
  let best = -1;
  let bestTop = -Infinity;
  for (let i = 0; i < level.platforms.length; i++) {
    const p = level.platforms[i];
    const top = platformTop(p);
    if (Math.abs(player.y - PLAYER_HALF_Y - top) > 0.05) continue;
    if (Math.abs(player.x - p.x) > p.w / 2 + PLAYER_HALF_X) continue;
    if (Math.abs(player.z - p.z) > p.d / 2 + PLAYER_HALF_Z) continue;
    if (top > bestTop) {
      bestTop = top;
      best = i;
    }
  }
  return best;
}

// Lane per platform (index-aligned with level.platforms, which the level design
// keeps sorted by x). A lane is the z the bot walks on that platform: pulled
// onto a checkpoint when the platform carries one, then pushed out of any
// enemy patrol AABB with ENEMY_MARGIN to spare.
export function computeLanes(level) {
  const lanes = [];
  let previous = level.spawn.z;
  for (const p of level.platforms) {
    const zMin = p.z - p.d / 2 + 0.5;
    const zMax = p.z + p.d / 2 - 0.5;
    let lane = clamp(previous, zMin, zMax);
    const top = platformTop(p);

    for (const cp of level.checkpoints) {
      const onPlatform =
        Math.abs(cp.x - p.x) <= p.w / 2 &&
        Math.abs(cp.z - p.z) <= p.d / 2 &&
        Math.abs(cp.y - top) <= 0.01;
      if (onPlatform) lane = clamp(cp.z, zMin, zMax);
    }

    for (const enemy of level.enemies) {
      const base = enemy.from.y - enemy.half.y;
      if (Math.abs(base - top) > 0.01) continue;
      const centerX = (enemy.from.x + enemy.to.x) / 2;
      if (Math.abs(centerX - p.x) > p.w / 2) continue;
      const lo = Math.min(enemy.from.z, enemy.to.z) - enemy.half.z - PLAYER_HALF_Z - ENEMY_MARGIN;
      const hi = Math.max(enemy.from.z, enemy.to.z) + enemy.half.z + PLAYER_HALF_Z + ENEMY_MARGIN;
      if (lane > lo && lane < hi) {
        lane = lane - lo <= hi - lane ? lo : hi;
        lane = clamp(lane, zMin, zMax);
      }
    }

    lanes.push(lane);
    previous = lane;
  }
  return lanes;
}

// Does the straight z path from `z0` to `z1` cross this enemy's patrol line on
// the platform the player stands on?
function enemyCrossesZ(enemy, z0, z1, platform, playerX) {
  const base = enemy.from.y - enemy.half.y;
  if (Math.abs(base - platformTop(platform)) > 0.01) return false;
  const x0 = Math.min(enemy.from.x, enemy.to.x) - enemy.half.x - PLAYER_HALF_X;
  const x1 = Math.max(enemy.from.x, enemy.to.x) + enemy.half.x + PLAYER_HALF_X;
  if (playerX < x0 || playerX > x1) return false;
  const lo = Math.min(enemy.from.z, enemy.to.z) - enemy.half.z - PLAYER_HALF_Z - ENEMY_MARGIN;
  const hi = Math.max(enemy.from.z, enemy.to.z) + enemy.half.z + PLAYER_HALF_Z + ENEMY_MARGIN;
  return Math.min(z0, z1) < hi && Math.max(z0, z1) > lo;
}

export function createBot(level) {
  return {
    current: 0,
    jumpHold: 0,
    lanes: computeLanes(level),
  };
}

// One tick of input. `snap` is a snapshot() result.
export function botInput(bot, snap, level) {
  const p = snap.player;
  const last = level.platforms.length - 1;

  if (snap.grounded) {
    const under = platformUnder(level, p);
    if (under >= 0) bot.current = under;
  }
  const current = clamp(bot.current, 0, last);
  const currentPlatform = level.platforms[current];

  // Final platform: walk to the goal flag.
  if (current === last) {
    const goal = level.goal;
    return {
      right: goal.x > p.x + 0.15,
      left: goal.x < p.x - 0.15,
      forward: goal.z > p.z + 0.15,
      back: goal.z < p.z - 0.15,
      jump: false,
      restart: false,
    };
  }

  const targetIndex = current + 1;
  const targetPlatform = level.platforms[targetIndex];
  const tx = targetPlatform.x;
  const tz = bot.lanes[targetIndex];

  const launch = p.x + PLAYER_HALF_X >= currentPlatform.x + currentPlatform.w / 2 - 0.35;
  if (!snap.grounded) {
    // Airborne: hold the jump key for the first ticks so the variable jump
    // height comes out full. While crossing a gap the bot steers toward the
    // next platform; hopping in place (patrol crossing) it holds the current
    // lane instead of drifting.
    const jump = bot.jumpHold > 0;
    if (bot.jumpHold > 0) bot.jumpHold -= 1;
    const steerZ = launch ? tz : p.z;
    return {
      right: launch ? tx > p.x + 0.15 : tx > p.x + 0.05,
      left: launch ? tx < p.x - 0.15 : false,
      forward: steerZ > p.z + 0.1,
      back: steerZ < p.z - 0.1,
      jump,
      restart: false,
    };
  }

  // Grounded: z first, then x (so the bot reaches the launch edge already on the
  // lane that the next platform needs where that shift is too big for the air).
  const zMin = currentPlatform.z - currentPlatform.d / 2 + 0.5;
  const zMax = currentPlatform.z + currentPlatform.d / 2 - 0.5;
  let groundedZ = clamp(tz, zMin, zMax);
  for (let i = 0; i < level.checkpoints.length; i++) {
    const cp = level.checkpoints[i];
    if (i <= snap.checkpointIndex) continue;
    const onPlatform =
      Math.abs(cp.x - currentPlatform.x) <= currentPlatform.w / 2 &&
      Math.abs(cp.z - currentPlatform.z) <= currentPlatform.d / 2 &&
      Math.abs(cp.y - platformTop(currentPlatform)) <= 0.01;
    if (onPlatform) groundedZ = clamp(cp.z, zMin, zMax);
  }

  const dz = groundedZ - p.z;
  if (Math.abs(dz) > Z_ALIGN_TOLERANCE) {
    // Crossing z can cut through a patrol line (the bot deliberately walks a
    // safe lane, but the line itself still has to be crossed). Hop the crossing
    // so it is a stomp at worst, never a side hit.
    const crossing = level.enemies.some((enemy) =>
      enemyCrossesZ(enemy, p.z, groundedZ, currentPlatform, p.x));
    if (crossing) bot.jumpHold = JUMP_HOLD_TICKS;
    return { forward: dz > 0, back: dz < 0, jump: crossing, restart: false };
  }

  // An enemy ahead on our lane: hop it (lands as a stomp, which is harmless)
  // rather than take the hit.
  const enemyAhead = (snap.enemies || level.enemies).some((e) => {
    const ex = e.x ?? 0;
    return e.alive !== false && ex - p.x > 0 && ex - p.x < 2.2
      && Math.abs((e.z ?? 0) - p.z) < 1.2;
  });
  if (enemyAhead) {
    bot.jumpHold = JUMP_HOLD_TICKS;
    return { right: true, jump: true, restart: false };
  }

  const rightEdge = currentPlatform.x + currentPlatform.w / 2;
  const atEdge = p.x + PLAYER_HALF_X >= rightEdge - EDGE_JUMP_DISTANCE;
  const jump = atEdge;
  if (jump) bot.jumpHold = JUMP_HOLD_TICKS;

  return {
    right: !atEdge && tx > p.x + 0.15,
    left: !atEdge && tx < p.x - 0.15,
    forward: false,
    back: false,
    jump,
    restart: false,
  };
}
