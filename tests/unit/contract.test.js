// R1-A3 ⑤ / contract §6.1: the declared jump model and tuning single-source.
// `report.json.jumpModel` must match `src/sim/tuning.js` JUMP_MODEL, and every
// tuning value must fall inside the contract's published range.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as tuning from '../../src/sim/tuning.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');

test('report.json declares a jumpModel consistent with src/sim/tuning.js', () => {
  const report = JSON.parse(readFileSync(path.join(root, 'report.json'), 'utf8'));
  assert.ok(report.jumpModel === 'continuous' || report.jumpModel === 'quantized',
    `report.jumpModel=${report.jumpModel}`);
  assert.equal(report.jumpModel, tuning.JUMP_MODEL);
});

test('tuning values are inside the contract §6.1 published ranges', () => {
  const range = (name, lo, hi) => {
    const v = tuning[name];
    assert.ok(Number.isFinite(v), `${name} missing`);
    assert.ok(v >= lo && v <= hi, `${name}=${v} outside [${lo}, ${hi}]`);
  };
  range('GRAVITY', 20, 40);
  range('MOVE_SPEED', 4, 10);
  range('ACCEL_GROUND', 30, 120);
  range('ACCEL_AIR', 10, 60);
  range('DECEL_GROUND', 40, 160);
  range('JUMP_SPEED', 7, 12);
  range('MIN_JUMP_CUT_SPEED', 0, tuning.JUMP_SPEED);
  range('JUMP_HOLD_FULL_TICKS', 4, 12);
  range('COYOTE_TICKS', 6, 24);
  range('JUMP_BUFFER_TICKS', 6, 24);
  range('STOMP_BOUNCE', 5, 10);
  range('MAX_HEALTH', 1, 9);
  range('INVULN_MS', 500, 3000);

  assert.equal(tuning.FIXED_DT, 1 / 120);
  assert.ok(tuning.ACCEL_GROUND >= tuning.ACCEL_AIR);
  assert.ok(tuning.JUMP_SPEED >= tuning.MIN_JUMP_CUT_SPEED);
  assert.ok(Number.isInteger(tuning.COYOTE_TICKS));
  assert.ok(Number.isInteger(tuning.JUMP_BUFFER_TICKS));
});

test('physics.js re-exports the tuning single source (no duplicate constants)', () => {
  const physicsUrl = path.join(root, 'src/sim/physics.js');
  const src = readFileSync(physicsUrl, 'utf8');
  // The re-export must come from tuning.js and not redefine numeric literals.
  assert.match(src, /from '\.\/tuning\.js'/);
  assert.doesNotMatch(src, /MOVE_SPEED\s*=\s*\d/);
  assert.doesNotMatch(src, /GRAVITY\s*=\s*\d/);
});
