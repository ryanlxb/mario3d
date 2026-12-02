// WebAudio sound-effect player (specs/20 S3–S5; contract §9.5).
//
// Boundaries (spec §A18 / contract §1): this module imports neither `src/sim`
// nor `src/render`. It receives already-drained event objects and plays a sound
// per event type — nothing here reads the world or the DOM tree.
//
// Degradation contract (normal runtime: A7 allows no console.error; the single
// boot-fatal console.error in src/main.js is the sole exception):
//   * no / throwing AudioContext      -> available=false, one console.warn,
//                                        game keeps running (no console.error);
//   * autoplay refused on unlock      -> available=true, unlocked=false, a warn;
//   * muted                           -> no output at all.
//
// Mute is persisted to exactly one boolean `sessionStorage` key (Q5) and is
// always toggleable, even when audio is unavailable (spec A12).

import { EVENT_SOUNDS, soundsForEvents } from './mapping.js';

export const MUTE_STORAGE_KEY = 'mario3d.muted';

function readMuted(storage) {
  try {
    // Only the exact string "true" means muted; anything else is not muted.
    return storage?.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeMuted(storage, muted) {
  try {
    storage?.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Storage can be disabled (private mode / quota); mute simply is not
    // remembered for the tab. Never warn on every keypress.
  }
}

// `options` exists so Node tests can inject fakes; the browser passes nothing.
export function createAudio(options = {}) {
  const {
    storage = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
    warn = (message) => console.warn(`[audio] ${message}`),
    AudioContextCtor =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : undefined,
    fetchImpl = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null,
    baseURL = typeof document !== 'undefined' ? document.baseURI : undefined,
  } = options;

  let available = false;
  let unlocked = false;
  let muted = readMuted(storage);
  let context = null;
  const buffers = new Map(); // path -> AudioBuffer
  let warnedUnavailable = false;

  if (typeof AudioContextCtor === 'function') {
    try {
      context = new AudioContextCtor();
      available = true;
    } catch (error) {
      available = false;
      warnedUnavailable = true;
      // §9.5: warn exactly once; MUST NOT error. Normal-runtime A7 forbids
      // console.error; only the boot-fatal path in src/main.js may emit one.
      warn(`音频不可用，已静音运行（${error && error.name ? error.name : 'init failed'}）`);
    }
  } else if (!warnedUnavailable) {
    warnedUnavailable = true;
    warn('当前环境不支持 WebAudio，已静音运行');
  }

  // Pre-load every clip once. Failures degrade to "that sound is silent" and
  // never surface as console.error.
  function load() {
    if (!available || !fetchImpl || !context) return;
    for (const [type, path] of Object.entries(EVENT_SOUNDS)) {
      const url = baseURL ? new URL(path, baseURL).href : path;
      fetchImpl(url)
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.arrayBuffer();
        })
        .then((data) => context.decodeAudioData(data))
        .then((buffer) => buffers.set(path, buffer))
        .catch(() => warn(`音效加载失败，跳过：${path}（${type}）`));
    }
  }
  load();

  function unlock() {
    if (!available || unlocked || !context) return Promise.resolve(false);
    const done = () => {
      // Trust the context, not the promise: a "suspended" context cannot make
      // sound, so it is not unlocked even when resume() resolved (headless
      // Chromium resolves resume() while staying suspended when there is no
      // audio output device).
      if (context.state !== 'running') {
        warn('音频播放许可未获取，等待下一位用户输入');
        return false;
      }
      unlocked = true;
      return true;
    };
    try {
      const result = context.state === 'running' ? Promise.resolve() : context.resume();
      return Promise.resolve(result).then(done).catch(() => {
        warn('音频播放许可未获取，等待下一位用户输入');
        return false;
      });
    } catch {
      warn('音频播放许可未获取，等待下一位用户输入');
      return Promise.resolve(false);
    }
  }

  // Plays one sound. Returns true when a buffer source was started (the audible
  // path), false when the sound was silent for any reason.
  function play(path) {
    if (!available || !unlocked || muted || !context) return false;
    const buffer = buffers.get(path);
    if (!buffer) return false;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    return true;
  }

  // Consumes one drained event batch. Returns the list of event types that
  // actually started a sound (handy for tests / debugging).
  function playEvents(events) {
    const played = [];
    for (const sound of soundsForEvents(events)) {
      if (play(sound.path)) played.push(sound.type);
    }
    return played;
  }

  function toggleMute() {
    muted = !muted;
    writeMuted(storage, muted);
    return muted;
  }

  return {
    state: () => ({ available, unlocked, muted }),
    unlock,
    playEvents,
    toggleMute,
    // Test/debug hook: how many clips decoded so far.
    loadedCount: () => buffers.size,
    dispose() {
      if (context && typeof context.close === 'function') {
        Promise.resolve(context.close()).catch(() => {});
      }
      context = null;
      available = false;
      unlocked = false;
    },
  };
}
