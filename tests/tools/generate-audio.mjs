// Regenerates the committed sound-effect assets from src/audio/synth.js.
//
//   node tests/tools/generate-audio.mjs
//
// Audio is committed (not synthesised at page load) so the runtime request list
// and the licence registry stay explicit and auditable (specs/20 S7). The synth
// is deterministic, so re-running this reproduces the exact bytes; a Node test
// asserts the committed files match the renderer.

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { renderSound, SAMPLE_RATE, SOUND_SPECS } from '../../src/audio/synth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'assets/audio');

// 16-bit PCM mono WAV. WAV (not OGG) so the file needs no encoder dependency
// and any browser decodes it; the sounds are short enough for the size budget.
export function encodeWav(samples, sampleRate = SAMPLE_RATE) {
  const channels = 1;
  const bits = 16;
  const bytesPerSample = bits / 8;
  const dataSize = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  buffer.writeUInt16LE(channels * bytesPerSample, 32);
  buffer.writeUInt16LE(bits, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 0x7fff), 44 + i * bytesPerSample);
  }
  return buffer;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(OUT, { recursive: true });
  for (const name of Object.keys(SOUND_SPECS)) {
    const file = path.join(OUT, `${name}.wav`);
    const bytes = encodeWav(renderSound(name));
    writeFileSync(file, bytes);
    console.log(`${path.relative(ROOT, file)} ${bytes.length} bytes`);
  }
}
