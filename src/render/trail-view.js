// 卡 #49：把 trail.js 的状态机投影到 three.js 场景，并守 ART-03 的 draw call 预算。
//
// #44 的实现给每张残影深拷整个 Player group（placeholder 8 个 mesh、glTF
// ready 14 个 mesh），4 张同时可见时 drawCalls 从 111 顶到 231，越过
// `metrics().drawCalls ≤ 120` 硬门禁（art-direction §9 / ART-03）。本卡改为：
//
//   - 把玩家「当前可见的网格」合并成一个 BufferGeometry（各部位颜色烘焙进
//     顶点色），并压成单一材质；
//   - 每个残影槽位只挂 1 个 Mesh —— 每张残影恰好 1 个 draw call。
//
// 于是 4 张残影 = +4 draw call（回到 #44 冻结口径），隐藏槽位不产生 draw
// call（`visible=false`），槽位上限沿用 #44 的池上限 8。
//
// specs/49「冻结口径」允许压成单色剪影，但保留各部位原色的顶点色同样只有
// 1 个材质，视觉上更容易在 A5 里认出是角色残影。残影仍随角色网格阶段切换：
// 模型状态变化时按当时可见的网格重建合并几何。本模块只读状态机的 ghosts()
// 输出，不写模拟、不改角色本体。
//
// 直接引用 vendored three（与 index.html 的 import map 指向同一 URL、同一
// 模块实例），使本模块能在 Node 单测里被导入。

import * as THREE from '../../assets/vendor/three.module.js';
import { PLAYER_HALF_HEIGHT } from './character-constants.js';
import { TRAIL_POOL_LIMIT } from './trail.js';

// 槽位数与状态机的池上限一致（#44 spec 目标 5）：反复跳跃不新增 Mesh。
const MAX_SLOTS = TRAIL_POOL_LIMIT;

// 把 root 下当前可见网格的三角形烘焙成局部坐标的一个 BufferGeometry。
//
// 顶点按 node.matrixWorld 变换后再乘以 root.matrixWorld 的逆，因此结果与
// root 的位置/朝向无关，槽位负责摆放与旋转。动画中的节点姿态会被冻结在
// 构建那一刻——与「残影是快照」的语义一致（#44 Q6）。
//
// 每个 mesh 的材质颜色写进顶点色：这样整张残影仍是「1 个 geometry + 1 个
// 材质 = 1 个 draw call」，却保留了角色各部位的颜色分区（比纯单色剪影更
// 容易在 A5 里认出是角色残影）。多材质 mesh 取第一个材质——本项目的
// placeholder 与 glTF 角色都是每 mesh 单材质。
function buildSilhouetteGeometry(root) {
  root.updateWorldMatrix(true, true);
  const toLocal = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const matrix = new THREE.Matrix4();
  const vertex = new THREE.Vector3();
  const tint = new THREE.Color(1, 1, 1);
  const positions = [];
  const colors = [];

  root.traverseVisible((node) => {
    if (!node.isMesh || !node.geometry) return;
    const attribute = node.geometry.getAttribute('position');
    if (!attribute) return;
    matrix.multiplyMatrices(toLocal, node.matrixWorld);

    const material = Array.isArray(node.material) ? node.material[0] : node.material;
    if (material && material.color) tint.copy(material.color);
    else tint.setRGB(1, 1, 1);

    const emit = (index) => {
      vertex.fromBufferAttribute(attribute, index).applyMatrix4(matrix);
      positions.push(vertex.x, vertex.y, vertex.z);
      colors.push(tint.r, tint.g, tint.b);
    };
    const indices = node.geometry.getIndex();
    if (indices) {
      for (let i = 0; i < indices.count; i += 1) emit(indices.getX(i));
    } else {
      for (let i = 0; i < attribute.count; i += 1) emit(i);
    }
  });

  if (positions.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function createTrailView({ parent, source }) {
  const slots = [];
  // 当前合并几何 + 它对应的角色网格阶段。阶段变化时整体重建。
  let silhouette = null; // { status, geometry } | null

  function makeSlot(index, geometry) {
    const material = new THREE.MeshLambertMaterial({
      // 颜色来自烘焙进几何的顶点色（角色各部位原色），不引入新颜色。
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `TrailGhost${index}`;
    mesh.visible = false;
    // Q2：残影不投影、不接收阴影；照常受光照与雾影响。
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    const slot = { mesh, material };
    slots[index] = slot;
    return slot;
  }

  // 角色网格阶段切换（placeholder -> ready/error）时重建合并几何，跟随新网格。
  function ensureSilhouette(status) {
    if (silhouette && silhouette.status === status) return silhouette;
    const geometry = buildSilhouetteGeometry(source);
    // 还没有任何可见网格（例如角色正被隐藏）时不缓存失败，下一帧再试。
    if (!geometry) return silhouette;
    const previous = silhouette;
    silhouette = { status, geometry };
    for (const slot of slots) {
      if (slot) slot.mesh.geometry = geometry;
    }
    if (previous) previous.geometry.dispose();
    return silhouette;
  }

  function ensureSlot(index) {
    return slots[index] || makeSlot(index, silhouette.geometry);
  }

  // ghosts：trail.ghosts() 的输出（按生成顺序）；status：角色资产状态。
  function sync(ghosts, status) {
    const current = ensureSilhouette(status);
    const live = new Set();

    if (current) {
      for (const ghost of ghosts) {
        const index = ghost.slot;
        if (!Number.isInteger(index) || index < 0 || index >= MAX_SLOTS) continue;
        const slot = ensureSlot(index);
        live.add(index);
        slot.mesh.visible = true;
        // snapshot 记录的是玩家中心；几何原点与角色一样在脚底（character.js）。
        slot.mesh.position.set(
          ghost.position.x,
          ghost.position.y - PLAYER_HALF_HEIGHT,
          ghost.position.z,
        );
        slot.mesh.rotation.y = Number.isFinite(ghost.yaw) ? ghost.yaw : 0;
        slot.material.opacity = ghost.opacity;
      }
    }

    // 没有 ghost 占用的槽位一律隐藏 —— 隐藏 Mesh 不产生 draw call，
    // 无残影帧因此精确回到基线（A6）。
    for (let index = 0; index < slots.length; index += 1) {
      const slot = slots[index];
      if (slot && !live.has(index)) slot.mesh.visible = false;
    }
  }

  function clear() {
    for (const slot of slots) {
      if (slot) slot.mesh.visible = false;
    }
  }

  return { sync, clear };
}
