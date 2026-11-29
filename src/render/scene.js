// three.js scene construction: low-poly original assets only.
// Everything is built from primitives so the page needs no external assets.

import * as THREE from 'three';
import { createCharacter } from './character.js';
import { createTrail } from './trail.js';

const SKY = 0x8fd0ff;

const PLATFORM_COLORS = [0x59b36b, 0x5aa9c7, 0xd8a04a, 0x6f8bd6, 0x59b36b, 0x5aa9c7];

export function createWorldView(level) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 45, 90);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x4a6b52, 1.1);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2d6, 2.0);
  sun.position.set(12, 24, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -40;
  sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40;
  sun.shadow.camera.bottom = -40;
  scene.add(sun);

  const platforms = new THREE.Group();
  level.platforms.forEach((p, i) => {
    const geo = new THREE.BoxGeometry(p.w, p.h, p.d);
    const mat = new THREE.MeshLambertMaterial({
      color: PLATFORM_COLORS[i % PLATFORM_COLORS.length],
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(p.x, p.y, p.z);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    platforms.add(mesh);

    // A slightly darker lip makes platform edges readable at a distance.
    const lipGeo = new THREE.BoxGeometry(p.w + 0.08, p.h * 0.35, p.d + 0.08);
    const lipMat = new THREE.MeshLambertMaterial({
      color: 0x2f5d3f,
      flatShading: true,
    });
    const lip = new THREE.Mesh(lipGeo, lipMat);
    lip.position.set(p.x, p.y - p.h * 0.4, p.z);
    platforms.add(lip);
  });
  scene.add(platforms);

  const goal = new THREE.Group();
  const goalRing = new THREE.Mesh(
    new THREE.TorusGeometry(level.goal.r * 0.8, 0.16, 8, 20),
    new THREE.MeshLambertMaterial({ color: 0xf5c542, flatShading: true }),
  );
  goalRing.rotation.x = Math.PI / 2;
  goalRing.position.y = 0.4;
  goal.add(goalRing);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6),
    new THREE.MeshLambertMaterial({ color: 0xe4e8ef, flatShading: true }),
  );
  pole.position.y = 1.3;
  goal.add(pole);

  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.5, 0.06),
    new THREE.MeshLambertMaterial({ color: 0xd1495b, flatShading: true }),
  );
  flag.position.set(0.45, 2.25, 0);
  goal.add(flag);

  goal.position.set(level.goal.x, level.goal.y ?? 0, level.goal.z);
  scene.add(goal);

  // Checkpoint markers (Q6: a readable in-world landmark, no UI text / audio).
  // A slim post plus a ring at the respawn point; activated ones scale up a
  // little (`sync` below).
  const checkpointMarkers = [];
  for (const cp of level.checkpoints || []) {
    const marker = new THREE.Group();
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6),
      new THREE.MeshLambertMaterial({ color: 0xf2f5ff, flatShading: true }),
    );
    post.position.y = 0.8;
    marker.add(post);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(cp.r * 0.5, 0.08, 8, 16),
      new THREE.MeshLambertMaterial({ color: 0x5ad0a0, flatShading: true }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.9;
    marker.add(ring);
    marker.position.set(cp.x, cp.y, cp.z);
    checkpointMarkers.push(marker);
    scene.add(marker);
  }

  // --- v2 entities: coins + enemies ---------------------------------------
  // Visuals only. They are driven by the snapshot (positions) and the event
  // queue (pickup / stomp / hurt flashes) — never by writing sim state
  // (contract §9.3).
  const coinGroup = new THREE.Group();
  const coinMeshes = (level.coins || []).map((coin, index) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.26, 0.08, 12),
      new THREE.MeshLambertMaterial({ color: 0xf5c542, flatShading: true }),
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(coin.x, coin.y, coin.z);
    mesh.userData.coinIndex = index;
    coinGroup.add(mesh);
    return mesh;
  });
  scene.add(coinGroup);

  const enemyGroup = new THREE.Group();
  const enemyById = new Map();
  const enemyMeshes = (level.enemies || []).map((enemy) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.0, 0.9),
      new THREE.MeshLambertMaterial({ color: 0x7a4b8f, flatShading: true }),
    );
    const from = enemy.from || enemy;
    mesh.position.set(from.x, from.y, from.z);
    enemyGroup.add(mesh);
    enemyById.set(enemy.id, mesh);
    return mesh;
  });
  scene.add(enemyGroup);

  const HURT_FLASH_SECONDS = 0.35;
  let hurtFlash = 0;

  const character = createCharacter({ url: level.characterUrl });
  scene.add(character.group);

  // Jump trail afterimages: the pure tick-driven state machine from card #44
  // stays wired so `view().effects.trail = { active, count }` keeps its shape
  // (#44 A4 depends on it), but the three.js projection is deliberately NOT
  // created — card #57 + the owner's 2026-11-29 decision drop the afterimage
  // visual entirely, so no ghost mesh is ever instantiated or rendered. The
  // state machine still reads the snapshot and event queue and writes neither
  // (contract §9.3).
  const trail = createTrail();
  let trailState = { active: false, count: 0 };
  // Kick off the glTF load after the first frame is committed; the placeholder
  // renders in the meantime (contract §9.2).
  const requestFrame = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : (fn) => setTimeout(fn, 0);
  requestFrame(() => character.load());

  return {
    scene,
    character,
    playerMesh: character.group,
    goalFlag: flag,
    // `enemies` is a read-only projection of the sim's enemy list (positions +
    // alive flag), supplied by main.js. The render layer never writes it
    // (contract §9.3); the patrol maths stays in src/sim.
    sync(snap, dt, events = [], enemies = []) {
      character.sync(snap, dt);
      // Drive the trail from the *simulation* tick count (snap.stepCount), not
      // the render clock, so 30fps and 60fps spawn the same ghosts (S5).
      // Card #57: keep the state machine ticking for the read-only `effects.trail`
      // surface, but never project its ghosts into the scene (no afterimages).
      trailState = trail.update(snap, events);
      flag.rotation.y = snap.state === 'won' ? 0.6 : 0;
      // Activated checkpoints stand out slightly (purely visual).
      checkpointMarkers.forEach((marker, index) => {
        marker.scale.setScalar(index <= snap.checkpointIndex ? 1.15 : 1);
      });

      // Coins spin until collected. `snap.coins` exposes only the total, so a
      // coin hides from its own pickup event; the index comparison covers a
      // frame that sampled the snapshot before the event was drained.
      for (const mesh of coinMeshes) {
        mesh.rotation.z += dt * 2.4;
        if (mesh.userData.coinIndex < snap.coins) mesh.visible = false;
      }
      for (const event of events) {
        if (event.type === 'coin') {
          const mesh = coinMeshes[event.index];
          if (mesh) mesh.visible = false;
        } else if (event.type === 'stomp') {
          const mesh = enemyById.get(event.enemyId);
          if (mesh) mesh.visible = false;
        } else if (event.type === 'hurt') {
          hurtFlash = HURT_FLASH_SECONDS;
        } else if (event.type === 'restart') {
          // Defensive: restart is not emitted today, but a full reset must
          // bring every coin/enemy visual back.
          restoreVisuals();
        }
      }

      for (const [index, mesh] of enemyMeshes.entries()) {
        const enemy = enemies[index];
        if (!enemy) continue;
        mesh.position.set(enemy.x, enemy.y, enemy.z);
        mesh.visible = enemy.alive !== false;
      }

      // Brief flicker on the character after taking damage, but never show it
      // while the sim hides it (respawning).
      if (hurtFlash > 0) {
        hurtFlash = Math.max(0, hurtFlash - dt);
        if (snap.state !== 'respawning') {
          character.group.visible = Math.floor(hurtFlash * 20) % 2 === 0;
        }
      }
    },
    /** Full-world reset (restart): show every coin and enemy again. */
    restoreVisuals,
    /** Read-only trail state for view().effects.trail (card #44, spec C5). */
    trailState: () => trailState,
  };

  function restoreVisuals() {
    hurtFlash = 0;
    for (const mesh of coinMeshes) mesh.visible = true;
    for (const mesh of enemyMeshes) mesh.visible = true;
    trail.reset();
    trailState = { active: false, count: 0 };
  }
}
