// Canonical animation clip mapping for the glTF character.
//
// Pure module: no three.js / DOM imports, so the rules that acceptance reads
// (clip names, alias resolution, state derivation) are unit-testable in Node.
// Source alias table: docs/design/art-direction.md §6.4.

export const CANONICAL_CLIPS = Object.freeze(['idle', 'run', 'jump', 'fall']);

// Canonical name -> accepted source clip names (lower-cased). A source model
// may name its clip `Walk` or `Jump_Fall`; `view().character.clip` must never
// leak those aliases.
export const CLIP_ALIASES = Object.freeze({
  idle: Object.freeze(['idle', 'idle_a', 'breathing']),
  run: Object.freeze(['run', 'walk', 'jog', 'run_a']),
  jump: Object.freeze(['jump', 'jump_start', 'jumpup', 'jump_up']),
  fall: Object.freeze(['fall', 'jump_fall', 'jumpdown', 'inair']),
});

// Substitute order when a canonical clip is absent from the source model
// (§6.4). `run` falls back to idle rather than silently reusing an alias, so a
// missing run clip is visible in credits.json instead of masquerading as run.
export const CLIP_FALLBACKS = Object.freeze({
  idle: Object.freeze(['idle']),
  run: Object.freeze(['run', 'idle']),
  jump: Object.freeze(['jump', 'fall', 'idle']),
  fall: Object.freeze(['fall', 'jump', 'idle']),
});

export function isCanonicalClip(name) {
  return CANONICAL_CLIPS.includes(name);
}

// Maps a model's raw clip names (any case, with separators) to the canonical
// set. Returns `{ clips, fallbacks }`:
//   clips: { idle: sourceName|null, run: ..., jump: ..., fall: ... }
//   fallbacks: ['jump→fall', ...] for every substitution that was needed.
export function resolveClipMap(sourceNames) {
  const byAlias = new Map();
  for (const raw of sourceNames || []) {
    const key = String(raw).trim().toLowerCase();
    if (!byAlias.has(key)) byAlias.set(key, raw);
  }

  const clips = {};
  const fallbacks = [];
  for (const canonical of CANONICAL_CLIPS) {
    let chosen = null;
    for (const candidate of CLIP_FALLBACKS[canonical]) {
      for (const alias of CLIP_ALIASES[candidate]) {
        if (byAlias.has(alias)) {
          chosen = byAlias.get(alias);
          break;
        }
      }
      if (chosen) {
        if (candidate !== canonical) fallbacks.push(`${canonical}→${candidate}`);
        break;
      }
    }
    clips[canonical] = chosen;
  }
  return { clips, fallbacks };
}

// Derives the canonical clip from a world snapshot (contract §8.1):
//   airborne & vy > 0 -> jump; airborne & vy <= 0 -> fall;
//   grounded & horizontal speed > 0.1 -> run; grounded -> idle.
// `snap.grounded` is used when present (v2 snapshots); otherwise groundedness
// is inferred from `vy === 0`, which the fixed-step sim guarantees on landing.
export function clipFromSnapshot(snap) {
  if (!snap || !snap.player) return 'idle';
  const p = snap.player;
  const grounded = typeof snap.grounded === 'boolean' ? snap.grounded : p.vy === 0;
  if (!grounded) return p.vy > 0 ? 'jump' : 'fall';
  const speed = Math.hypot(p.vx, p.vz);
  return speed > 0.1 ? 'run' : 'idle';
}
