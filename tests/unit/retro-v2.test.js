// Card #25 (RETRO1) — v2 retrospective guards.
//
// Each block below turns one v2 lesson into an executable check, so the lesson
// cannot silently rot after this context window closes. All checks are pure
// Node (no browser, no network) and run under `make verify`.
//
// Lessons encoded here, with the incident each one comes from:
//
//   1. "Frozen" acceptance was edited four times after the initial freeze
//      (bdcfcb7 → bea547a → f20c0ba → 8b17576 → 3e7a722), each time refreshing
//      MANIFEST.sha256 in the same commit, so `shasum -c` alone can never catch
//      it. The manifest is pinned here too.
//   2. Every DEV card's spec is a byte-for-byte copy of its story spec plus the
//      card's own criteria (measured 99.3–99.6 % body similarity across the six
//      pairs). Six hand-maintained copies WILL drift; the composition is now
//      computed from graph.json and asserted.
//   3. graph.json pointed all five story cards at `specs/6/spec.md`, which never
//      existed. Artifact paths now have to resolve.
//   4. DEV1 shipped JUMP_HOLD_FULL_TICKS = 4 while contract §6.1 publishes 6.
//      That is legal only because report.json declares it; undeclared drift is
//      now a failure.
//   5. A bare import of anything other than `three` would break invariant I2/I6
//      (zero external requests). Checked statically.
//   6. main.js once kept a second copy of MAX_FRAME_DT (documented, deliberate);
//      it must now import the single source from src/sim/tuning.js and declare
//      no copy of its own.
//   7. An ADR without supersedes / superseded-by is never falsifiable.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as tuning from '../../src/sim/tuning.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const sha256 = (rel) =>
  createHash('sha256').update(readFileSync(path.join(ROOT, rel))).digest('hex');

// ---------------------------------------------------------------------------
// 1. v1 frozen acceptance is tamper-evident.
// ---------------------------------------------------------------------------

const FROZEN_DIR = 'specs/1/acceptance';
// sha256 of MANIFEST.sha256 itself. Pinned so that editing a frozen test AND
// refreshing its manifest (exactly what happened four times during v1→v2) is
// still a failure. Updating this constant is a deliberate, reviewable act.
const FROZEN_MANIFEST_SHA256 =
  '2a32ff2f0eb4879dbe584a1b0d53729f37316f8321fb234ad3029e9b9f41b050';

test('v1 frozen acceptance: manifest matches disk and is itself pinned', () => {
  assert.equal(
    sha256(`${FROZEN_DIR}/MANIFEST.sha256`),
    FROZEN_MANIFEST_SHA256,
    'specs/1/acceptance/MANIFEST.sha256 changed — the v1 baseline is frozen',
  );

  const lines = read(`${FROZEN_DIR}/MANIFEST.sha256`)
    .split('\n')
    .filter((line) => line.trim());
  const listed = [];
  for (const line of lines) {
    const [expected, name] = line.split(/\s+/);
    assert.ok(expected && name, `malformed manifest line: ${line}`);
    listed.push(name);
    assert.equal(sha256(`${FROZEN_DIR}/${name}`), expected, `${name} was modified`);
  }

  const onDisk = readdirSync(path.join(ROOT, FROZEN_DIR)).filter(
    (name) => name !== 'MANIFEST.sha256',
  );
  assert.deepEqual(
    onDisk.sort(),
    listed.sort(),
    'files were added to or removed from the frozen v1 suite',
  );
});

// ---------------------------------------------------------------------------
// 2. v2 DEV card specs are mechanically derived, not hand-copied.
// ---------------------------------------------------------------------------

function graph() {
  return JSON.parse(read('specs/6/graph.json'));
}

function cardIds() {
  return JSON.parse(read('specs/6/cards.json')).cards;
}

function devSpecExpected(devId, card, storyId, storyText) {
  const preamble = `# ${devId} ${card.title}\n\n> 上游 story #${storyId}：\`specs/${storyId}/spec.md\`\n\n`;
  const criteria = card.acceptance.criteria.map((c) => `- ${c}\n`).join('');
  return `${preamble}${storyText}\n## 本卡验收判据\n\n${criteria}`;
}

test('each DEV card spec is the composition of its story spec plus its criteria', () => {
  const ids = cardIds();
  const bySymbol = new Map(graph().cards.map((c) => [c.id, c]));
  const devCards = graph().cards.filter((c) => c.type === 'dev');
  assert.ok(devCards.length > 0, 'graph.json declares no dev cards');

  for (const card of devCards) {
    const devId = ids[card.id];
    const storyId = ids[card.parent];
    assert.ok(devId && storyId, `${card.id}: missing card id mapping`);
    assert.ok(card.acceptance?.criteria?.length, `${card.id}: no acceptance criteria`);

    const storyText = read(`specs/${storyId}/spec.md`);
    const expected = devSpecExpected(devId, card, storyId, storyText);
    assert.equal(
      read(`specs/${devId}/spec.md`),
      expected,
      `specs/${devId}/spec.md drifted from its story spec — regenerate it from graph.json`,
    );

    const criteriaMd =
      `# 卡 #${devId} 验收判据\n\n` +
      card.acceptance.criteria.map((c, i) => `${i + 1}. ${c}\n`).join('');
    assert.equal(
      read(`specs/${devId}/acceptance/criteria.md`),
      criteriaMd,
      `specs/${devId}/acceptance/criteria.md drifted from graph.json`,
    );

    const manifest = read(`specs/${devId}/acceptance/MANIFEST.sha256`)
      .split('\n')
      .filter((line) => line.trim());
    for (const line of manifest) {
      const [expectedHash, name] = line.split(/\s+/);
      assert.equal(
        sha256(`specs/${devId}/acceptance/${name}`),
        expectedHash,
        `specs/${devId}/acceptance/${name} does not match its manifest`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 3. graph.json artifact paths must resolve.
// ---------------------------------------------------------------------------

test('every graph.json artifact path exists on disk', () => {
  for (const card of graph().cards) {
    for (const artifact of card.artifacts || []) {
      assert.ok(
        existsSync(path.join(ROOT, artifact.path)),
        `${card.id}: artifact ${artifact.path} does not exist`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 4. contract §6.1 is the single source; tuning.js may only deviate when
//    report.json declares the deviation.
// ---------------------------------------------------------------------------

function contractDefaults() {
  const md = read('docs/contracts/v2-sim-contract.md');
  const section = md.split('### 6.1')[1]?.split('### 6.2')[0];
  assert.ok(section, 'contract §6.1 parameter table not found');
  const out = {};
  for (const line of section.split('\n')) {
    const match = line.match(/^\|\s*`([A-Z_]+)`\s*\|\s*([^|]+?)\s*\|/);
    if (match) out[match[1]] = match[2].trim();
  }
  return out;
}

function parseDefault(cell) {
  const fraction = cell.match(/^(\d+)\s*\/\s*(\d+)/);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  const number = cell.match(/^(-?\d+(?:\.\d+)?)/);
  return number ? Number(number[1]) : null;
}

test('tuning.js matches contract §6.1 unless report.json declares the deviation', () => {
  const published = contractDefaults();
  assert.ok(Object.keys(published).length > 0, 'no parameters parsed from §6.1');

  const report = JSON.parse(read('report.json'));
  const deviations = report.deviations || [];

  for (const [name, cell] of Object.entries(published)) {
    const contractValue = parseDefault(cell);
    assert.notEqual(contractValue, null, `${name}: unparsable contract default "${cell}"`);

    const implemented = tuning[name];
    assert.ok(Number.isFinite(implemented), `${name}: missing from src/sim/tuning.js`);
    if (Math.abs(implemented - contractValue) < 1e-9) continue;

    const declared = deviations.find((d) => String(d.contractSection).includes(name));
    assert.ok(
      declared,
      `${name}: tuning.js has ${implemented} but contract §6.1 publishes ${contractValue} ` +
        'and report.json declares no deviation',
    );
    assert.equal(
      Number(declared.implemented),
      implemented,
      `${name}: report.json says ${declared.implemented}, tuning.js has ${implemented}`,
    );
  }
});

// ---------------------------------------------------------------------------
// 5. Runtime imports stay local (invariant I2 / I6: zero external requests).
// ---------------------------------------------------------------------------

function sourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('src/** imports only `three` and relative paths', () => {
  const allowedBare = new Set(['three']);
  const offenders = [];
  for (const file of sourceFiles(path.join(ROOT, 'src'))) {
    const src = readFileSync(file, 'utf8');
    for (const match of src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      const spec = match[1];
      if (spec.startsWith('.')) continue;
      if (allowedBare.has(spec)) continue;
      offenders.push(`${path.relative(ROOT, file)} -> ${spec}`);
    }
  }
  assert.deepEqual(offenders, [], 'bare imports break the same-origin invariant');
});

// ---------------------------------------------------------------------------
// 6. The single source is imported, never copied.
// ---------------------------------------------------------------------------

test('main.js imports MAX_FRAME_DT from tuning.js instead of declaring it', () => {
  const main = read('src/main.js');
  assert.match(
    main,
    /import\s*\{[^}]*\bMAX_FRAME_DT\b[^}]*\}\s*from\s*'\.\/sim\/tuning\.js'/,
    'src/main.js must import MAX_FRAME_DT from ./sim/tuning.js',
  );
  assert.doesNotMatch(
    main,
    /^const MAX_FRAME_DT = /m,
    'src/main.js must not declare a local MAX_FRAME_DT copy',
  );
  assert.ok(
    Number.isFinite(tuning.MAX_FRAME_DT),
    'src/sim/tuning.js must export a numeric MAX_FRAME_DT',
  );
});

// ---------------------------------------------------------------------------
// 8. Dependency direction (contract §1). `tests/unit/guards.test.js` only bans
//    DOM / three / time / RNG inside sim; it never checked that sim cannot
//    import render, or that input imports nothing. Encode the layering here.
// ---------------------------------------------------------------------------

function moduleOf(file) {
  const rel = path.relative(path.join(ROOT, 'src'), file).split(path.sep);
  return rel.length === 1 ? 'main' : rel[0];
}

function resolveModule(fromFile, spec) {
  const target = path.resolve(path.dirname(fromFile), spec);
  const rel = path.relative(path.join(ROOT, 'src'), target);
  if (rel.startsWith('..')) {
    return rel.startsWith(path.join('..', 'assets')) ? 'assets' : 'ext';
  }
  const parts = rel.split(path.sep);
  return parts.length === 1 ? 'main' : parts[0];
}

test('src/** honours the contract §1 module dependency direction', () => {
  // Downward-only edges, per contract §1. `render -> sim` is the one additional
  // edge present in v2 (src/render/camera.js reads FIXED_DT / MOVE_SPEED); it is
  // pinned to the constants surface only, never to sim internals.
  const ALLOWED = {
    main: new Set(['sim', 'input', 'render', 'ui', 'audio', 'assets']),
    render: new Set(['sim', 'assets']),
    sim: new Set([]),
    input: new Set([]),
    ui: new Set([]),
    audio: new Set([]),
  };
  const RENDER_SIM_ENTRY = path.join('src', 'sim', 'physics.js');

  const violations = [];
  for (const file of sourceFiles(path.join(ROOT, 'src'))) {
    const mod = moduleOf(file);
    const src = readFileSync(file, 'utf8');
    for (const match of src.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue; // bare imports covered by the test above
      const target = resolveModule(file, spec);
      if (target === 'ext') continue;
      if (target === mod) continue; // intra-module import
      if (target === 'main') {
        violations.push(`${path.relative(ROOT, file)} imports main`);
        continue;
      }
      if (!ALLOWED[mod].has(target)) {
        violations.push(`${path.relative(ROOT, file)} (${mod}) -> ${target}`);
      }
      if (mod === 'render' && target === 'sim') {
        const resolved = path.relative(ROOT, path.resolve(path.dirname(file), spec));
        if (resolved !== RENDER_SIM_ENTRY) {
          violations.push(`render -> ${resolved} (only sim/physics.js is allowed)`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], 'upward or unsanctioned cross-module imports');
});

// ---------------------------------------------------------------------------
// 7. Every ADR is falsifiable.
// ---------------------------------------------------------------------------

test('every ADR declares supersedes and superseded-by', () => {
  const dir = path.join(ROOT, 'docs/adr');
  const files = readdirSync(dir).filter((name) => name.endsWith('.md'));
  assert.ok(files.length > 0, 'no ADRs found');

  for (const name of files) {
    const text = readFileSync(path.join(dir, name), 'utf8');
    assert.match(text, /supersedes/, `${name}: missing supersedes field`);
    assert.match(text, /(被取代|superseded-by)/, `${name}: missing superseded-by field`);
    assert.doesNotMatch(
      text,
      /Archivist 或人补/,
      `${name}: still a template placeholder, not a decision`,
    );
  }
});
