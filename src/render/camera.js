// Third-person follow camera: tracks the player from behind their facing
// direction, with no manual player control (spec Q2).

import * as THREE from 'three';

const DISTANCE = 7.5;
const HEIGHT = 3.6;
const LOOK_HEIGHT = 0.7;
const YAW_DAMPING = 4.5; // 1/s
const POSITION_DAMPING = 8; // 1/s

function shortestAngle(from, to) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export function createFollowCamera(aspect) {
  const camera = new THREE.PerspectiveCamera(55, aspect, 0.1, 200);
  let yaw = Math.PI / 2; // start facing +x, the level's travel direction
  const target = new THREE.Vector3();
  const desired = new THREE.Vector3();
  let initialized = false;

  function update(snap, dt) {
    const p = snap.player;
    const speed = Math.hypot(p.vx, p.vz);
    if (speed > 0.1) {
      const desiredYaw = Math.atan2(p.vx, p.vz);
      yaw += shortestAngle(yaw, desiredYaw) * Math.min(1, YAW_DAMPING * dt);
    }

    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    desired.set(
      p.x - forwardX * DISTANCE,
      p.y + HEIGHT,
      p.z - forwardZ * DISTANCE,
    );

    if (!initialized) {
      camera.position.copy(desired);
      target.set(p.x, p.y + LOOK_HEIGHT, p.z);
      camera.lookAt(target);
      initialized = true;
      return;
    }

    const k = Math.min(1, POSITION_DAMPING * dt);
    camera.position.lerp(desired, k);
    target.lerp(new THREE.Vector3(p.x, p.y + LOOK_HEIGHT, p.z), k);
    camera.lookAt(target);
  }

  return {
    camera,
    setAspect(value) {
      camera.aspect = value;
      camera.updateProjectionMatrix();
    },
    update,
    // Read-only view surface for window.__MARIO3D__.view() (contract §8.1).
    state() {
      return {
        x: camera.position.x,
        y: camera.position.y,
        z: camera.position.z,
        yaw,
        fov: camera.fov,
        distance: camera.position.distanceTo(target),
      };
    },
  };
}
