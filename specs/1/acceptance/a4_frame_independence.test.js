import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { FLAT, clone } from './helpers.mjs';

function drive(w, dt) {
  for (let t = 0; t < 2; t += dt) {
    const jump = (t >= 0.5 && t < 0.55) || (t >= 1.2 && t < 1.25);
    step(w, { right: true, jump }, dt);
  }
}

test('A4 30Hz 与 144Hz 驱动 2s 后位置差 <= 0.05m', () => {
  const a = createWorld(clone(FLAT));
  const b = createWorld(clone(FLAT));
  drive(a, 1 / 30);
  drive(b, 1 / 144);
  const sa = snapshot(a), sb = snapshot(b);
  const d = Math.hypot(sa.player.x - sb.player.x, sa.player.y - sb.player.y);
  assert.ok(d <= 0.05, `distance=${d}`);
  assert.equal(sa.state, sb.state);
});
