// Deterministic fixed-step physics constants and helpers.
// Units: meters, seconds. See specs/1/spec.md "运行状态契约".

export const FIXED_DT = 1 / 120;
export const GRAVITY = 25;
export const JUMP_SPEED = 9;
export const MOVE_SPEED = 6;
export const PLAYER_HALF_X = 0.4;
export const PLAYER_HALF_Y = 0.8;
export const PLAYER_HALF_Z = 0.4;
export const FALL_KILL_Y = -10;
export const RESPAWN_DELAY = 0.5;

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
