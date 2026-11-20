// Browser entry point: loads the level, drives the deterministic simulation at
// the render frame rate, and exposes a read-only snapshot for acceptance tests.
//
// Raw keyboard input goes through `createInputLatch()` (contract §3.2) so a
// keydown+keyup pair that lands between two rendered frames is never dropped.

import * as THREE from 'three';
import { createWorld, step, snapshot, drainEvents } from './sim/index.js';
import { createInputLatch } from './input/keys.js';
import { createWorldView } from './render/scene.js';
import { createFollowCamera } from './render/camera.js';
import { applyViewport, projectionAspect } from './render/projection.js';

const LEVEL_URL = './assets/levels/level1.json';
// MAX_FRAME_DT also lives in src/sim/tuning.js (contract §6.1); duplicated here
// only because main.js cannot import tuning values without pulling sim into the
// render graph. Keep the two in sync.
const MAX_FRAME_DT = 0.1;

const latch = createInputLatch();

function onKeyDown(event) {
  const key = event.key;
  if (key === ' ' || key.startsWith('Arrow')) event.preventDefault();
  latch.press(key);
}

function onKeyUp(event) {
  latch.release(event.key);
}

function onBlur() {
  latch.clear();
}

async function loadLevel() {
  const response = await fetch(LEVEL_URL);
  if (!response.ok) {
    throw new Error(`无法加载关卡 ${LEVEL_URL}: HTTP ${response.status}`);
  }
  return response.json();
}

async function boot() {
  const level = await loadLevel();
  const world = createWorld(level);

  const container = document.getElementById('app');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const view = createWorldView(level);
  const follow = createFollowCamera({ platforms: level.platforms });
  // The rig is plain math (so tests can drive it in Node); copy its state onto
  // a real perspective camera for rendering.
  const renderCamera = new THREE.PerspectiveCamera(
    follow.config.FOV_VERTICAL,
    window.innerWidth / window.innerHeight,
    0.1,
    200,
  );
  const lookAt = new THREE.Vector3();

  function syncCamera() {
    const c = follow.state();
    renderCamera.position.set(c.x, c.y, c.z);
    const t = follow.target();
    lookAt.set(t.x, t.y, t.z);
    renderCamera.lookAt(lookAt);
  }

  const hudState = document.getElementById('hud-state');
  const hudCoins = document.getElementById('hud-coins');
  const hudHealth = document.getElementById('hud-health');
  const hudRespawns = document.getElementById('hud-respawns');
  const hudTime = document.getElementById('hud-time');

  function updateHud(snap) {
    hudState.textContent = snap.state;
    hudCoins.textContent = `coins ${snap.coins}`;
    hudHealth.textContent = `health ${snap.health}`;
    hudRespawns.textContent = `respawns ${snap.respawns}`;
    hudTime.textContent = `${(snap.elapsedMs / 1000).toFixed(2)}s`;
  }

  // Drag any coin/enemy visual back on screen after a restart (contract §3.4
  // restores the whole world; the render layer is not told which events fired).
  function maybeRestoreVisuals(snap) {
    if (snap.stepCount === 0 && snap.elapsedMs === 0) view.restoreVisuals();
  }

  function onResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height);
    // MUST update the *render* camera's projection on every resize; updating
    // only the rig's aspect leaves the rendered image stretched (regression
    // introduced when the rig was split out of the render camera).
    applyViewport(renderCamera, width, height);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', onResize);

  // Read-only view of the simulation state (contract in specs/1/spec.md) plus
  // the v2 render view (docs/contracts/v2-sim-contract.md §8.1).
  window.__MARIO3D__ = Object.freeze({
    snapshot: () => snapshot(world),
    view: () => {
      // HUD text is derived from the snapshot only (contract §9.5).
      const snap = snapshot(world);
      // `phase` carries the full v2 state machine: gameover must be visible
      // (a won/gameover world freezes, so reader-side overlays key off it).
      const phase =
        snap.state === 'won' ? 'won' : snap.state === 'gameover' ? 'gameover' : 'playing';
      return {
        // `aspect` is additive (not in contract §8.1; readers ignore it). It is
        // derived from the projection matrix, not from `.aspect`, so it also
        // proves updateProjectionMatrix() ran on the last resize.
        camera: { ...follow.state(), aspect: projectionAspect(renderCamera) },
        character: {
          visible: view.character.visible,
          clip: view.character.clip,
          assets: { character: view.character.status },
        },
        ui: { phase, overlayVisible: false },
        hud: {
          coins: `${snap.coins}/${world.coins.length}`,
          time: `${(snap.elapsedMs / 1000).toFixed(2)}`,
          health: `${snap.health}`,
        },
        audio: { available: false, unlocked: false, muted: false },
      };
    },
  });

  // Read-only projection of the sim's enemy list for the render layer.
  function enemyView(w) {
    return w.enemies.map((e) => ({ x: e.x, y: e.y, z: e.z, alive: e.alive }));
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, MAX_FRAME_DT);
    last = now;

    // One consume per rendered frame: held keys + any sub-frame press edge.
    step(world, latch.consume(), dt);

    const snap = snapshot(world);
    // Drain exactly once per frame: the render layer consumes the queue, and
    // nothing else may (contract §2.4).
    const events = drainEvents(world);
    maybeRestoreVisuals(snap);
    view.sync(snap, dt, events, enemyView(world));
    follow.update(snap, dt);
    syncCamera();
    updateHud(snap);
    renderer.render(view.scene, renderCamera);

    requestAnimationFrame(frame);
  }

  const initial = snapshot(world);
  view.sync(initial, 0);
  follow.update(initial, 0);
  syncCamera();
  updateHud(initial);
  renderer.render(view.scene, renderCamera);
  requestAnimationFrame(frame);
}

boot().catch((error) => {
  // Contract §7.3: surface boot failures in the HUD and log exactly one error;
  // throwing again would double-report (and A7 forbids stray console.error).
  const hud = document.getElementById('hud-state');
  if (hud) hud.textContent = `boot error: ${error.message}`;
  console.error(error);
});
