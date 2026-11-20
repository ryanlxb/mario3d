// Single source of truth for the v2 tuning values.
// Authoritative table: docs/contracts/v2-sim-contract.md §6.1.
// No other module may hardcode these numbers.

export const FIXED_DT = 1 / 120;

export const GRAVITY = 25; // m/s^2
export const MOVE_SPEED = 6; // m/s
export const ACCEL_GROUND = 60; // m/s^2
export const ACCEL_AIR = 36; // m/s^2
export const DECEL_GROUND = 72; // m/s^2

export const JUMP_SPEED = 9; // m/s
export const MIN_JUMP_CUT_SPEED = 3; // m/s

// Variable jump height is implemented with the contract §3.3 quantized fallback
// (see report.json). The contract default is 6 ticks; 4 (the low end of the
// allowed [4,12] range) is required so that a 50 ms hold is still a full jump
// when a driver samples input once per render frame at 30 Hz (one 30 Hz frame
// covers only 4 fixed ticks). This is DSN2 decision D-2.
export const JUMP_HOLD_FULL_TICKS = 4;

export const COYOTE_TICKS = 12; // 100 ms
export const JUMP_BUFFER_TICKS = 12; // 100 ms

export const PLAYER_HALF_X = 0.4;
export const PLAYER_HALF_Y = 0.8;
export const PLAYER_HALF_Z = 0.4;

export const FALL_KILL_Y = -10;
export const RESPAWN_DELAY = 0.5;

export const STOMP_BOUNCE = 7;
export const MAX_HEALTH = 3;
export const INVULN_MS = 1500;
export const MAX_EVENTS = 256;

export const MAX_FRAME_DT = 0.1;
export const MAX_TICKS_PER_FRAME = 24;

// Declared jump model; must match report.json.jumpModel (R1-A3 ⑤).
export const JUMP_MODEL = 'quantized';
