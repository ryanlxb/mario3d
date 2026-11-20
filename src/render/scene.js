// three.js scene construction: low-poly original assets only.
// Everything is built from primitives so the page needs no external assets.

import * as THREE from 'three';
import { createCharacter } from './character.js';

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

  goal.position.set(level.goal.x, 0, level.goal.z);
  scene.add(goal);

  const character = createCharacter({ url: level.characterUrl });
  scene.add(character.group);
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
    sync(snap, dt) {
      character.sync(snap, dt);
      flag.rotation.y = snap.state === 'won' ? 0.6 : 0;
    },
  };
}
