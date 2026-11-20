// Event -> sound mapping (contract §9.5, specs/20 Q4).
//
// Audio is driven *only* by simulation events drained from the event queue;
// this module therefore knows nothing about the world, the renderer or the
// DOM. It is a pure table so it can be unit-tested in Node.

// Gate events (specs/20 Q4): the four that must be audible.
export const REQUIRED_EVENTS = Object.freeze(['jump', 'coin', 'hurt', 'won']);

// Optional feedback events that may also have a sound; not gated.
export const OPTIONAL_EVENTS = Object.freeze(['land', 'stomp', 'checkpoint', 'fell', 'respawn']);

// Relative, same-origin asset paths (S7: never an absolute / external URL).
export const EVENT_SOUNDS = Object.freeze({
  jump: 'assets/audio/jump.wav',
  coin: 'assets/audio/coin.wav',
  hurt: 'assets/audio/hurt.wav',
  won: 'assets/audio/won.wav',
});

// Returns the asset path for an event type, or null when the event is silent.
export function soundFor(event) {
  if (!event || typeof event.type !== 'string') return null;
  return EVENT_SOUNDS[event.type] ?? null;
}

// Collapses a drained event batch to the sounds it should trigger, preserving
// order and dropping silent events. Duplicate event types are preserved: two
// coins in one frame are two sounds.
export function soundsForEvents(events) {
  if (!Array.isArray(events)) return [];
  const out = [];
  for (const event of events) {
    const path = soundFor(event);
    if (path) out.push({ type: event.type, path });
  }
  return out;
}
