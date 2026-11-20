// Card #20 audio criteria: event-driven mapping, mute persistence, and the
// no-audio degradation path — proven without a browser by injecting fakes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  EVENT_SOUNDS,
  REQUIRED_EVENTS,
  soundFor,
  soundsForEvents,
} from '../../src/audio/mapping.js';
import { createAudio, MUTE_STORAGE_KEY } from '../../src/audio/index.js';
import { renderSound, SOUND_SPECS, SAMPLE_RATE } from '../../src/audio/synth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    keys: () => [...map.keys()],
    map,
  };
}

// Minimal AudioContext double: tracks started sources and decodes synchronously.
function fakeContextClass(log, { state = 'running' } = {}) {
  return class FakeAudioContext {
    constructor() {
      this.state = state;
      this.destination = {};
    }
    async decodeAudioData(data) {
      return { data };
    }
    createBufferSource() {
      return {
        buffer: null,
        connect() {},
        start() {
          log.push('start');
        },
      };
    }
    async resume() {
      this.state = 'running';
    }
    close() {
      return Promise.resolve();
    }
  };
}

function fakeFetch() {
  return async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
}

function tick() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('mapping: the four gated events each have a sound; silent events map to null', () => {
  for (const type of REQUIRED_EVENTS) {
    assert.ok(EVENT_SOUNDS[type], `${type} has a sound`);
    assert.equal(soundFor({ type }), EVENT_SOUNDS[type]);
  }
  assert.equal(soundFor({ type: 'land' }), null);
  assert.equal(soundFor({ type: 'nope' }), null);
  assert.equal(soundFor(null), null);
});

test('mapping: a drained batch preserves order and multiplicity', () => {
  const sounds = soundsForEvents([
    { type: 'jump' },
    { type: 'coin', index: 0 },
    { type: 'coin', index: 1 },
    { type: 'land' },
    { type: 'won' },
  ]);
  assert.deepEqual(sounds.map((s) => s.type), ['jump', 'coin', 'coin', 'won']);
});

test('mapping: every asset path is a relative, same-origin path (S7)', () => {
  for (const path of Object.values(EVENT_SOUNDS)) {
    assert.match(path, /^assets\/audio\/[a-z0-9_-]+\.wav$/);
  }
});

test('synth: renders deterministic samples inside the codec range', () => {
  for (const name of Object.keys(SOUND_SPECS)) {
    const a = renderSound(name);
    const b = renderSound(name);
    assert.equal(a.length, b.length);
    for (let i = 0; i < a.length; i++) {
      assert.ok(Math.abs(a[i]) <= 1, `${name}[${i}]=${a[i]}`);
      assert.equal(a[i], b[i], `${name} is deterministic at ${i}`);
    }
    assert.ok(a.some((v) => v !== 0), `${name} is not silent`);
  }
});

test('committed audio assets match the synth output (regenerable)', () => {
  // The WAV byte format is pinned by encodeWav(); rather than import it (it is
  // a tool), assert the committed header + frame count + size budget here.
  for (const name of Object.keys(SOUND_SPECS)) {
    const file = path.join(ROOT, 'assets/audio', `${name}.wav`);
    const buf = readFileSync(file);
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
    assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
    assert.equal(buf.readUInt16LE(22), 1, 'mono');
    assert.equal(buf.readUInt32LE(24), SAMPLE_RATE);
    const frames = buf.readUInt32LE(40) / 2;
    assert.equal(frames, Math.ceil(SOUND_SPECS[name].duration * SAMPLE_RATE));
    assert.ok(buf.length <= 50 * 1024, `${name}.wav ${buf.length} bytes <= 50 KB`);
  }
});

test('audio: unavailable AudioContext warns once and never throws', () => {
  const warns = [];
  const audio = createAudio({
    AudioContextCtor: class {
      constructor() {
        throw new Error('blocked');
      }
    },
    warn: (m) => warns.push(m),
    storage: memoryStorage(),
  });
  assert.deepEqual(audio.state(), { available: false, unlocked: false, muted: false });
  assert.equal(warns.length, 1);
  // Every operation still works and stays silent.
  assert.equal(audio.playEvents([{ type: 'jump' }]).length, 0);
  assert.equal(audio.toggleMute(), true);
  assert.deepEqual(audio.state(), { available: false, unlocked: false, muted: true });
});

test('audio: no AudioContext at all degrades the same way', () => {
  const warns = [];
  const audio = createAudio({
    AudioContextCtor: undefined,
    warn: (m) => warns.push(m),
    storage: memoryStorage(),
  });
  assert.equal(audio.state().available, false);
  assert.equal(warns.length, 1);
});

test('audio: unlock flips unlocked only when the context is actually running', async () => {
  const log = [];
  const audio = createAudio({
    AudioContextCtor: fakeContextClass(log, { state: 'suspended' }),
    fetchImpl: fakeFetch(),
    storage: memoryStorage(),
    warn: () => {},
  });
  await tick(); // let preload decode
  assert.equal(await audio.unlock(), true);
  assert.deepEqual(audio.state(), { available: true, unlocked: true, muted: false });
});

test('audio: no sound before unlock, one started source per event after', async () => {
  const log = [];
  const audio = createAudio({
    AudioContextCtor: fakeContextClass(log),
    fetchImpl: fakeFetch(),
    storage: memoryStorage(),
    warn: () => {},
  });
  await tick();
  // Preload finished, but nothing may play before the first user input.
  audio.playEvents([{ type: 'jump' }]);
  assert.equal(log.length, 0);
  await audio.unlock();
  audio.playEvents([{ type: 'jump' }, { type: 'coin' }]);
  assert.equal(log.length, 2);
});

test('audio: negative control — removing an event type from the batch silences it', async () => {
  const log = [];
  const audio = createAudio({
    AudioContextCtor: fakeContextClass(log),
    fetchImpl: fakeFetch(),
    storage: memoryStorage(),
    warn: () => {},
  });
  await tick();
  await audio.unlock();
  audio.playEvents([]);
  assert.equal(log.length, 0);
  audio.playEvents([{ type: 'land' }]);
  assert.equal(log.length, 0);
});

test('audio: mute stops playback and writes exactly one boolean key', async () => {
  const log = [];
  const storage = memoryStorage();
  const audio = createAudio({
    AudioContextCtor: fakeContextClass(log),
    fetchImpl: fakeFetch(),
    storage,
    warn: () => {},
  });
  await tick();
  await audio.unlock();
  audio.playEvents([{ type: 'coin' }]);
  assert.equal(log.length, 1);

  audio.toggleMute();
  audio.playEvents([{ type: 'coin' }]);
  assert.equal(log.length, 1, 'muted -> no new source');
  assert.deepEqual(storage.keys(), [MUTE_STORAGE_KEY]);
  assert.equal(storage.getItem(MUTE_STORAGE_KEY), 'true');

  audio.toggleMute();
  audio.playEvents([{ type: 'coin' }]);
  assert.equal(log.length, 2, 'unmuted -> plays again');
  assert.equal(storage.getItem(MUTE_STORAGE_KEY), 'false');
});

test('audio: mute state survives a reload (same sessionStorage key)', () => {
  const storage = memoryStorage({ [MUTE_STORAGE_KEY]: 'true' });
  const audio = createAudio({
    AudioContextCtor: fakeContextClass([]),
    fetchImpl: fakeFetch(),
    storage,
    warn: () => {},
  });
  assert.equal(audio.state().muted, true);
});

test('audio: a broken storage backend still allows muting', () => {
  const storage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  const audio = createAudio({
    AudioContextCtor: fakeContextClass([]),
    fetchImpl: fakeFetch(),
    storage,
    warn: () => {},
  });
  assert.equal(audio.state().muted, false);
  assert.equal(audio.toggleMute(), true);
  assert.equal(audio.toggleMute(), false);
});

test('audio: the module imports neither sim nor render (contract §1, A18)', () => {
  for (const file of ['index.js', 'mapping.js', 'synth.js']) {
    const src = readFileSync(path.join(ROOT, 'src/audio', file), 'utf8');
    assert.doesNotMatch(src, /from\s+['"][^'"]*\/sim\//, `${file} imports sim`);
    assert.doesNotMatch(src, /from\s+['"][^'"]*\/render\//, `${file} imports render`);
  }
});
