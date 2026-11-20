// Third-person follow camera rig (specs/12, design docs/design/game-feel.md §8).
//
// Pure math: no three.js / DOM imports, so every acceptance rule can be driven
// deterministically from Node. `main.js` copies the rig state onto a real
// THREE.PerspectiveCamera each frame.
//
// Rules implemented here (game-feel §8.2):
//   1. yaw follows atan2(vx, vz) above the dead-zone speed, with a dead zone;
//   2. exponential yaw smoothing (never min(1, λ·dt)) capped at YAW_MAX_RATE;
//   3. lead: look point and eye both shift forward with speed;
//   4. position damping split into horizontal/vertical rates;
//   5. occlusion pull-in against platform AABBs, with debounced recovery;
//   6. teleport snapping on respawn / restart (S4);
//   7. a hard per-frame displacement cap so normal following never jumps (S1).

import { FIXED_DT, MOVE_SPEED } from '../sim/physics.js';

export const CAMERA_DEFAULTS = Object.freeze({
  FOV_VERTICAL: 55, // deg
  DISTANCE_H: 6.5, // m behind the player along facing
  HEIGHT_OFFSET: 3.2, // m above the player centre
  LOOK_HEIGHT: 0.9, // m above the player centre
  LEAD_DISTANCE: 1.2, // m at full speed
  YAW_DAMPING: 6.0, // 1/s
  YAW_MAX_RATE: 5.24, // rad/s (300°/s)
  YAW_DEAD_ZONE: 0.05, // rad
  POS_DAMPING_H: 18, // 1/s
  POS_DAMPING_V: 10, // 1/s
  OCCLUDE_MARGIN: 0.25, // m kept free between the eye and the blocking box
  OCCLUDE_MIN_DIST: 1.2, // m
  OCCLUDE_PULL_SPEED: 60, // m/s; pull-in rate (fast, but never a teleport)
  OCCLUDE_RECOVER: 3.0, // m/s
  OCCLUDE_DEBOUNCE: 0.25, // s of clear line of sight before recovering
  SNAP_DISTANCE: 4.0, // m; player jumps beyond this snap the camera
  // Hard cap on normal follow expressed as a speed so the cap is frame-rate
  // independent: at the coarsest supported rate (30 Hz) a frame moves at most
  // MAX_CAMERA_SPEED/30 m. 14 m/s gives 0.467 m < the 0.5 m S1 ceiling at the
  // coarsest supported rate, while staying above the ~7 m/s the damping wants
  // during a full-speed run-off so the cap does not distort normal following.
  MAX_CAMERA_SPEED: 14.0, // m/s
  AIM_SPEED_DEADZONE: 0.5, // m/s; below this the current yaw is kept
});

// Expanded-box padding used for the occlusion ray. It must be strictly larger
// than OCCLUDE_MARGIN so that pulling back by the margin still leaves the eye
// outside the *real* box.
const RAY_PADDING = 0.05;

function shortestAngle(from, to) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function normalizeAngle(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

// Clamp a point's displacement from `before` to `limit` metres. Used by the
// normal follow path so no rendered frame can jump (S1). Teleports snap
// deliberately and bypass this.
function capFrameStep(point, before, limit) {
  const dx = point.x - before.x;
  const dy = point.y - before.y;
  const dz = point.z - before.z;
  const length = Math.hypot(dx, dy, dz);
  if (length <= limit || length < 1e-12) return false;
  const scale = limit / length;
  point.x = before.x + dx * scale;
  point.y = before.y + dy * scale;
  point.z = before.z + dz * scale;
  return true;
}

function insideBox(x, y, z, box, pad = 0) {
  return (
    Math.abs(x - box.x) < box.w / 2 + pad &&
    Math.abs(y - box.y) < box.h / 2 + pad &&
    Math.abs(z - box.z) < box.d / 2 + pad
  );
}

// Slab test: distance along the segment (origin + dir·t, t ∈ [0, length])
// at which it first enters the axis-aligned box expanded by `pad`.
// Returns Infinity when there is no entry inside the segment.
function segmentBoxEntry(ox, oy, oz, dx, dy, dz, length, box, pad) {
  const bounds = [
    [ox, dx, box.x, box.w],
    [oy, dy, box.y, box.h],
    [oz, dz, box.z, box.d],
  ];
  let tmin = 0;
  let tmax = length;
  for (const [origin, dir, center, size] of bounds) {
    const half = size / 2 + pad;
    const lo = center - half;
    const hi = center + half;
    if (Math.abs(dir) < 1e-9) {
      if (origin < lo || origin > hi) return Infinity;
      continue;
    }
    let t1 = (lo - origin) / dir;
    let t2 = (hi - origin) / dir;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

function firstHit(focus, dir, length, platforms, pad) {
  let hit = Infinity;
  for (const box of platforms) {
    const entry = segmentBoxEntry(
      focus.x, focus.y, focus.z,
      dir.x, dir.y, dir.z,
      length, box, pad,
    );
    if (entry < hit) hit = entry;
  }
  return hit;
}

// Moves `point` back along the segment from `before` until the segment no
// longer enters any platform box. `before` is assumed to be outside every box
// (it was a resolved camera position), so stopping just short of the first
// entry point keeps both the endpoint and the swept path outside geometry.
function clampSegmentOutsideBoxes(before, point, platforms) {
  const dx = point.x - before.x;
  const dy = point.y - before.y;
  const dz = point.z - before.z;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-9) return point;
  const dir = { x: dx / length, y: dy / length, z: dz / length };

  let entry = Infinity;
  for (const box of platforms) {
    if (insideBox(before.x, before.y, before.z, box, 0)) continue;
    const t = segmentBoxEntry(
      before.x, before.y, before.z,
      dir.x, dir.y, dir.z,
      length, box, 0,
    );
    if (t > 0 && t < entry) entry = t;
  }
  if (!Number.isFinite(entry)) return point;

  const stop = Math.max(0, entry - 0.02) / length;
  point.x = before.x + dx * stop;
  point.y = before.y + dy * stop;
  point.z = before.z + dz * stop;
  return point;
}

// Last-resort safety: never leave a point inside a platform AABB. Pushes it
// out through its nearest face each pass (minimal translation) instead of
// yanking it back along the sight line — a large yank would itself violate the
// S1 per-frame continuity rule. `focus` was the old sight-line anchor and is
// no longer needed; the signature keeps two points for call-site clarity.
function resolveInsideBoxes(point, _other, platforms) {
  for (let pass = 0; pass < 8; pass += 1) {
    let best = null;
    for (const box of platforms) {
      if (!insideBox(point.x, point.y, point.z, box, 0)) continue;
      const faces = [
        { axis: 'x', target: box.x + box.w / 2, pen: box.x + box.w / 2 - point.x },
        { axis: 'x', target: box.x - box.w / 2, pen: point.x - (box.x - box.w / 2) },
        { axis: 'y', target: box.y + box.h / 2, pen: box.y + box.h / 2 - point.y },
        { axis: 'y', target: box.y - box.h / 2, pen: point.y - (box.y - box.h / 2) },
        { axis: 'z', target: box.z + box.d / 2, pen: box.z + box.d / 2 - point.z },
        { axis: 'z', target: box.z - box.d / 2, pen: point.z - (box.z - box.d / 2) },
      ];
      for (const face of faces) {
        if (face.pen < 0) continue; // point is already past this face
        if (!best || face.pen < best.pen) best = face;
      }
    }
    if (!best) return point;
    // Nudge just past the nearest face so the point is strictly outside.
    const epsilon = 0.02;
    const side = best.pen === 0 ? 1 : Math.sign(best.target - point[best.axis]) || 1;
    point[best.axis] = best.target + epsilon * side;
  }
  return point;
}

export function createFollowCamera(options = {}) {
  const cfg = { ...CAMERA_DEFAULTS, ...(options.config || {}) };
  const platforms = options.platforms || [];

  // Initial heading faces +x, the level's travel direction.
  let yaw = Math.PI / 2;
  const cam = { x: 0, y: 0, z: 0 };
  const focus = { x: 0, y: 0, z: 0 };
  let initialized = false;
  let prev = null;
  let clearTimer = 0;
  let recovering = false;

  function desiredFromPlayer(p) {
    const speed = Math.hypot(p.vx, p.vz);
    const lead = cfg.LEAD_DISTANCE * Math.min(1, speed / MOVE_SPEED);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // Velocity feed-forward: an exponential smoother always trails a target
    // moving at constant speed by v/λ. Adding that trailing offset to the
    // target makes the steady-state follow lag-free, so the measured lead is
    // exactly LEAD_DISTANCE (A5) instead of being reduced by the damping lag.
    const ffx = p.vx / cfg.POS_DAMPING_H;
    const ffz = p.vz / cfg.POS_DAMPING_H;
    const ffy = p.vy / cfg.POS_DAMPING_V;
    return {
      focus: {
        x: p.x + fx * lead + ffx,
        y: p.y + cfg.LOOK_HEIGHT + ffy,
        z: p.z + fz * lead + ffz,
      },
      eye: {
        x: p.x + fx * (lead - cfg.DISTANCE_H) + ffx,
        y: p.y + cfg.HEIGHT_OFFSET + ffy,
        z: p.z + fz * (lead - cfg.DISTANCE_H) + ffz,
      },
    };
  }

  function snapTo(desired) {
    cam.x = desired.eye.x;
    cam.y = desired.eye.y;
    cam.z = desired.eye.z;
    focus.x = desired.focus.x;
    focus.y = desired.focus.y;
    focus.z = desired.focus.z;
    clearTimer = 0;
    recovering = false;
  }

  // `before` is the eye position from the previous frame (pre-smoothing).
  function applyOcclusion(before, desired, dt) {
    const dx = cam.x - focus.x;
    const dy = cam.y - focus.y;
    const dz = cam.z - focus.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-9) return;

    const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
    const hit = firstHit(focus, dir, dist, platforms, cfg.OCCLUDE_MARGIN + RAY_PADDING);

    if (Number.isFinite(hit)) {
      // Pull in but never push the eye outward. The response is rate-limited
      // (OCCLUDE_PULL_SPEED) rather than an instant jump: a pull-in moves the
      // eye along the focus→eye ray, so stopping short of the hit is still
      // outside the box, and resolveInsideBoxes() is the hard guarantee that
      // the eye never ends a frame inside geometry (S1 + A7).
      const allowed = Math.max(cfg.OCCLUDE_MIN_DIST, hit - cfg.OCCLUDE_MARGIN);
      const next = Math.min(dist, allowed);
      const targetX = focus.x + dir.x * next;
      const targetY = focus.y + dir.y * next;
      const targetZ = focus.z + dir.z * next;
      const gap = Math.hypot(targetX - cam.x, targetY - cam.y, targetZ - cam.z);
      const allowedStep = Math.max(
        cfg.OCCLUDE_PULL_SPEED * dt,
        cfg.MAX_CAMERA_SPEED * dt,
      );
      const move = Math.min(1, allowedStep / Math.max(1e-9, gap));
      cam.x += (targetX - cam.x) * move;
      cam.y += (targetY - cam.y) * move;
      cam.z += (targetZ - cam.z) * move;
      clearTimer = 0;
      recovering = true;
      return;
    }

    if (!recovering) return;

    clearTimer += dt;
    if (clearTimer < cfg.OCCLUDE_DEBOUNCE) {
      // Hold the pulled-in eye for the debounce window (spec S3: 0.25 s).
      cam.x = before.x;
      cam.y = before.y;
      cam.z = before.z;
      return;
    }

    // Recovery runs along the current sight line at OCCLUDE_RECOVER m/s and
    // keeps checking for occlusion, so the eye never enters a wall on the way
    // back out.
    const wanted = Math.hypot(
      desired.eye.x - focus.x,
      desired.eye.y - focus.y,
      desired.eye.z - focus.z,
    );
    let next = Math.min(wanted, dist + cfg.OCCLUDE_RECOVER * dt);
    const rayHit = firstHit(focus, dir, next, platforms, RAY_PADDING);
    if (Number.isFinite(rayHit)) {
      next = Math.min(next, Math.max(cfg.OCCLUDE_MIN_DIST, rayHit - cfg.OCCLUDE_MARGIN));
      clearTimer = 0;
    }
    cam.x = focus.x + dir.x * next;
    cam.y = focus.y + dir.y * next;
    cam.z = focus.z + dir.z * next;
    if (next >= wanted - 1e-6) {
      recovering = false;
      clearTimer = 0;
    }
  }

  // Camera state advances on the same fixed tick as the simulation so the
  // response is frame-rate independent (S5/A10). Each rendered frame replays
  // the ticks the sim advanced since the previous frame.
  function substep(snap, dt) {
    const p = snap.player;
    const speed = Math.hypot(p.vx, p.vz);

    // 1–2. yaw follow with dead zone, exponential kernel and rate cap.
    if (speed >= cfg.AIM_SPEED_DEADZONE) {
      const desiredYaw = Math.atan2(p.vx, p.vz);
      const delta = shortestAngle(yaw, desiredYaw);
      if (Math.abs(delta) > cfg.YAW_DEAD_ZONE) {
        const step = delta * (1 - Math.exp(-cfg.YAW_DAMPING * dt));
        const cap = cfg.YAW_MAX_RATE * dt;
        yaw = normalizeAngle(yaw + Math.max(-cap, Math.min(cap, step)));
      }
    }

    const desired = desiredFromPlayer(p);
    const before = { x: cam.x, y: cam.y, z: cam.z };

    // 3–4. lead + split-axis exponential damping.
    const kH = 1 - Math.exp(-cfg.POS_DAMPING_H * dt);
    const kV = 1 - Math.exp(-cfg.POS_DAMPING_V * dt);

    cam.x += (desired.eye.x - cam.x) * kH;
    cam.z += (desired.eye.z - cam.z) * kH;
    cam.y += (desired.eye.y - cam.y) * kV;

    // Local cap keeps a single substep small; the *total* per-frame cap is
    // applied in update() so a 30 Hz frame (4 ticks) still cannot exceed the
    // S1 ceiling.
    capFrameStep(cam, before, cfg.MAX_CAMERA_SPEED * dt);

    focus.x += (desired.focus.x - focus.x) * kH;
    focus.z += (desired.focus.z - focus.z) * kH;
    focus.y += (desired.focus.y - focus.y) * kV;

    // 5. Occlusion pull-in (also runs right after a snap so a respawn behind a
    // wall cannot place the eye inside geometry).
    applyOcclusion(before, desired, dt);

    // Safety net: neither the eye nor the look point may sit inside a box.
    resolveInsideBoxes(cam, focus, platforms);
    resolveInsideBoxes(focus, cam, platforms);
  }

  function update(snap, rawDt) {
    const dt = Number.isFinite(rawDt) && rawDt > 0 ? rawDt : 0;
    const p = snap.player;
    const jump = initialized
      ? Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z)
      : Infinity;
    const restart = initialized && snap.stepCount < prev.stepCount;
    const respawned = initialized && prev.state === 'respawning' && snap.state === 'running';
    const teleport = !initialized || jump > cfg.SNAP_DISTANCE || restart || respawned;

    if (teleport) {
      snapTo(desiredFromPlayer(p));
    } else {
      const before = { x: cam.x, y: cam.y, z: cam.z };
      // The sim advances on fixed ticks but is only sampled once per rendered
      // frame. Reconstruct the intermediate tick states so the camera response
      // depends on simulated time, not on the render rate (S5/A10).
      const advanced = Math.max(0, snap.stepCount - prev.stepCount);
      if (advanced > 0) {
        for (let i = 1; i <= advanced; i += 1) {
          const a = i / advanced;
          substep({
            player: {
              x: prev.x + (p.x - prev.x) * a,
              y: prev.y + (p.y - prev.y) * a,
              z: prev.z + (p.z - prev.z) * a,
              vx: p.vx,
              vy: p.vy,
              vz: p.vz,
            },
          }, FIXED_DT);
        }
      }
      // At 144 Hz some frames advance zero ticks (120 Hz sim); the camera then
      // simply holds until the next tick.

      // 7. One cap per rendered frame (not per tick): the total response stays
      // frame-rate independent and no single frame can jump (S1). Truncating
      // can make the swept path clip a box corner, so also clamp the segment
      // against platform boxes, then re-run the point safety net.
      if (capFrameStep(cam, before, cfg.MAX_CAMERA_SPEED * dt)) {
        clampSegmentOutsideBoxes(before, cam, platforms);
        resolveInsideBoxes(cam, focus, platforms);
      }
    }

    prev = { x: p.x, y: p.y, z: p.z, stepCount: snap.stepCount, state: snap.state };
    initialized = true;
  }

  return {
    config: cfg,
    update,
    // Read-only view surface (contract §8.1). `main.js` adds the additive
    // `aspect` field used by the resize check.
    state() {
      const distance = Math.hypot(cam.x - focus.x, cam.y - focus.y, cam.z - focus.z);
      return {
        x: cam.x,
        y: cam.y,
        z: cam.z,
        yaw,
        fov: cfg.FOV_VERTICAL,
        distance,
      };
    },
    target() {
      return { x: focus.x, y: focus.y, z: focus.z };
    },
  };
}
