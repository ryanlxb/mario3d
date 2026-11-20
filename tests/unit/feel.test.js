// R1-A1..R1-A6: feel controller acceptance (card 10 / story 8).
// All Node criteria drive the sim with `step(world, input, 1/120)` unless a
// scenario is explicitly about frame-rate independence, which uses the
// timestamped input timeline (`stepTimeline`) so input is consumed at fixed
// tick boundaries rather than as a per-render-frame boolean.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
  step,
  stepTimeline,
  snapshot,
  press,
  release,
  sortTimeline,
  JUMP_MODEL,
} from '../../src/sim/index.js';
import { FIXED_DT, MOVE_SPEED, COYOTE_TICKS } from '../../src/sim/tuning.js';

const T = FIXED_DT;

// Flat platform, top surface at y=0, spawn (0, 0.8, 0).
const FLAT = {
  spawn: { x: 0, y: 0.8, z: 0 },
  goal: { x: 1000, y: 0, z: 0, r: 1 },
  platforms: [{ x: 500, y: -0.5, z: 0, w: 2000, h: 1, d: 10 }],
};

// Ledge: 4 m wide platform, void beyond |x| > 2.
const LEDGE = {
  spawn: { x: 0, y: 0.8, z: 0 },
  goal: { x: 99, y: 0, z: 0, r: 1 },
  platforms: [{ x: 0, y: -0.5, z: 0, w: 4, h: 1, d: 6 }],
};

// Drop from 5 m onto a platform whose top is y=0.
const HIGH = {
  spawn: { x: 0, y: 5, z: 0 },
  goal: { x: 99, y: 0, z: 0, r: 1 },
  platforms: [{ x: 0, y: -0.5, z: 0, w: 20, h: 1, d: 10 }],
};

const clone = (o) => structuredClone(o);

// --- S1 / R1-A1: acceleration, full speed, coasting stop -------------------

test('R1-A1 S1: progressive acceleration, full speed, and a measurable coast', () => {
  const w = createWorld(clone(FLAT));
  const vx = {};
  for (let i = 1; i <= 120; i++) {
    step(w, { right: true }, T);
    if ([3, 6, 12, 13, 120].includes(i)) vx[i] = w.player.vx;
  }
  // ① tick 3 is already moving but not at full speed (negative control: the
  //    v1 "assign speed directly" model would give 6.0 here).
  assert.ok(vx[3] > 0 && vx[3] < 3.0, `tick3 vx=${vx[3]}`);
  // ② full speed by tick 12 and stable.
  assert.ok(Math.abs(vx[12] - MOVE_SPEED) <= 0.01, `tick12 vx=${vx[12]}`);
  assert.ok(Math.abs(vx[120] - MOVE_SPEED) <= 0.01, `tick120 vx=${vx[120]}`);
  const displacement = w.player.x - FLAT.spawn.x;
  assert.ok(displacement >= 5.65 && displacement <= 5.8, `x120=${displacement}`);

  // ③ release at full speed: vx reaches 0 within 10 ticks, ~0.23 m glide, and
  //    is still moving at tick 5 (not an instant stop).
  const x0 = w.player.x;
  let vx5 = null;
  for (let i = 1; i <= 10; i++) {
    step(w, {}, T);
    if (i === 5) vx5 = w.player.vx;
  }
  const glide = w.player.x - x0;
  assert.ok(Math.abs(w.player.vx) <= 1e-9, `vx after stop=${w.player.vx}`);
  assert.ok(glide >= 0.18 && glide <= 0.26, `glide=${glide}`);
  assert.ok(vx5 > 0, `tick5 vx=${vx5}`);
});

// --- S2 / R1-A2: full jump arc, landing, air control -----------------------

test('R1-A2 S2: full jump apex, airtime and landing are predictable', () => {
  const w = createWorld(clone(FLAT));
  let peak = -Infinity;
  let takeoff = null;
  let landTick = null;
  let takeoffY = null;
  let prevY = w.player.y;
  for (let i = 1; i <= 400; i++) {
    step(w, { jump: true }, T);
    const s = snapshot(w);
    if (takeoff === null && s.player.vy > 0) {
      takeoff = i;
      // Height gained is measured from the ground the player launched from,
      // i.e. the y at the start of the takeoff tick (R1-A2 ①).
      takeoffY = prevY;
    }
    peak = Math.max(peak, w.player.y);
    prevY = w.player.y;
    if (takeoff !== null && s.grounded) {
      landTick = i;
      break;
    }
  }
  const apex = peak - takeoffY;
  assert.ok(apex >= 1.55 && apex <= 1.61, `apex above takeoff=${apex}`);
  const airTicks = landTick - takeoff;
  assert.ok(airTicks >= 84 && airTicks <= 88, `airticks=${airTicks}`);
  const end = snapshot(w);
  assert.equal(end.grounded, true);
  assert.equal(end.player.vy, 0);
});

test('R1-A2 S2: air control reverses a full-speed jump', () => {
  const w = createWorld(clone(FLAT));
  for (let i = 0; i < 120; i++) step(w, { right: true }, T);
  step(w, { right: true, jump: true }, T);
  for (let i = 0; i < 20; i++) step(w, { left: true, jump: true }, T);
  assert.ok(Math.abs(w.player.vx) <= 0.15, `vx=${w.player.vx}`);
});

// --- S3 / R1-A3: variable jump height --------------------------------------

function apexForHold(holdTicks) {
  const w = createWorld(clone(FLAT));
  const startY = w.player.y;
  let peak = startY;
  for (let i = 0; i < 300; i++) {
    step(w, { jump: i < holdTicks }, T);
    peak = Math.max(peak, w.player.y);
  }
  return peak - startY;
}

test('R1-A3 S3: light tap vs long hold are distinguishable and repeatable', () => {
  const tap = apexForHold(1);
  const full = apexForHold(29);
  assert.ok(tap >= 0.2 && tap <= 0.4, `tap apex=${tap}`);
  assert.ok(full >= 1.55 && full <= 1.61, `full apex=${full}`);
  assert.ok(full - tap >= 1.0, `difference=${full - tap}`);

  // Repeatability: identical input twice -> apex within 0.01 m.
  const a = apexForHold(1);
  const b = apexForHold(1);
  assert.ok(Math.abs(a - b) <= 0.01, `repeat delta=${Math.abs(a - b)}`);

  // Declared model must match observed behaviour.
  assert.ok(JUMP_MODEL === 'continuous' || JUMP_MODEL === 'quantized', `model=${JUMP_MODEL}`);
  if (JUMP_MODEL === 'quantized') {
    // Quantized: holding >= JUMP_HOLD_FULL_TICKS gives the same apex as holding
    // for the whole jump. Spec R1-A3 ⑤ compares >= 6 vs >= 29 ticks.
    const six = apexForHold(6);
    assert.ok(Math.abs(six - full) <= 0.01, `6 vs 29 apex ${six} vs ${full}`);
  }
});

test('R1-A3 negative control: ignoring the release removes the tap/short hop', () => {
  // A model with no variable jump height would make a 1-tick tap reach the full
  // apex; asserting the tap is much lower proves the cut is implemented.
  const tap = apexForHold(1);
  const full = apexForHold(29);
  assert.ok(tap < full - 1.0, `tap=${tap} full=${full}`);
});

// --- S4 / R1-A4: coyote time ----------------------------------------------

function ledgeLeaveTick() {
  const w = createWorld(clone(LEDGE));
  for (let i = 1; i <= 200; i++) {
    step(w, { right: true }, T);
    if (!w.grounded) return i;
  }
  return null;
}

test('R1-A4 S4: coyote window lets an early jump through and rejects a late one', () => {
  const L = ledgeLeaveTick();
  assert.ok(L !== null, 'player must leave the ledge');

  // ① press at L+10: upward velocity within 2 ticks.
  {
    const w = createWorld(clone(LEDGE));
    let firstAir = null;
    for (let i = 1; i <= L + 12; i++) {
      const jump = firstAir !== null && i === firstAir + 10;
      step(w, { right: !jump, jump }, T);
      if (firstAir === null && !w.grounded) firstAir = i;
    }
    assert.ok(w.player.vy > 0, `vy after L+10 jump=${w.player.vy}`);
  }

  // ② press at L+20: no upward velocity in the following 2 ticks.
  {
    const w = createWorld(clone(LEDGE));
    let firstAir = null;
    let vyBefore = null;
    for (let i = 1; i <= L + 22; i++) {
      const jump = firstAir !== null && i === firstAir + 20;
      if (jump) vyBefore = w.player.vy;
      step(w, { right: !jump, jump }, T);
      if (firstAir === null && !w.grounded) firstAir = i;
      if (jump) break;
    }
    step(w, { right: true }, T);
    step(w, { right: true }, T);
    assert.ok(w.player.vy <= vyBefore + 1e-6, `vy=${w.player.vy} before=${vyBefore}`);
  }
});

test('R1-A4 S4: hangTimeMs counts down ~8.3 ms/tick and is 0 after landing or jump', () => {
  const L = ledgeLeaveTick();
  const w = createWorld(clone(LEDGE));
  const rows = [];
  for (let i = 1; i <= L + 12; i++) {
    step(w, { right: true }, T);
    if (i >= L) rows.push(snapshot(w).hangTimeMs);
  }
  // At L the window is full (~100 ms) and decreases by ~1000/120 ms per tick.
  assert.ok(rows[0] >= 84 && rows[0] <= 100, `hang at L=${rows[0]}`);
  for (let i = 1; i < 6; i++) {
    const delta = rows[i - 1] - rows[i];
    assert.ok(Math.abs(delta - (1000 * T)) <= 2, `tick ${i} delta=${delta}`);
  }

  // ④ landing tick explicitly zeroes hangTimeMs.
  {
    const drop = createWorld(clone(HIGH));
    let prev = drop.grounded;
    let landedSnapshot = null;
    for (let i = 1; i <= 400; i++) {
      step(drop, {}, T);
      const s = snapshot(drop);
      if (s.grounded && !prev) landedSnapshot = s;
      prev = s.grounded;
      if (landedSnapshot) break;
    }
    assert.ok(landedSnapshot, 'player must land');
    assert.equal(landedSnapshot.hangTimeMs, 0);
  }

  // ④ after a jump hangTimeMs is also 0.
  {
    const j = createWorld(clone(FLAT));
    step(j, { jump: true }, T);
    assert.equal(snapshot(j).hangTimeMs, 0);
  }
});

test('R1-A4 control: with the window disabled the L+10 jump would be rejected', () => {
  // Negative control: a jump pressed after the coyote window must not produce
  // upward velocity. If coyote were infinite (timer never counts down) this
  // would fail, so this guards the timer implementation.
  const L = ledgeLeaveTick();
  const w = createWorld(clone(LEDGE));
  let firstAir = null;
  for (let i = 1; i <= L + 40; i++) {
    const jump = firstAir !== null && i === firstAir + COYOTE_TICKS + 5;
    step(w, { right: !jump, jump }, T);
    if (firstAir === null && !w.grounded) firstAir = i;
  }
  assert.ok(w.player.vy <= 0, `vy=${w.player.vy}`);
});

// --- S5 / R1-A5: jump buffer ----------------------------------------------

function landingTick() {
  const w = createWorld(clone(HIGH));
  for (let i = 1; i <= 600; i++) {
    step(w, {}, T);
    if (w.grounded) return i;
  }
  return null;
}

test('R1-A5 S5: a jump pressed just before landing fires on the landing tick', () => {
  const L = landingTick();
  assert.ok(L !== null);

  // ① press at L-10 and release immediately -> vy ~9 on the landing tick.
  //    (The landing tick auto-jumps, so `grounded` goes false again; read vy
  //    directly at tick L.)
  {
    const w = createWorld(clone(HIGH));
    let landingVy = null;
    for (let i = 1; i <= L; i++) {
      step(w, { jump: i === L - 10 }, T);
      if (i === L) landingVy = w.player.vy;
    }
    assert.ok(landingVy !== null);
    assert.ok(landingVy >= 8.7 && landingVy <= 9.3, `landing vy=${landingVy}`);
  }

  // ② press at L-20 -> no jump on landing tick or the next 2 ticks.
  {
    const w = createWorld(clone(HIGH));
    const vys = [];
    for (let i = 1; i <= L + 3; i++) {
      const jump = i === L - 20;
      step(w, { jump }, T);
      if (i >= L) vys.push(w.player.vy);
    }
    for (const v of vys) assert.ok(Math.abs(v) <= 1e-9, `vy=${v}`);
  }

  // ③ jumpBufferMs peaks in [84, 100].
  {
    const w = createWorld(clone(HIGH));
    let peak = 0;
    for (let i = 1; i <= L; i++) {
      step(w, { jump: i === L - 10 }, T);
      peak = Math.max(peak, snapshot(w).jumpBufferMs);
    }
    assert.ok(peak >= 84 && peak <= 100, `buffer peak=${peak}`);
  }

  // ④ repeated jump presses in the air never produce a second jump.
  {
    const w = createWorld(clone(HIGH));
    let maxUp = -Infinity;
    for (let i = 1; i <= 80; i++) {
      step(w, { jump: i % 3 === 0 }, T);
      maxUp = Math.max(maxUp, w.player.vy);
    }
    // Never exceeds the natural takeoff speed measured with a single jump.
    assert.ok(maxUp <= 9 + 1e-6, `max vy=${maxUp}`);
  }
});

// --- S6 / R1-A6: frame-rate independence via timestamped timeline ----------

// forward + reverse + two 50 ms jump windows, expressed as a timeline.
const TIMELINE = sortTimeline([
  press('d', 0.1),
  release('d', 0.5),
  press('a', 0.6),
  release('a', 0.9),
  press(' ', 1.0),
  release(' ', 1.05),
  press(' ', 1.5),
  release(' ', 1.55),
]);

function driveTimeline(frameDt, phase) {
  const w = createWorld(clone(FLAT));
  for (let t = 0; t < 2; t += frameDt) {
    stepTimeline(w, TIMELINE, frameDt, phase);
  }
  return snapshot(w);
}

test('R1-A6 S6 ①: 30 Hz and 144 Hz agree within 0.05 m', () => {
  const a = driveTimeline(1 / 30, 0);
  const b = driveTimeline(1 / 144, 0);
  const d = Math.hypot(a.player.x - b.player.x, a.player.y - b.player.y);
  assert.ok(d <= 0.05, `distance=${d}`);
  assert.equal(a.state, b.state);
});

test('R1-A6 S6 ②: all 40 phase shifts (0-33 ms) stay within 0.05 m', () => {
  const phaseStep = T / 10; // 40 phases resolve the 33.3 ms window at 0.833 ms
  let worst = 0;
  let worstPhase = 0;
  for (let p = 0; p < 40; p++) {
    const phase = p * phaseStep;
    const a = driveTimeline(1 / 30, phase);
    const b = driveTimeline(1 / 144, phase);
    const d = Math.hypot(a.player.x - b.player.x, a.player.y - b.player.y);
    if (d > worst) {
      worst = d;
      worstPhase = phase;
    }
    assert.ok(d <= 0.05, `phase ${(phase * 1000).toFixed(2)} ms -> ${d}`);
  }
  assert.ok(worst <= 0.05, `worst=${worst} @ ${(worstPhase * 1000).toFixed(2)} ms`);
});

test('R1-A6 S6 ④: identical input and frame rate are deterministic', () => {
  const run = () => {
    const w = createWorld(clone(FLAT));
    const snaps = [];
    for (let t = 0; t < 2; t += 1 / 144) {
      stepTimeline(w, TIMELINE, 1 / 144, 0.007);
      if (w.stepCount % 120 === 0) snaps.push(snapshot(w));
    }
    return snaps;
  };
  assert.deepEqual(run(), run());
});

test('R1-A6 S6 ⑤: sub-step frames are not promoted to whole ticks', () => {
  const w = createWorld(clone(FLAT));
  step(w, {}, 1 / 144);
  const c0 = snapshot(w).stepCount;
  step(w, {}, 1 / 144);
  const c1 = snapshot(w).stepCount;
  step(w, {}, 1 / 144);
  const c2 = snapshot(w).stepCount;
  assert.equal(c0, 0, 'first sub-step frame runs 0 ticks');
  assert.equal(c1 - c0, 1, 'two sub-step frames total exactly 1 tick');
  assert.equal(c2 - c1, 1, 'third frame runs the next tick');
});

test('R1-A6: step() also accepts a timeline so callers need no special API', () => {
  // The frozen a4 test uses boolean input; the revised S6 uses a timeline.
  // `step(world, { timeline, phase }, dt)` must behave like `stepTimeline`.
  const run = (phase) => {
    const w = createWorld(clone(FLAT));
    for (let t = 0; t < 2; t += 1 / 30) {
      step(w, { timeline: TIMELINE, phase }, 1 / 30);
    }
    return snapshot(w);
  };
  const a = run(0);
  const b = driveTimeline(1 / 30, 0);
  assert.deepEqual(a, b);
});
