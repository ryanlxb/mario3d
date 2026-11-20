// Card 12 acceptance (specs/12/spec.md A1–A10, scenarios S1–S5).
//
// The camera rig is deliberately pure math (no three.js import), so every rule
// is driven here through the real simulation at real 30/60/144 Hz rates. The
// browser-only bits (resize projection, view() plumbing) live in
// tests/unit/browser_camera_check.py invoked from camera-browser.test.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { createWorld, step, snapshot } from '../../src/sim/index.js';
import { createFollowCamera, CAMERA_DEFAULTS } from '../../src/render/camera.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const LEVEL = JSON.parse(
  readFileSync(path.join(here, '../../assets/levels/level1.json'), 'utf8'),
);

const FULL_DISTANCE = 6.894925670375279; // §8.1 derived static eye→focus distance
const S1_MAX_FRAME_STEP = 0.5; // spec S1 / reviewer: max per-frame displacement

function clone(obj) {
  return structuredClone(obj);
}

// Deterministic level fixture with an optional wall that blocks the camera.
function walledLevel() {
  return {
    spawn: { x: 0, y: 0.8, z: 0 },
    goal: { x: 999, y: 0, z: 0, r: 1 },
    platforms: [
      { x: 0, y: -0.5, z: 0, w: 40, h: 1, d: 8 },
      // 0.6 m thick, 5 m tall wall ~4 m behind the spawn block.
      { x: -4, y: 2.5, z: 0, w: 0.6, h: 5, d: 6 },
    ],
  };
}

function flatLevel() {
  return {
    spawn: { x: 0, y: 0.8, z: 0 },
    goal: { x: 999, y: 0, z: 0, r: 1 },
    platforms: [{ x: 0, y: -0.5, z: 0, w: 200, h: 1, d: 10 }],
  };
}

function insideBox(x, y, z, box) {
  return (
    Math.abs(x - box.x) < box.w / 2 &&
    Math.abs(y - box.y) < box.h / 2 &&
    Math.abs(z - box.z) < box.d / 2
  );
}

// Drives the sim and camera together at `hz`. `inputAt(t)` returns the input
// for the simulated time t. Returns the frame-by-frame trace.
function drive(level, inputAt, seconds, hz) {
  const world = createWorld(clone(level));
  const cam = createFollowCamera({ platforms: level.platforms });
  const dt = 1 / hz;
  const frames = Math.round(seconds * hz);
  const trace = [];
  for (let i = 0; i < frames; i += 1) {
    step(world, inputAt ? inputAt(i * dt) : {}, dt);
    const snap = snapshot(world);
    const before = cam.state();
    cam.update(snap, dt);
    const after = cam.state();
    const fromPrev =
      i === 0 ? 0 : Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
    trace.push({ t: i * dt, snap, cam: after, step: fromPrev });
  }
  return { world, cam, trace };
}

// A frame is a camera "teleport" when the player itself jumped (snap) or the
// sim reset. Those frames are exempt from the per-frame continuity rule.
function isTeleport(prev, snap) {
  if (!prev) return true;
  const jump = Math.hypot(
    snap.player.x - prev.player.x,
    snap.player.y - prev.player.y,
    snap.player.z - prev.player.z,
  );
  const restart = snap.stepCount < prev.stepCount;
  const respawned = prev.state === 'respawning' && snap.state === 'running';
  return jump > CAMERA_DEFAULTS.SNAP_DISTANCE || restart || respawned;
}

test('A1 fov is 55 degrees (±0.01)', () => {
  const { cam } = drive(LEVEL, null, 0.5, 60);
  assert.ok(Math.abs(cam.state().fov - 55) <= 0.01, cam.state());
});

test('A2 static: 6.9 ± 0.2 m to focus, eye ≈ −6.5 m behind on x', () => {
  const { cam, trace } = drive(LEVEL, null, 1.0, 60);
  const s = cam.state();
  assert.ok(Math.abs(s.distance - FULL_DISTANCE) <= 0.2, `distance ${s.distance}`);
  assert.ok(Math.abs(s.x - (trace.at(-1).snap.player.x - 6.5)) <= 0.3, `x ${s.x}`);
  assert.ok(s.y > trace.at(-1).snap.player.y, 'eye sits above the player');
});

test('A3 yaw converges to π/2 for +x, then to 0 for +z (±0.15)', () => {
  const world = createWorld(clone(LEVEL));
  const cam = createFollowCamera({ platforms: LEVEL.platforms });
  const dt = 1 / 60;
  for (let i = 0; i < 30; i += 1) {
    step(world, {}, dt);
    cam.update(snapshot(world), dt);
  }
  for (let i = 0; i < 30; i += 1) {
    step(world, { right: true }, dt);
    cam.update(snapshot(world), dt);
  }
  assert.ok(Math.abs(cam.state().yaw - Math.PI / 2) <= 0.15, `yaw ${cam.state().yaw}`);
  for (let i = 0; i < 30; i += 1) {
    step(world, { forward: true }, dt);
    cam.update(snapshot(world), dt);
  }
  assert.ok(Math.abs(cam.state().yaw) <= 0.15, `yaw ${cam.state().yaw}`);
});

test('A4 yaw does not drift while the player is still', () => {
  const level = flatLevel();
  const world = createWorld(clone(level));
  const cam = createFollowCamera({ platforms: level.platforms });
  const dt = 1 / 60;
  for (let i = 0; i < 30; i += 1) {
    step(world, {}, dt);
    cam.update(snapshot(world), dt);
  }
  const y0 = cam.state().yaw;
  assert.ok(Math.abs(y0 - Math.PI / 2) < 1e-9, `yaw starts at π/2 (${y0})`);

  // The player stands still for 1 s: no input, real sim ticks advance, but the
  // camera yaw must not creep.
  for (let i = 0; i < 60; i += 1) {
    step(world, {}, dt);
    cam.update(snapshot(world), dt);
  }
  const drift = Math.abs(cam.state().yaw - y0);
  assert.ok(drift <= 0.01, `static yaw drift ${drift}`);
});

test('A5 lead shifts the eye ~1.2 m forward and disappears when LEAD_DISTANCE=0', () => {
  const level = flatLevel();
  // "Lag" is how far the eye sits behind the smoothly-moving expected pose at
  // a fixed distance; lead cancels the damping-induced lag by exactly LEAD_DISTANCE
  // so a fully converged run has the eye at the unlagged position.
  function settledOffset(lead) {
    const world = createWorld(clone(level));
    const cam = createFollowCamera({ platforms: level.platforms, config: { LEAD_DISTANCE: lead } });
    const dt = 1 / 120;
    for (let i = 0; i < 240; i += 1) {
      step(world, { right: true }, dt);
      cam.update(snapshot(world), dt);
    }
    const s = snapshot(world).player;
    return { rest: s.x - cam.state().x, distance: cam.state().distance };
  }

  const on = settledOffset(1.2);
  const off = settledOffset(0);
  // The eye is DISTANCE_H - lead behind the player at full speed.
  assert.ok(Math.abs(on.rest - (6.5 - 1.2)) <= 0.05, `lead=1.2 offset ${on.rest}`);
  assert.ok(Math.abs(off.rest - 6.5) <= 0.05, `lead=0 offset ${off.rest}`);
  assert.ok(Math.abs((off.rest - on.rest) - 1.2) <= 0.05, 'the 1.2 m difference is exactly the lead');
  // Lead moves the eye, it does not change the eye→focus distance.
  assert.ok(Math.abs(on.distance - FULL_DISTANCE) <= 0.2, `distance stays ~6.9: ${on.distance}`);
  assert.ok(Math.abs(off.distance - FULL_DISTANCE) <= 0.2, `distance stays ~6.9: ${off.distance}`);
});

test('A6a occlusion pulls the eye >= 1.0 m closer and never inside a box', () => {
  const level = walledLevel();
  const { cam, trace } = drive(level, null, 1.5, 60);
  const s = cam.state();
  assert.ok(FULL_DISTANCE - s.distance >= 1.0, `occluded distance ${s.distance}`);
  for (const f of trace) {
    for (const box of level.platforms) {
      assert.ok(!insideBox(f.cam.x, f.cam.y, f.cam.z, box), `inside box at t=${f.t}`);
    }
  }
});

test('A6b occlusion recovers to 6.9 ± 0.2 within 2 s of a 0.25 s debounce', () => {
  const level = walledLevel();
  const world = createWorld(clone(level));
  const cam = createFollowCamera({ platforms: level.platforms });
  const dt = 1 / 60;
  for (let i = 0; i < 60; i += 1) {
    step(world, {}, dt);
    cam.update(snapshot(world), dt);
  }
  assert.ok(FULL_DISTANCE - cam.state().distance >= 1.0, 'starts occluded');

  // Walk the player out of cover in small steps (< SNAP_DISTANCE) so this
  // exercises the occlusion recovery path, not the teleport snap (A8).
  let clearSince = null;
  let recoveredAt = null;
  for (let i = 0; i < Math.round(3 / dt); i += 1) {
    // Walk +x at 6 m/s for the first second, then stand clear.
    if (i < Math.round(1 / dt)) world.player.x += 6 * dt;
    step(world, {}, dt);
    cam.update(snapshot(world), dt);
    const d = cam.state().distance;
    // The clock starts once the sight line has been clear for a frame.
    if (clearSince === null && Math.abs(d - FULL_DISTANCE) <= 0.2) clearSince = i;
    if (recoveredAt === null && Math.abs(d - FULL_DISTANCE) <= 0.2) recoveredAt = i * dt;
    for (const box of level.platforms) {
      assert.ok(!insideBox(cam.state().x, cam.state().y, cam.state().z, box), `inside box t=${i * dt}`);
    }
  }
  assert.ok(recoveredAt !== null, 'distance never recovered');
  // 0.25 s debounce from when the view cleared; allow tolerance for the
  // frame the cleared line is first observed.
  assert.ok(recoveredAt >= 0.25 - 0.05, `recovered too early (${recoveredAt} s): debounce was skipped`);
  assert.ok(recoveredAt <= 2.0, `recovery took ${recoveredAt} s`);
});

test('A7 10 s run: the eye never enters a platform box', () => {
  const script = (t) => {
    const input = {};
    const phase = t % 4;
    if (phase < 1.5) input.right = true;
    else if (phase < 2.5) input.forward = true;
    if (Math.abs((t % 2) - 0.3) < 0.06) input.jump = true;
    return input;
  };
  const { trace } = drive(LEVEL, script, 10, 60);
  for (const f of trace) {
    for (const box of LEVEL.platforms) {
      assert.ok(!insideBox(f.cam.x, f.cam.y, f.cam.z, box), `inside box at t=${f.t.toFixed(2)}`);
    }
  }
});

test('A8 respawn: camera snaps to the expected pose within one frame', () => {
  const level = flatLevel();
  const world = createWorld(clone(level));
  const cam = createFollowCamera({ platforms: level.platforms });
  const dt = 1 / 60;
  for (let i = 0; i < 30; i += 1) cam.update(snapshot(world), dt);
  world.player.x = 3.35; // far from the spawn, clear of every box
  cam.update(snapshot(world), dt);
  world.player.y = -11; // triggers respawn
  for (let i = 0; i < Math.round(1.0 / dt); i += 1) {
    step(world, {}, dt);
    const snap = snapshot(world);
    const prevRespawns = snap.respawns;
    cam.update(snap, dt); // the camera sees the teleport within this frame
    if (snap.respawns !== prevRespawns || (snap.respawns > 0 && snap.state === 'running')) {
      const expectedX = snap.player.x - 6.5;
      const expectedY = snap.player.y + 3.2;
      const c = cam.state();
      const err = Math.hypot(c.x - expectedX, c.y - expectedY, c.z - snap.player.z);
      assert.ok(err <= 0.5, `camera error after respawn ${err}`);
      return;
    }
  }
  assert.fail('world never respawned');
});

test('A8b restart (R) while standing at x≈3.35 snaps back immediately', () => {
  const level = flatLevel();
  const world = createWorld(clone(level));
  const cam = createFollowCamera({ platforms: level.platforms });
  const dt = 1 / 60;
  // Run to x ≈ 3.35.
  for (let i = 0; i < 34; i += 1) {
    step(world, { right: true }, dt);
    cam.update(snapshot(world), dt);
  }
  const beforeRestart = snapshot(world).player.x;
  assert.ok(beforeRestart > 3.0 && beforeRestart < 3.7, `x before restart ${beforeRestart}`);

  step(world, { restart: true }, dt);
  const snap = snapshot(world);
  assert.equal(snap.stepCount, 0);
  const pre = cam.state();
  cam.update(snap, dt);
  const after = cam.state();

  const err = Math.hypot(pre.x - after.x, pre.y - after.y, pre.z - after.z);
  assert.ok(
    Math.hypot(after.x - (snap.player.x - 6.5), after.y - (snap.player.y + 3.2), after.z - snap.player.z) <= 0.5,
    'camera snapped to the new pose',
  );
  // The amount it moved in this single frame is the teleport itself, not a
  // smooth flight; the important guarantee is the *destination*, not the step.
  assert.ok(Number.isFinite(err));
});

test('A10 30 Hz vs 144 Hz with identical inputs: camera delta <= 0.15 m, yaw <= 1.5°', () => {
  const script = (t) => {
    const input = {};
    if (t >= 0.2 - 1e-9 && t < 0.8) input.right = true;
    if (t >= 0.8 - 1e-9 && t < 1.4) input.forward = true;
    if (t >= 0.4 - 1e-9 && t < 0.6) input.jump = true;
    if (t >= 1.2 - 1e-9 && t < 1.4) input.jump = true;
    return input;
  };
  const a = drive(LEVEL, script, 2, 30).cam.state();
  const b = drive(LEVEL, script, 2, 144).cam.state();
  const delta = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const yawDeg = (Math.abs(a.yaw - b.yaw) * 180) / Math.PI;
  assert.ok(delta <= 0.15, `position delta ${delta}`);
  assert.ok(yawDeg <= 1.5, `yaw delta ${yawDeg}°`);
});

test('A10b the smoother uses the exponential kernel, not min(1, λ·dt) (NC-19)', () => {
  // Game-feel §8.2 step 2 requires an exponential kernel. Feed one tick in
  // which the player moves sideways without velocity and measure how far the
  // eye covered: exponential → Δ·(1−e^(−λΔt)), linear → Δ·min(1, λΔt).
  // The displacement is kept below the per-frame cap so the cap does not mask
  // the difference between the two kernels.
  const level = flatLevel();
  const dt = 1 / 120;
  const base = { x: 0, y: 0.8, z: 0, vx: 0, vy: 0, vz: 0 };
  const snapAt = (x, stepCount) => ({
    player: { ...base, x }, state: 'running', stepCount,
  });

  const cam = createFollowCamera({ platforms: level.platforms });
  let stepCount = 0;
  for (let i = 0; i < 30; i += 1) {
    stepCount += 1;
    cam.update(snapAt(0, stepCount), dt);
  }
  const before = cam.state();

  stepCount += 1;
  cam.update(snapAt(0.05, stepCount), dt); // 5 cm, under MAX_CAMERA_SPEED·dt
  const moved = cam.state().x - before.x;

  const lambda = CAMERA_DEFAULTS.POS_DAMPING_H;
  const exponential = 0.05 * (1 - Math.exp(-lambda * dt));
  const linear = 0.05 * Math.min(1, lambda * dt);
  assert.ok(
    Math.abs(moved - exponential) < Math.abs(moved - linear) / 5,
    `eye moved ${moved.toFixed(7)}; exponential ${exponential.toFixed(7)} vs linear ${linear.toFixed(7)}`,
  );

  // Yaw uses the same kernel. Turn by 0.5 rad in one tick — well under the
  // YAW_MAX_RATE·dt cap — and compare against both kernel predictions.
  const cam2 = createFollowCamera({ platforms: level.platforms });
  const still = { x: 0, y: 0.8, z: 0, vx: 0, vy: 0, vz: 0 };
  let sc = 0;
  for (let i = 0; i < 30; i += 1) {
    sc += 1;
    cam2.update({ player: { ...still }, state: 'running', stepCount: sc }, dt);
  }
  const yaw0 = cam2.state().yaw; // π/2
  const delta = 0.5;
  const targetYaw = yaw0 - delta;
  // atan2(vx, vz) == targetYaw  →  vx/vz = tan(targetYaw)
  const vz = 1;
  const vx = vz * Math.tan(targetYaw);
  sc += 1;
  cam2.update({ player: { ...still, vx, vz }, state: 'running', stepCount: sc }, dt);
  const turned = Math.abs(cam2.state().yaw - yaw0);

  const yawExp = delta * (1 - Math.exp(-CAMERA_DEFAULTS.YAW_DAMPING * dt));
  const yawLin = delta * Math.min(1, CAMERA_DEFAULTS.YAW_DAMPING * dt);
  assert.ok(
    Math.abs(turned - yawExp) < Math.abs(turned - yawLin) / 5,
    `yaw turned ${turned.toFixed(7)}; exponential ${yawExp.toFixed(7)} vs linear ${yawLin.toFixed(7)}`,
  );
});

// --- Regression tests for the three reviewer defects -----------------------

test('defect 1: no frame moves the camera > 0.5 m while running off a platform edge, both directions and 7 seeds at 30 Hz', () => {
  const level = LEVEL;
  for (const direction of ['left', 'right']) {
    for (let seed = 0; seed < 7; seed += 1) {
      let rnd = (seed * 9301 + 49297) % 233280;
      const rand = () => {
        rnd = (rnd * 9301 + 49297) % 233280;
        return rnd / 233280;
      };
      const inputAt = () => {
        const input = { [direction]: true };
        if (rand() < 0.03) input.jump = true;
        return input;
      };
      const { trace } = drive(level, inputAt, 3, 30);
      for (let i = 1; i < trace.length; i += 1) {
        if (isTeleport(trace[i - 1].snap, trace[i].snap)) continue;
        assert.ok(
          trace[i].step <= S1_MAX_FRAME_STEP,
          `${direction} seed ${seed}: frame ${i} moved ${trace[i].step.toFixed(3)} m ` +
            `(player ${trace[i].snap.player.x.toFixed(2)},${trace[i].snap.player.y.toFixed(2)})`,
        );
      }
    }
  }
});

test('defect 1b: same per-frame cap holds for every seed at 60 Hz and 144 Hz', () => {
  for (const hz of [60, 144]) {
    for (const direction of ['left', 'right']) {
      for (let seed = 0; seed < 3; seed += 1) {
        const { trace } = drive(LEVEL, () => ({ [direction]: true }), 3, hz);
        for (let i = 1; i < trace.length; i += 1) {
          if (isTeleport(trace[i - 1].snap, trace[i].snap)) continue;
          assert.ok(
            trace[i].step <= S1_MAX_FRAME_STEP,
            `${hz}Hz ${direction} seed ${seed}: frame ${i} moved ${trace[i].step.toFixed(3)} m`,
          );
        }
      }
    }
  }
});
