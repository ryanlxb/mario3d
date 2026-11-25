// 卡 #44：把 trail.js 的状态机投影到 three.js 场景。
//
// 残影复用玩家当前的渲染网格（src/render/character.js 的 Player group）：
// 需要时深拷一份挂到实例槽，材质克隆后打开 transparent / 写 opacity；几何体
// 共享，不新增美术资源或依赖。placeholder 与 glTF 就绪两个阶段都可用
// （spec 目标 4 / S4），模型就绪后自动按新网格重建副本。
//
// 本模块只读状态机的 ghosts() 输出，不写模拟、不改角色本体。

import * as THREE from 'three';
import { PLAYER_HALF_HEIGHT } from './character.js';

export function createTrailView({ parent, source }) {
  // source 是 createCharacter() 返回的 group（引用稳定；内部模型稍后挂上）。
  const slots = [];

  function makeSlot(index) {
    const group = new THREE.Group();
    group.name = `TrailGhost${index}`;
    group.visible = false;
    parent.add(group);
    const slot = { group, materials: [], builtStatus: null };
    slots[index] = slot;
    return slot;
  }

  function disposeBody(slot) {
    for (const child of [...slot.group.children]) {
      slot.group.remove(child);
      child.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) material.dispose();
      });
    }
    slot.materials = [];
  }

  // 用玩家当前网格重建一份残影副本。材质是克隆的，才能单独调 opacity 而不
  // 影响角色本体；几何体共享，不产生新的美术资源分配。
  function fillSlot(slot, status) {
    disposeBody(slot);
    const body = source.clone(true);
    body.name = `${slot.group.name}Body`;
    // 角色 group 的 transform 由场景定位；副本在槽位内回到原点，槽位负责摆放。
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.scale.set(1, 1, 1);
    body.visible = true;
    body.traverse((node) => {
      if (!node.isMesh) return;
      // Q2：残影不投影，照常受光照与雾影响。
      node.castShadow = false;
      node.receiveShadow = false;
      const originals = Array.isArray(node.material) ? node.material : [node.material];
      const cloned = originals.map((material) => {
        if (!material) return material;
        const copy = material.clone();
        copy.transparent = true;
        copy.depthWrite = false;
        return copy;
      });
      node.material = Array.isArray(node.material) ? cloned : cloned[0];
      slot.materials.push(...cloned.filter(Boolean));
    });
    slot.group.add(body);
    slot.builtStatus = status;
  }

  function ensureSlot(index, status) {
    const slot = slots[index] || makeSlot(index);
    // 模型阶段变化（placeholder -> ready/error）时重建副本，跟随新网格。
    if (slot.builtStatus !== status) fillSlot(slot, status);
    return slot;
  }

  // ghosts：trail.ghosts() 的输出（按生成顺序）；status：角色资产状态。
  function sync(ghosts, status) {
    const live = new Set();
    for (const ghost of ghosts) {
      const slot = ensureSlot(ghost.slot, status);
      live.add(ghost.slot);
      slot.group.visible = true;
      // snapshot 记录的是玩家中心；角色 group 原点在脚底（character.js）。
      slot.group.position.set(
        ghost.position.x,
        ghost.position.y - PLAYER_HALF_HEIGHT,
        ghost.position.z,
      );
      slot.group.rotation.y = Number.isFinite(ghost.yaw) ? ghost.yaw : 0;
      for (const material of slot.materials) material.opacity = ghost.opacity;
    }
    for (let index = 0; index < slots.length; index += 1) {
      const slot = slots[index];
      if (slot && !live.has(index)) slot.group.visible = false;
    }
  }

  function clear() {
    for (const slot of slots) {
      if (!slot) continue;
      slot.group.visible = false;
    }
  }

  return { sync, clear };
}
