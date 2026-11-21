// Camera-relative input adapter (ADR 0003,
// docs/contracts/v3-camera-relative-input.md). Pure math plus first-order
// latch state; zero dependencies so it runs unchanged in Node and the browser
// (guards: this file must not load any module).
//
// Screen axes are rotated into a world-space unit vector using the camera yaw
// sampled at the moment the axis combination changes, then FROZEN for as long
// as the combination is held. Freezing breaks the feedback loop
//   camera follows velocity -> reference yaw turns -> movement turns
//   -> camera turns again -> ...
// which would make a held key walk in circles.

// World forward / right for a camera yaw. Must match the rig's
// `desiredFromPlayer()` in src/render/camera.js:
//   f(yaw) = (sin yaw, cos yaw)
//   r(yaw) = f x up = (-cos yaw, sin yaw)
export function worldAxes(cameraYaw) {
  const sin = Math.sin(cameraYaw);
  const cos = Math.cos(cameraYaw);
  return { fx: sin, fz: cos, rx: -cos, rz: sin };
}

function rawAxes(raw) {
  const right = raw && raw.right ? 1 : 0;
  const left = raw && raw.left ? 1 : 0;
  const forward = raw && raw.forward ? 1 : 0;
  const back = raw && raw.back ? 1 : 0;
  return { ax: right - left, az: forward - back };
}

// Normalise to a unit vector, emitting exact zeros (never -0) for a dead
// combination (contract §8.1 / D2).
function unit(x, z) {
  const length = Math.hypot(x, z);
  if (length < 1e-9) return { moveX: 0, moveZ: 0 };
  return { moveX: x / length, moveZ: z / length };
}

export function createInputFrame() {
  let refYaw = null; // last valid reference yaw (kept across a full release)
  let ax = 0; // previous frame's axis combination
  let az = 0;
  let latched = false;
  let resolved = false; // refYaw sampled for the current combination
  let moveX = 0;
  let moveZ = 0;

  // One call per rendered frame. `cameraYaw` is the previous rendered frame's
  // view().camera.yaw, so the transform runs before step() and adds no loop.
  function update(raw, cameraYaw, passthrough) {
    const next = rawAxes(raw);
    const changed = next.ax !== ax || next.az !== az;
    if (changed) {
      ax = next.ax;
      az = next.az;
      latched = ax !== 0 || az !== 0;
      resolved = false; // a new combination must re-sample its reference
    }

    if (ax === 0 && az === 0) {
      // Full release (or opposite keys cancelling): exact zero output. refYaw
      // is kept for state() but the next press re-samples it.
      moveX = 0;
      moveZ = 0;
      latched = false;
      resolved = false;
    } else if (!resolved) {
      if (Number.isFinite(cameraYaw)) {
        refYaw = cameraYaw;
        const { fx, fz, rx, rz } = worldAxes(cameraYaw);
        const dir = unit(ax * rx + az * fx, ax * rz + az * fz);
        moveX = dir.moveX;
        moveZ = dir.moveZ;
        resolved = true;
      } else {
        // No usable camera yaw: never leak NaN into the simulation, and do not
        // guess a direction. A later finite yaw resolves the held combination.
        moveX = 0;
        moveZ = 0;
      }
    }
    // Combination unchanged and resolved: moveX/moveZ stay bit-identical,
    // independent of any camera yaw drift (the latch).

    return {
      moveX,
      moveZ,
      jump: !!(passthrough && passthrough.jump),
      restart: !!(passthrough && passthrough.restart),
    };
  }

  return {
    update,
    state() {
      return { refYaw, ax, az, latched };
    },
    // Restart / respawn / window blur: the next update treats the current
    // combination as new and re-samples the reference yaw.
    reset() {
      refYaw = null;
      ax = 0;
      az = 0;
      latched = false;
      resolved = false;
      moveX = 0;
      moveZ = 0;
    },
  };
}
