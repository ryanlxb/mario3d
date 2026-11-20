import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_CLIPS,
  CLIP_ALIASES,
  resolveClipMap,
  clipFromSnapshot,
  isCanonicalClip,
} from '../../src/render/character-anim.js';

test('canonical clip names are exactly idle/run/jump/fall', () => {
  assert.deepEqual([...CANONICAL_CLIPS], ['idle', 'run', 'jump', 'fall']);
  for (const name of CANONICAL_CLIPS) assert.ok(isCanonicalClip(name), name);
  assert.ok(!isCanonicalClip('Walk'));
  assert.ok(!isCanonicalClip('Jump_Fall'));
});

test('alias table covers the design-doc §6.4 accepted names', () => {
  assert.ok(CLIP_ALIASES.idle.includes('breathing'));
  assert.ok(CLIP_ALIASES.run.includes('walk'));
  assert.ok(CLIP_ALIASES.jump.includes('jump_up'));
  assert.ok(CLIP_ALIASES.fall.includes('jump_fall'));
});

test('resolveClipMap maps aliases (case/separator-insensitive) to canonical names', () => {
  const { clips, fallbacks } = resolveClipMap(['Idle_A', 'Walk', 'JumpUp', 'InAir']);
  assert.equal(clips.idle, 'Idle_A');
  assert.equal(clips.run, 'Walk');
  assert.equal(clips.jump, 'JumpUp');
  assert.equal(clips.fall, 'InAir');
  assert.deepEqual(fallbacks, []);
});

test('resolveClipMap falls back jump->fall->idle and reports the substitution', () => {
  const { clips, fallbacks } = resolveClipMap(['Idle', 'Run']);
  assert.equal(clips.idle, 'Idle');
  assert.equal(clips.run, 'Run');
  assert.equal(clips.jump, 'Idle');
  assert.equal(clips.fall, 'Idle');
  assert.deepEqual(fallbacks, ['jump→idle', 'fall→idle']);
});

test('resolveClipMap does not silently substitute run with a jump alias', () => {
  const { clips } = resolveClipMap(['idle', 'jump', 'fall']);
  assert.equal(clips.run, 'idle');
});

test('resolveClipMap reports missing clips as null when nothing matches', () => {
  const { clips } = resolveClipMap(['spin', 'wave']);
  for (const name of CANONICAL_CLIPS) assert.equal(clips[name], null, name);
});

test('clipFromSnapshot: grounded still -> idle, moving -> run', () => {
  const base = { grounded: true, player: { vx: 0, vy: 0, vz: 0 } };
  assert.equal(clipFromSnapshot(base), 'idle');
  assert.equal(clipFromSnapshot({ grounded: true, player: { vx: 2, vy: 0, vz: 0 } }), 'run');
  assert.equal(clipFromSnapshot({ grounded: true, player: { vx: 0, vy: 0, vz: -6 } }), 'run');
});

test('clipFromSnapshot: airborne rising -> jump, falling -> fall', () => {
  assert.equal(clipFromSnapshot({ grounded: false, player: { vx: 3, vy: 4, vz: 0 } }), 'jump');
  assert.equal(clipFromSnapshot({ grounded: false, player: { vx: 3, vy: -2, vz: 0 } }), 'fall');
  assert.equal(clipFromSnapshot({ grounded: false, player: { vx: 0, vy: 0, vz: 0 } }), 'fall');
});

test('clipFromSnapshot infers groundedness when snap.grounded is absent (v1 snapshots)', () => {
  assert.equal(clipFromSnapshot({ player: { vx: 0, vy: 0, vz: 0 } }), 'idle');
  assert.equal(clipFromSnapshot({ player: { vx: 6, vy: 0, vz: 0 } }), 'run');
  assert.equal(clipFromSnapshot({ player: { vx: 0, vy: 5, vz: 0 } }), 'jump');
  assert.equal(clipFromSnapshot({ player: { vx: 0, vy: -5, vz: 0 } }), 'fall');
});

test('clipFromSnapshot always returns a canonical name', () => {
  for (let i = 0; i < 50; i++) {
    const snap = { player: { vx: (i - 25) * 0.5, vy: ((i * 7) % 9) - 4, vz: 0 } };
    assert.ok(isCanonicalClip(clipFromSnapshot(snap)));
  }
});
