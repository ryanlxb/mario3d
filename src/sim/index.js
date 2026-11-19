// Deterministic platformer simulation core shared by the browser and Node tests.
// No DOM / WebGL dependencies: everything here is pure math.

import {
  FIXED_DT,
  GRAVITY,
  JUMP_SPEED,
  MOVE_SPEED,
  PLAYER_HALF_X,
  PLAYER_HALF_Y,
  PLAYER_HALF_Z,
  FALL_KILL_Y,
  RESPAWN_DELAY,
  platformTop,
  overlapsHorizontally,
  overlapsVertically,
} from './physics.js';

const STATE_RUNNING = 'running';
const STATE_RESPAWNING = 'respawning';
const STATE_WON = 'won';

function spawnVelocity() {
  return { vx: 0, vy: 0, vz: 0 };
}

export function createWorld(level) {
  const spawn = level.spawn;
  const world = {
    level,
    player: { x: spawn.x, y: spawn.y, z: spawn.z, ...spawnVelocity() },
    state: STATE_RUNNING,
    respawns: 0,
    elapsed: 0, // seconds
    stepCount: 0,
    accumulator: 0,
    respawnTimer: 0,
    grounded: false,
    prevJump: false,
    jumpBuffer: false,
  };
  return world;
}

export function snapshot(world) {
  const p = world.player;
  return {
    state: world.state,
    player: { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz },
    respawns: world.respawns,
    elapsedMs: world.elapsed * 1000,
    stepCount: world.stepCount,
  };
}

function resetToSpawn(world) {
  const spawn = world.level.spawn;
  const p = world.player;
  p.x = spawn.x;
  p.y = spawn.y;
  p.z = spawn.z;
  p.vx = 0;
  p.vy = 0;
  p.vz = 0;
  world.state = STATE_RUNNING;
  world.respawnTimer = 0;
  world.accumulator = 0;
  world.grounded = false;
  world.prevJump = false;
  world.jumpBuffer = false;
}

// Horizontal direction from input; opposing keys cancel exactly.
function horizontalDir(input) {
  const right = input && input.right ? 1 : 0;
  const left = input && input.left ? 1 : 0;
  return right - left;
}

// One fixed physics tick. `input` is a level snapshot for this tick.
function fixedTick(world, input, jumpPressed) {
  const p = world.player;

  // Horizontal velocity is set directly (no sliding/inertia in the MVP).
  p.vx = horizontalDir(input) * MOVE_SPEED;
  const forward = input && input.forward ? 1 : 0;
  const back = input && input.back ? 1 : 0;
  p.vz = (forward - back) * MOVE_SPEED;

  // Jump only when grounded and the key is freshly pressed.
  if (jumpPressed && world.grounded) {
    p.vy = JUMP_SPEED;
    world.grounded = false;
  }

  p.vy -= GRAVITY * FIXED_DT;

  const prevBottom = p.y - PLAYER_HALF_Y;
  const prevX = p.x;
  p.x += p.vx * FIXED_DT;
  p.z += p.vz * FIXED_DT;
  p.y += p.vy * FIXED_DT;

  // Vertical collision against platform tops. Swept check so no speed tunnels
  // through even very thin platforms.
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
  // Horizontal collision against platform sides (walls). Resolve after vertical
  // so a player standing on a wall top is not pushed sideways.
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

  world.grounded = landed;

  world.stepCount += 1;
  world.elapsed += FIXED_DT;

  // Win check: inside the goal disc at ground level.
  const goal = world.level.goal;
  if (goal) {
    const dx = p.x - goal.x;
    const dz = p.z - goal.z;
    const nearGround = Math.abs(p.y - (goal.y ?? 0)) <= 1.0;
    if (nearGround && Math.hypot(dx, dz) <= goal.r) {
      world.state = STATE_WON;
    }
  }
}

export function step(world, input, dt) {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : FIXED_DT;

  // Restart (R) fully resets to the pristine snapshot, regardless of state.
  if (input && input.restart) {
    resetToSpawn(world);
    world.respawns = 0;
    world.elapsed = 0;
    world.stepCount = 0;
    world.prevJump = false;
    world.jumpBuffer = false;
    return;
  }

  if (world.state === STATE_WON) {
    // Frozen: inputs and time no longer advance.
    return;
  }

  const jumpDown = !!(input && input.jump);
  // Buffer the press until a fixed tick can consume it. Without this, a
  // one-frame press at 144Hz can land in a call that runs zero fixed steps.
  if (jumpDown && !world.prevJump) world.jumpBuffer = true;
  world.prevJump = jumpDown;

  if (world.state === STATE_RESPAWNING) {
    world.jumpBuffer = false;
    world.respawnTimer += safeDt;
    if (world.respawnTimer >= RESPAWN_DELAY) {
      resetToSpawn(world);
      world.respawns += 1;
    }
    return;
  }

  // Running: advance the fixed-step accumulator.
  world.accumulator += safeDt;
  let guard = 0;
  while (world.accumulator >= FIXED_DT - 1e-12 && guard < 240) {
    fixedTick(world, input, world.jumpBuffer);
    world.jumpBuffer = false;
    world.accumulator -= FIXED_DT;
    guard += 1;
    if (world.state !== STATE_RUNNING) break;
    // Falling out of the world starts the respawn sequence.
    if (world.player.y < FALL_KILL_Y) {
      world.state = STATE_RESPAWNING;
      world.respawnTimer = 0;
      break;
    }
  }
}
