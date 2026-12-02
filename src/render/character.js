// glTF character loader and animation driver.
//
// Owns three things:
//   1. the in-repo glTF model (assets/models/scout.glb) and its AnimationMixer;
//   2. a primitive placeholder that is visible while the model loads and stays
//      visible if loading fails (ADR D3 / contract §9.2);
//   3. the canonical clip state exposed through view().character.
//
// Failure policy: a failed load is a recoverable, normal-runtime failure. v1 A7
// requires the page to stay free of uncaught errors (console.error included)
// during normal operation, so this path logs exactly one console.warn, keeps
// the placeholder and reports assets.character === 'error'. The only
// console.error the page may emit is the single boot-fatal one in src/main.js.

import * as THREE from 'three';
import { GLTFLoader } from '../../assets/vendor/three-addons/loaders/GLTFLoader.js';
import { clipFromSnapshot, resolveClipMap, CANONICAL_CLIPS } from './character-anim.js';
import { PLAYER_COLORS, PLAYER_HALF_HEIGHT } from './character-constants.js';

const FADE_SECONDS = 0.12;
const FACING_DEADZONE = 0.1; // m/s: below this the character keeps its heading

export function createCharacter(options = {}) {
  const url = options.url || './assets/models/scout.glb';
  const loaderFactory = options.loaderFactory || (() => new GLTFLoader());

  const group = new THREE.Group();
  group.name = 'Player';

  const placeholder = createPlaceholder();
  group.add(placeholder);

  let status = 'placeholder'; // 'placeholder' | 'ready' | 'error'
  let clip = 'idle';
  let yaw = 0;
  let hasYaw = false;

  let model = null;
  let mixer = null;
  let clipMap = null;
  let actionByName = new Map();
  let currentAction = null;
  let currentClipName = null;

  function warn(message) {
    // console.warn is the only permitted diagnostic on the asset path (§9.2).
    console.warn(message);
  }

  function load() {
    let loader;
    try {
      loader = loaderFactory();
    } catch (error) {
      status = 'error';
      warn(`[character] loader unavailable: ${error && error.message ? error.message : error}`);
      return;
    }

    loader.load(
      url,
      (gltf) => {
        try {
          adopt(gltf);
        } catch (error) {
          status = 'error';
          warn(`[character] failed to prepare model: ${error && error.message ? error.message : error}`);
        }
      },
      undefined,
      (error) => {
        status = 'error';
        warn(`[character] failed to load ${url}: ${error && error.message ? error.message : error}`);
      },
    );
  }

  function adopt(gltf) {
    model = gltf.scene;
    model.name = 'PlayerModel';
    model.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = false;
        // Shared box meshes rely on material colour; avoid stale flatShading.
        if (node.material) node.material.flatShading = true;
      }
    });

    const clipNames = (gltf.animations || []).map((c) => c.name);
    const resolved = resolveClipMap(clipNames);
    clipMap = resolved.clips;
    if (resolved.fallbacks.length > 0) {
      // Keep the substitution visible but non-fatal; credits.json records it.
      warn(`[character] clip fallbacks applied: ${resolved.fallbacks.join(', ')}`);
    }

    mixer = new THREE.AnimationMixer(model);
    const bySourceName = new Map((gltf.animations || []).map((c) => [c.name, c]));
    actionByName = new Map();
    for (const canonical of CANONICAL_CLIPS) {
      const sourceName = clipMap[canonical];
      const sourceClip = sourceName ? bySourceName.get(sourceName) : null;
      if (!sourceClip) continue;
      const action = mixer.clipAction(sourceClip);
      if (canonical === 'jump') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
      }
      actionByName.set(canonical, action);
    }

    placeholder.visible = false;
    group.add(model);
    status = 'ready';

    // Play the current state immediately so the first ready frame is animated.
    applyClip(clip, 0);
  }

  function actionFor(canonical) {
    return actionByName.get(canonical) || actionByName.get('idle') || null;
  }

  function applyClip(nextClip, dt) {
    const next = actionFor(nextClip);
    if (!next) {
      currentClipName = nextClip;
      return;
    }
    if (currentAction === next) {
      // Re-trigger a one-shot jump when the state re-enters it.
      if (nextClip === 'jump' && currentClipName !== 'jump') next.reset().play();
      currentClipName = nextClip;
      return;
    }

    const previous = currentAction;
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.reset();
    next.play();
    if (previous && dt > 0) {
      previous.crossFadeTo(next, FADE_SECONDS, false);
    } else if (previous) {
      previous.stop();
    }
    currentAction = next;
    currentClipName = nextClip;
  }

  function updateFacing(snap) {
    const p = snap.player;
    const speed = Math.hypot(p.vx, p.vz);
    if (speed > FACING_DEADZONE) {
      yaw = Math.atan2(p.vx, p.vz);
      hasYaw = true;
    } else if (!hasYaw) {
      yaw = 0;
      hasYaw = true;
    }
    group.rotation.y = yaw;
  }

  function sync(snap, dt) {
    // The sim reports the player's centre; the model is authored feet-first.
    group.position.set(snap.player.x, snap.player.y - PLAYER_HALF_HEIGHT, snap.player.z);
    group.visible = snap.state !== 'respawning';
    updateFacing(snap);

    clip = clipFromSnapshot(snap);
    if (status === 'ready') {
      applyClip(clip, dt);
      if (mixer && dt > 0) mixer.update(dt);
    }
  }

  return {
    group,
    sync,
    get status() {
      return status;
    },
    get clip() {
      return clip;
    },
    get visible() {
      return group.visible;
    },
    // Test seam: lets the browser check wait for the model without polling the
    // render loop's internals.
    get clips() {
      return clipMap ? { ...clipMap } : null;
    },
    load,
  };
}

// Low-poly placeholder in the v2 palette. Deliberately has no nose detail
// (art-direction §6.3 bans Mario-recognisable features); a backpack marks the
// character's heading while the camera sits behind it.
function createPlaceholder() {
  const placeholder = new THREE.Group();
  placeholder.name = 'Placeholder';

  const primary = new THREE.MeshLambertMaterial({ color: PLAYER_COLORS.primary, flatShading: true });
  const anchor = new THREE.MeshLambertMaterial({ color: PLAYER_COLORS.anchor, flatShading: true });
  const accent = new THREE.MeshLambertMaterial({ color: PLAYER_COLORS.accent, flatShading: true });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.55, 0.32), primary);
  torso.position.y = 0.825;
  placeholder.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.42), accent);
  head.position.y = 1.33;
  placeholder.add(head);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.16), accent);
  pack.position.set(0, 0.85, -0.22);
  placeholder.add(pack);

  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.52, 0.24), anchor);
  legL.position.set(0.16, 0.26, 0);
  placeholder.add(legL);

  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.52, 0.24), anchor);
  legR.position.set(-0.16, 0.26, 0);
  placeholder.add(legR);

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.18), primary);
  armL.position.set(0.33, 0.83, 0);
  placeholder.add(armL);

  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.18), primary);
  armR.position.set(-0.33, 0.83, 0);
  placeholder.add(armR);

  placeholder.traverse((node) => {
    if (node.isMesh) node.castShadow = true;
  });

  return placeholder;
}
