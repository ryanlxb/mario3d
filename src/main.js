// Browser entry point: loads the level, drives the deterministic simulation at
// the render frame rate, and exposes a read-only snapshot for acceptance tests.
//
// Raw keyboard input goes through `createInputLatch()` (contract §3.2) so a
// keydown+keyup pair that lands between two rendered frames is never dropped.

import * as THREE from 'three';
import { createWorld, step, snapshot, drainEvents } from './sim/index.js';
import { createInputLatch } from './input/keys.js';
import { createInputFrame } from './input/relative.js';
import { createWorldView } from './render/scene.js';
import { createFollowCamera } from './render/camera.js';
import { applyViewport, projectionAspect } from './render/projection.js';
import { formatHud, renderHud } from './ui/hud.js';
import {
  isGameInputKey,
  nextPhase,
  overlayVisibleFor,
  renderOverlay,
} from './ui/overlay.js';
import { createAudio } from './audio/index.js';

const LEVEL_URL = './assets/levels/level1.json';
// MAX_FRAME_DT also lives in src/sim/tuning.js (contract §6.1); duplicated here
// only because main.js cannot import tuning values without pulling sim into the
// render graph. Keep the two in sync.
const MAX_FRAME_DT = 0.1;

// How raw WASD is turned into world movement (ADR 0003). 'camera-relative' is
// the shipping default; 'world-axis' restores the v2 semantics bit-for-bit
// without touching the contract (ADR §6 rollback). One constant, not scattered
// booleans.
const INPUT_MODE = 'camera-relative';

const latch = createInputLatch();
// Pure-math adapter: screen axes -> world unit vector with a frozen reference
// yaw while a key combination is held (v3 contract §4–§5).
const inputFrame = createInputFrame();
const audio = createAudio();

// UI state that is NOT derived from the simulation: has the player made a first
// game input yet (title layer), and the latest phase computed each frame.
let titleDismissed = false;
let uiPhase = 'title';

function onKeyDown(event) {
  const key = event.key;
  if (key === ' ' || key.startsWith('Arrow')) event.preventDefault();

  // `m` belongs to the audio layer only and never reaches the Input set
  // (specs/20 S4/Q3; game-feel §4.1).
  if (String(key).toLowerCase() === 'm') {
    audio.toggleMute();
    return;
  }

  // Any game input unlocks audio (browser autoplay policy) and dismisses the
  // title layer. Both happen on the keydown, before the next simulation frame,
  // so the same input drives the first moving frame (UI-02).
  if (!audio.state().unlocked) audio.unlock();
  if (!titleDismissed && isGameInputKey(key)) titleDismissed = true;
  latch.press(key);
}

function onKeyUp(event) {
  latch.release(event.key);
}

function onBlur() {
  latch.clear();
  // A lost-focus release must not leave a latched world direction behind: the
  // next press re-samples the reference yaw (v3 contract §5 reset).
  inputFrame.reset();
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

  // HUD and overlay are pure reads of the snapshot (src/ui/**). No counter
  // lives outside the simulation.
  function updateUi(snap) {
    const hud = renderHud(document, snap);
    // `restart` returns the world to 'running'; the title layer stays dismissed
    // (Q2: after a restart the phase is 'playing', not 'title').
    uiPhase = nextPhase(uiPhase, snap.state, titleDismissed);
    const overlayVisible = renderOverlay(document, uiPhase, snap);
    return { hud, uiPhase, overlayVisible };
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

  // Rolling 60-frame window for metrics() (contract §8.2). Declared before the
  // frozen readers below so `metrics()` can never observe a TDZ binding.
  const FRAME_WINDOW = 60;
  const frameDurations = [];
  const metrics = { fps: 0, frameMsP95: 0 };

  // Read-only view of the simulation state (contract in specs/1/spec.md) plus
  // the v2 render view (docs/contracts/v2-sim-contract.md §8.1).
  window.__MARIO3D__ = Object.freeze({
    snapshot: () => snapshot(world),
    view: () => {
      // HUD text is derived from the snapshot only (contract §9.5).
      const snap = snapshot(world);
      // Phase is recomputed from the same pure function the renderer uses, so
      // a reader that lands between two frames still sees a consistent value.
      const phase = nextPhase(uiPhase, snap.state, titleDismissed);
      const trail = view.trailState();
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
        ui: { phase, overlayVisible: overlayVisibleFor(phase) },
        // Card #44: read-only jump-trail state ({ active, count }) — the
        // canonical assertion surface for A4.
        effects: { trail: { active: Boolean(trail.active), count: Number(trail.count) || 0 } },
        hud: formatHud(snap),
        audio: audio.state(),
      };
    },
    // Contract §8.2. FPS / frameMsP95 fill from the render loop's rolling
    // window; draw call / triangle counts come straight from the renderer.
    metrics: () => ({
      fps: metrics.fps,
      frameMsP95: metrics.frameMsP95,
      simHz: 120,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    }),
  });

  // Read-only projection of the sim's enemy list for the render layer.
  function enemyView(w) {
    return w.enemies.map((e) => ({ x: e.x, y: e.y, z: e.z, alive: e.alive }));
  }

  function recordFrame(dt) {
    frameDurations.push(dt * 1000);
    if (frameDurations.length > FRAME_WINDOW) frameDurations.shift();
    const sorted = [...frameDurations].sort((a, b) => a - b);
    const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    metrics.frameMsP95 = sorted[p95Index] ?? 0;
    const mean = frameDurations.reduce((sum, ms) => sum + ms, 0) / frameDurations.length;
    metrics.fps = mean > 0 ? 1000 / mean : 0;
  }

  let last = performance.now();
  // Restart / respawn boundary tracking for inputFrame.reset() (v3 §7): a run
  // that jumps back to spawn must not keep a latched world direction.
  let prevStepCount = 0;
  let prevState = 'running';

  function frame(now) {
    const dt = Math.min((now - last) / 1000, MAX_FRAME_DT);
    last = now;

    // One consume per rendered frame: held keys + any sub-frame press edge.
    const raw = latch.consume();
    // The reference yaw is the *previous* rendered frame's camera yaw, so the
    // transform happens before step() and cannot feed back into it (§7).
    const input = INPUT_MODE === 'camera-relative'
      ? inputFrame.update(raw, follow.state().yaw, { jump: raw.jump, restart: raw.restart })
      : raw;
    step(world, input, dt);

    const snap = snapshot(world);
    if (snap.stepCount < prevStepCount || (prevState === 'respawning' && snap.state === 'running')) {
      inputFrame.reset();
    }
    prevStepCount = snap.stepCount;
    prevState = snap.state;
    // Drain exactly once per frame: the render layer consumes the queue, and
    // nothing else may (contract §2.4).
    const events = drainEvents(world);
    // Audio consumes the same batch the renderer sees: event-driven only
    // (§9.5), no snapshot diffing.
    audio.playEvents(events);
    maybeRestoreVisuals(snap);
    view.sync(snap, dt, events, enemyView(world));
    follow.update(snap, dt);
    syncCamera();
    updateUi(snap);
    renderer.render(view.scene, renderCamera);
    recordFrame(dt);

    requestAnimationFrame(frame);
  }

  const initial = snapshot(world);
  view.sync(initial, 0);
  follow.update(initial, 0);
  syncCamera();
  updateUi(initial);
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
