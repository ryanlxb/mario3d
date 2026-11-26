// Spec #39 A4 — one self-contained GLB within budget: no external buffer or
// image URI, so the page keeps making zero external requests (A14).
//
// Observable: file size and the buffers/images arrays in the GLB JSON.

import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { readGlbJson, MODEL } from './glb_helpers.mjs';

const MAX_BYTES = 2.5 * 1024 * 1024;

test('#39 A4: single GLB <= 2.5 MiB with no external buffer/image URI', () => {
  const size = statSync(MODEL).size;
  assert.ok(size <= MAX_BYTES, `GLB is ${size} bytes; the spec budget is 2.5 MiB`);

  const glb = readGlbJson();
  for (const [index, buffer] of (glb.buffers || []).entries()) {
    assert.equal(buffer.uri, undefined, `buffers[${index}] must be embedded, found uri=${buffer.uri}`);
  }
  for (const [index, image] of (glb.images || []).entries()) {
    assert.equal(image.uri, undefined, `images[${index}] must be embedded, found uri=${image.uri}`);
  }
});
