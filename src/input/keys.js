// Keyboard input mapping (DOM-free so it is unit-testable in Node too).
// Produces the `input` object consumed by src/sim step(world, input, dt).
//
// Contract (docs/contracts/v2-sim-contract.md §3.2): `createInputLatch()` keeps
// a pressed-edge latch so a keydown+keyup pair that lands between two frames is
// still reported to the next `consume()` (NFR-3, "短按不丢").

const LEFT_KEYS = new Set(['arrowleft', 'a']);
const RIGHT_KEYS = new Set(['arrowright', 'd']);
const FORWARD_KEYS = new Set(['arrowup', 'w']);
const BACK_KEYS = new Set(['arrowdown', 's']);
const JUMP_KEYS = new Set([' ', 'space', 'spacebar']);
const RESTART_KEYS = new Set(['r']);

const EMPTY = Object.freeze({});

function normalize(key) {
  return String(key).toLowerCase();
}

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
    const key = normalize(raw);
    if (LEFT_KEYS.has(key)) input.left = true;
    else if (RIGHT_KEYS.has(key)) input.right = true;
    else if (FORWARD_KEYS.has(key)) input.forward = true;
    else if (BACK_KEYS.has(key)) input.back = true;
    else if (JUMP_KEYS.has(key)) input.jump = true;
    else if (RESTART_KEYS.has(key)) input.restart = true;
  }
  return input;
}

export function createInputLatch() {
  const held = new Set();
  let jumpEdge = false;
  let restartEdge = false;

  return {
    press(key) {
      const k = normalize(key);
      if (!held.has(k)) {
        if (JUMP_KEYS.has(k)) jumpEdge = true;
        if (RESTART_KEYS.has(k)) restartEdge = true;
      }
      held.add(k);
    },
    release(key) {
      held.delete(normalize(key));
    },
    clear() {
      held.clear();
      jumpEdge = false;
      restartEdge = false;
    },
    // Returns this frame's Input. `jump` / `restart` are true when the key is
    // currently held *or* a press edge happened since the previous consume, so
    // a sub-frame tap is not lost while a held key still reports as held.
    consume() {
      const input = toInput(held);
      if (jumpEdge) input.jump = true;
      if (restartEdge) input.restart = true;
      jumpEdge = false;
      restartEdge = false;
      return input;
    },
  };
}
