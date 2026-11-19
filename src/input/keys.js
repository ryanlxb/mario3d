// Keyboard input mapping (DOM-free so it is unit-testable in Node too).
// Produces the `input` object consumed by src/sim step(world, input, dt).

const LEFT_KEYS = new Set(['arrowleft', 'a']);
const RIGHT_KEYS = new Set(['arrowright', 'd']);
const FORWARD_KEYS = new Set(['arrowup', 'w']);
const BACK_KEYS = new Set(['arrowdown', 's']);
const JUMP_KEYS = new Set([' ', 'space', 'spacebar']);
const RESTART_KEYS = new Set(['r']);

const EMPTY = Object.freeze({});

// Accepts any iterable/set of key strings (case-insensitive).
export function toInput(pressedKeys) {
  if (!pressedKeys) return { ...EMPTY };
  const input = {
    left: false,
    right: false,
    forward: false,
    back: false,
    jump: false,
    restart: false,
  };
  for (const raw of pressedKeys) {
    const key = String(raw).toLowerCase();
    if (LEFT_KEYS.has(key)) input.left = true;
    else if (RIGHT_KEYS.has(key)) input.right = true;
    else if (FORWARD_KEYS.has(key)) input.forward = true;
    else if (BACK_KEYS.has(key)) input.back = true;
    else if (JUMP_KEYS.has(key)) input.jump = true;
    else if (RESTART_KEYS.has(key)) input.restart = true;
  }
  return input;
}
