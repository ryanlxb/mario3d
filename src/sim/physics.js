// Deterministic fixed-step physics constants and helpers.
// Units: meters, seconds. See specs/1/spec.md "运行状态契约".
// All tuning values live in ./tuning.js (single source, contract §6.1); this
// module re-exports the geometry constants so existing imports keep working.

export {
  FIXED_DT,
  GRAVITY,
  JUMP_SPEED,
  MOVE_SPEED,
  PLAYER_HALF_X,
  PLAYER_HALF_Y,
  PLAYER_HALF_Z,
  FALL_KILL_Y,
  RESPAWN_DELAY,
} from './tuning.js';

import { PLAYER_HALF_X, PLAYER_HALF_Y, PLAYER_HALF_Z } from './tuning.js';

// Platform box: {x,y,z} is the center, {w,h,d} the full extents.
export function platformTop(p) {
  return p.y + p.h / 2;
}

// True when the player's horizontal footprint overlaps the platform footprint.
export function overlapsHorizontally(player, p) {
  return (
    Math.abs(player.x - p.x) <= p.w / 2 + PLAYER_HALF_X &&
    Math.abs(player.z - p.z) <= p.d / 2 + PLAYER_HALF_Z
  );
}

// True when the player's vertical extent overlaps the platform's.
export function overlapsVertically(player, p) {
  const bottom = p.y - p.h / 2;
  const top = p.y + p.h / 2;
  return player.y + PLAYER_HALF_Y > bottom && player.y - PLAYER_HALF_Y < top;
}
