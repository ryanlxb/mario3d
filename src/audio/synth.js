// Procedurally generated sound effects (specs/20 S7, art-direction §8.4).
//
// The audio budget forbids copying Nintendo sounds; this module synthesises
// short, original tones with plain arithmetic. It is DOM-free (it only touches
// a float buffer, not a WebAudio node) so Node can render exact sample data and
// write the committed `assets/audio/*.wav` files from the same code path that
// the browser uses at runtime.
//
// Every sound is a distinct, recognisable envelope; none imitates a trademarked
// cue (see report.json for the sound design note).

export const SAMPLE_RATE = 22050;

// Definitions mirror `docs/design/game-feel.md` §9 (the event table):
//   jump -> short rising blip, coin -> bright two-step ping, hurt -> falling
//   buzz, won -> little four-note arpeggio.
export const SOUND_SPECS = Object.freeze({
  jump: { duration: 0.14, notes: [{ f0: 320, f1: 720, start: 0, len: 0.14 }] },
  coin: {
    duration: 0.16,
    notes: [
      { f0: 1046.5, f1: 1046.5, start: 0, len: 0.07 },
      { f0: 1568.0, f1: 1568.0, start: 0.07, len: 0.09 },
    ],
  },
  hurt: { duration: 0.22, notes: [{ f0: 360, f1: 110, start: 0, len: 0.22 }] },
  won: {
    duration: 0.5,
    notes: [
      { f0: 523.25, f1: 523.25, start: 0, len: 0.11 },
      { f0: 659.25, f1: 659.25, start: 0.11, len: 0.11 },
      { f0: 783.99, f1: 783.99, start: 0.22, len: 0.11 },
      { f0: 1046.5, f1: 1046.5, start: 0.33, len: 0.17 },
    ],
  },
});

// One glide note: a sine sweep f0 -> f1 with an exponential decay envelope.
function addNote(data, note, sampleRate) {
  const start = Math.floor(note.start * sampleRate);
  const len = Math.floor(note.len * sampleRate);
  const end = Math.min(data.length, start + len);
  // Phase is accumulated sample by sample, so the instantaneous frequency of a
  // gliding note is exactly f(t) and the buffer starts at phase 0 (no click).
  let phase = 0;
  for (let i = start; i < end; i++) {
    const progress = len > 1 ? (i - start) / len : 0;
    const f = note.f0 + (note.f1 - note.f0) * progress;
    phase += (2 * Math.PI * f) / sampleRate;
    const decay = Math.exp(-4 * progress);
    // 0.45 keeps the summed arpeggio taps under the WAV peak.
    data[i] += Math.sin(phase) * decay * 0.45;
  }
}

// Renders a sound to a Float32Array in [-1, 1].
export function renderSound(name, sampleRate = SAMPLE_RATE, spec = SOUND_SPECS[name]) {
  if (!spec) throw new Error(`unknown sound: ${name}`);
  const frames = Math.ceil(spec.duration * sampleRate);
  const data = new Float32Array(frames);
  for (const note of spec.notes) addNote(data, note, sampleRate);
  // Short fade-in/out to remove clicks at the buffer edges, then guarantee the
  // samples stay inside the codec range.
  const fade = Math.min(64, Math.floor(frames / 8));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    data[i] *= g;
    data[frames - 1 - i] *= g;
  }
  for (let i = 0; i < frames; i++) {
    if (data[i] > 1) data[i] = 1;
    else if (data[i] < -1) data[i] = -1;
  }
  return data;
}
