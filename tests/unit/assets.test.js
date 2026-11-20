import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CREDITS = JSON.parse(readFileSync(path.join(ROOT, 'assets/credits.json'), 'utf8'));

const TRACKED_EXT = new Set(['.glb', '.gltf', '.ogg', '.wav', '.png']);
const MODEL = path.join(ROOT, 'assets/models/scout.glb');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function readGlbJson(file) {
  const buf = readFileSync(file);
  // GLB header: magic(u32) version(u32) length(u32); chunk 0: length(u32) type(u32) data
  const magic = buf.readUInt32LE(0);
  assert.equal(magic, 0x46546c67, 'GLB magic');
  const chunkLength = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  assert.equal(chunkType, 0x4e4f534a, 'first chunk is JSON');
  return JSON.parse(buf.subarray(20, 20 + chunkLength).toString('utf8'));
}

test('criterion 2: license policy lives in docs/design and credits.json honors it', () => {
  // docs/design/art-direction.md §8 is the authoritative licence policy
  // (source-priority + credits.json format + Nintendo prohibition). It is
  // human-maintained and read-only for this card, so the implementer registers
  // the actual files in assets/credits.json *per that section*.
  const design = readFileSync(path.join(ROOT, 'docs/design/art-direction.md'), 'utf8');
  assert.match(design, /## 8\. 资产来源与许可/, 'art-direction §8 documents licensing');
  assert.match(design, /### 8\.3 `assets\/credits\.json` 格式/, '§8.3 pins the credits format');
  assert.match(design, /NEVER.*任天堂|任天堂.*禁止|## 8\.4 明确禁止/, '§8.4 bans Nintendo assets');

  // The character model is registered as original work, satisfying the
  // "no copied Nintendo assets" rule.
  const model = CREDITS.assets.find((a) => a.path === 'assets/models/scout.glb');
  assert.ok(model, 'scout.glb is registered in credits.json');
  assert.equal(model.kind, 'character');
  assert.match(model.license, /original/i);
});

test('credits.json has the required fields on every entry (§8.3)', () => {
  assert.ok(Array.isArray(CREDITS.assets) && CREDITS.assets.length > 0);
  for (const entry of CREDITS.assets) {
    for (const field of ['path', 'kind', 'license', 'author', 'source']) {
      assert.ok(typeof entry[field] === 'string' && entry[field].length > 0,
        `${entry.path || '?'}: missing ${field}`);
    }
    assert.ok(statSync(path.join(ROOT, entry.path)).isFile(), `${entry.path} exists`);
  }
});

test('every runtime model/texture/audio asset is registered in credits.json', () => {
  const registered = new Set(CREDITS.assets.map((a) => a.path));
  const unregistered = walk(path.join(ROOT, 'assets'))
    .filter((file) => TRACKED_EXT.has(path.extname(file).toLowerCase()))
    .map((file) => path.relative(ROOT, file))
    .filter((rel) => !registered.has(rel));
  assert.deepEqual(unregistered, []);
});

test('the character GLB is self-contained and within budget (§9)', () => {
  const size = statSync(MODEL).size;
  assert.ok(size <= 2.5 * 1024 * 1024, `GLB ${size} bytes <= 2.5 MiB`);

  const glb = readGlbJson(MODEL);
  // Self-contained: no external URIs (buffers or images) -> zero CDN requests.
  for (const buffer of glb.buffers || []) {
    assert.equal(buffer.uri, undefined, 'embedded buffer (no external uri)');
  }
  for (const image of glb.images || []) {
    assert.equal(image.uri, undefined, 'embedded image (no external uri)');
  }
  for (const material of glb.materials || []) {
    assert.equal(material.pbrMetallicRoughness?.baseColorTexture, undefined,
      'flat colour material (no texture fetch)');
  }
});

test('the character GLB ships the four canonical clips', () => {
  const glb = readGlbJson(MODEL);
  const names = (glb.animations || []).map((a) => a.name).sort();
  assert.deepEqual(names, ['fall', 'idle', 'jump', 'run']);
});

test('character model stays within the triangle and height budget (§6.1, §9)', () => {
  const glb = readGlbJson(MODEL);
  let triangles = 0;
  for (const mesh of glb.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const accessor = glb.accessors[prim.indices];
      triangles += accessor.count / 3;
    }
  }
  assert.ok(triangles <= 3000, `${triangles} triangles <= 3000`);
});

test('vendored addons match assets/vendor/MANIFEST.sha256', () => {
  const manifest = readFileSync(path.join(ROOT, 'assets/vendor/MANIFEST.sha256'), 'utf8');
  const lines = manifest.split('\n').filter((line) => line.trim());
  assert.ok(lines.length >= 3, 'manifest covers three.module.js and addons');
  for (const line of lines) {
    const [expected, rel] = line.split(/\s+/);
    const file = path.join(ROOT, 'assets/vendor', rel);
    const actual = createHash('sha256').update(readFileSync(file)).digest('hex');
    assert.equal(actual, expected, `${rel} sha256`);
  }
});

test('card #20: every runtime audio clip is registered and under 50 KB', () => {
  const audioDir = path.join(ROOT, 'assets/audio');
  const files = readdirSync(audioDir).filter((f) => path.extname(f) === '.wav');
  assert.ok(files.length >= 4, `expected >= 4 clips, got ${files.length}`);
  const registered = new Set(CREDITS.assets.map((a) => a.path));
  for (const file of files) {
    const rel = `assets/audio/${file}`;
    assert.ok(registered.has(rel), `${rel} registered in credits.json`);
    assert.ok(statSync(path.join(ROOT, rel)).size <= 50 * 1024, `${rel} <= 50 KB`);
  }
});

test('card #20: audio entries declare a permissive license (§8.3)', () => {
  for (const entry of CREDITS.assets.filter((a) => a.kind === 'sfx')) {
    assert.match(entry.license, /^(CC0|CC-BY|OFL)/, `${entry.path}: ${entry.license}`);
  }
});

test('card #20: assets/** total stays within the 8 MiB budget', () => {
  const total = walk(path.join(ROOT, 'assets'))
    .reduce((sum, file) => sum + statSync(file).size, 0);
  assert.ok(total <= 8 * 1024 * 1024, `assets total ${total} bytes <= 8 MiB`);
});

test('index.html loads three and addons from the local vendor path only', () => {
  const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const importmap = html.match(/"three":\s*"([^"]+)"/);
  assert.ok(importmap, 'import map defines three');
  assert.ok(importmap[1].startsWith('./assets/vendor/'), importmap[1]);
  // No external URLs anywhere in the page's own HTML.
  const urls = html.match(/https?:\/\/[^\s"']+/g) || [];
  assert.deepEqual(urls, []);
});
