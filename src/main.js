// Browser entry point: loads the level, drives the deterministic simulation at
// the render frame rate, and exposes a read-only snapshot for acceptance tests.
//
// Raw keyboard input goes through `createInputLatch()` (contract §3.2) so a
// keydown+keyup pair that lands between two rendered frames is never dropped.

import * as THREE from 'three';
import { createWorld, step, snapshot } from './sim/index.js';
import { createInputLatch } from './input/keys.js';
import { createWorldView } from './render/scene.js';
import { createFollowCamera } from './render/camera.js';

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
  const follow = createFollowCamera(window.innerWidth / window.innerHeight);

  const hudState = document.getElementById('hud-state');
  const hudRespawns = document.getElementById('hud-respawns');
  const hudTime = document.getElementById('hud-time');

  function updateHud(snap) {
    hudState.textContent = snap.state;
    hudRespawns.textContent = `respawns ${snap.respawns}`;
    hudTime.textContent = `${(snap.elapsedMs / 1000).toFixed(2)}s`;
  }

  function onResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height);
    follow.setAspect(width / height);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', onResize);

  // Read-only view of the simulation state (contract in specs/1/spec.md) plus
  // the v2 render view (docs/contracts/v2-sim-contract.md §8.1).
  window.__MARIO3D__ = Object.freeze({
    snapshot: () => snapshot(world),
    view: () => ({
      camera: follow.state(),
      character: {
        visible: view.character.visible,
        clip: view.character.clip,
        assets: { character: view.character.status },
      },
      ui: {
        phase: world.state === 'won' ? 'won' : 'playing',
        overlayVisible: false,
      },
      hud: {
        coins: '0',
        time: `${(world.elapsed).toFixed(2)}`,
        health: '3',
      },
      audio: { available: false, unlocked: false, muted: false },
    }),
  });

  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, MAX_FRAME_DT);
    last = now;

    // One consume per rendered frame: held keys + any sub-frame press edge.
    step(world, latch.consume(), dt);

    const snap = snapshot(world);
    view.sync(snap, dt);
    follow.update(snap, dt);
    updateHud(snap);
    renderer.render(view.scene, follow.camera);

    requestAnimationFrame(frame);
  }

  const initial = snapshot(world);
  view.sync(initial, 0);
  follow.update(initial, 0);
  updateHud(initial);
  renderer.render(view.scene, follow.camera);
  requestAnimationFrame(frame);
}

boot().catch((error) => {
  // Contract §7.3: surface boot failures in the HUD and log exactly one error;
  // throwing again would double-report (and A7 forbids stray console.error).
  const hud = document.getElementById('hud-state');
  if (hud) hud.textContent = `boot error: ${error.message}`;
  console.error(error);
});
