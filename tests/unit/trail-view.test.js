// 卡 #49：残影视图必须把每张残影压成 1 个 draw call（合并几何 + 单材质），
// 而不是克隆 Player group 的每个 mesh —— 后者在 glTF ready 阶段每张 +30、
// placeholder 每张 +7，4 张就把 drawCalls 顶到 231（预算 120）。
//
// 这些单测只验“视图层如何投影状态机输出”（几何合并、每张残影一个 Mesh、
// 隐藏槽位不渲染、池复用不增长）。真实页面的 drawCalls 预算由
// docs/reports/49-acceptance-draft/ 的浏览器判据负责。

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../assets/vendor/three.module.js';
import { createTrailView } from '../../src/render/trail-view.js';
import { PLAYER_HALF_HEIGHT } from '../../src/render/character-constants.js';

const BOX_FACES = 36; // BoxGeometry 非索引化后的顶点数（12 三角形 × 3）

// 一个最小的“玩家”组：两块盒子，局部坐标已知，便于断言合并几何的包围盒。
function makePlayer() {
  const group = new THREE.Group();
  group.name = 'Player';

  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 1, 0.3),
    new THREE.MeshLambertMaterial(),
  );
  torso.name = 'Torso';
  torso.position.set(0, 1, 0);
  group.add(torso);

  const leg = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.5, 0.2),
    new THREE.MeshLambertMaterial(),
  );
  leg.name = 'Leg';
  leg.position.set(0.2, 0.25, 0);
  group.add(leg);

  return { group, torso, leg };
}

function ghost(slot, { opacity = 0.6, x = 0, y = 0, z = 0, yaw = 0 } = {}) {
  return { slot, opacity, position: { x, y, z }, yaw };
}

// 视图产出的“残影本体”：parent 下可见的 Mesh（three 只对可见 Mesh 发 draw call）。
function visibleGhostMeshes(parent) {
  const meshes = [];
  parent.traverseVisible((node) => {
    if (node.isMesh && node.material && node.material.transparent) meshes.push(node);
  });
  return meshes;
}

function makeView() {
  const { group } = makePlayer();
  const parent = new THREE.Group();
  parent.add(group);
  const view = createTrailView({ parent, source: group });
  return { parent, group, view };
}

test('#49 无残影：sync 空列表后不渲染任何残影 Mesh', () => {
  const { parent, view } = makeView();
  view.sync([], 'placeholder');
  assert.equal(visibleGhostMeshes(parent).length, 0, '无残影时不应有可见的残影 Mesh');
});

test('#49 每张残影只贡献 1 个可见 Mesh（draw call），而不是克隆整组', () => {
  const { parent, view } = makeView();
  view.sync(
    [ghost(0), ghost(1, { opacity: 0.48 }), ghost(2, { opacity: 0.36 }), ghost(3, { opacity: 0.24 })],
    'placeholder',
  );

  const meshes = visibleGhostMeshes(parent);
  assert.equal(meshes.length, 4, '4 张残影应只有 4 个可见 Mesh（每张 1 draw call）');

  for (const mesh of meshes) {
    assert.equal(mesh.castShadow, false, '残影不投影（#44 Q2）');
    assert.equal(mesh.receiveShadow, false, '残影不接收阴影');
    assert.equal(mesh.material.depthWrite, false, '透明残影不写深度');
    assert.ok(mesh.geometry.getAttribute('position'), '残影 Mesh 必须带合并后的几何');
  }
});

test('#49 残影几何是玩家可见网格的合并副本（局部坐标、单个 BufferGeometry）', () => {
  const { parent, view } = makeView();
  view.sync([ghost(0)], 'placeholder');

  const [mesh] = visibleGhostMeshes(parent);
  assert.ok(mesh, '应有 1 个可见残影 Mesh');
  const position = mesh.geometry.getAttribute('position');
  assert.equal(position.count, 2 * BOX_FACES, '两块盒子应合并进同一个几何');

  // 各部位颜色烘焙进顶点色：仍是单材质，但保留颜色分区（A5 更易辨认）。
  assert.equal(mesh.material.vertexColors, true, '残影材质应读取顶点色');
  const color = mesh.geometry.getAttribute('color');
  assert.ok(color, '合并几何应带顶点色');
  assert.equal(color.count, position.count, '每个顶点都要有颜色');

  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  // torso: y 0.5..1.5, x -0.25..0.25, z -0.15..0.15
  // leg:   y 0..0.5,  x 0.1..0.3,   z -0.1..0.1
  assert.ok(Math.abs(box.min.x - -0.25) < 1e-6, `min.x 应为 -0.25，实际 ${box.min.x}`);
  assert.ok(Math.abs(box.max.x - 0.3) < 1e-6, `max.x 应为 0.3，实际 ${box.max.x}`);
  assert.ok(Math.abs(box.min.y - 0) < 1e-6, `min.y 应为 0，实际 ${box.min.y}`);
  assert.ok(Math.abs(box.max.y - 1.5) < 1e-6, `max.y 应为 1.5，实际 ${box.max.y}`);

  // 槽位负责摆放：几何保持玩家局部坐标，Mesh 放到 ghost 位置（脚底原点）。
  assert.ok(Math.abs(mesh.position.x - 0) < 1e-9);
  assert.ok(Math.abs(mesh.position.y - (0 - PLAYER_HALF_HEIGHT)) < 1e-9);
});

test('#49 残影跟随 ghost 的位置、朝向与透明度', () => {
  const { parent, view } = makeView();
  view.sync(
    [
      ghost(0, { opacity: 0.6, x: 1, y: 2, z: 3, yaw: 0.5 }),
      ghost(1, { opacity: 0.24, x: -1, y: 1.5, z: 0, yaw: -1 }),
    ],
    'placeholder',
  );

  const meshes = visibleGhostMeshes(parent);
  assert.equal(meshes.length, 2);

  const opacityValues = meshes.map((mesh) => mesh.material.opacity).sort();
  assert.deepEqual(opacityValues, [0.24, 0.6], '每张残影保留各自的透明度');

  const first = meshes.find((mesh) => Math.abs(mesh.material.opacity - 0.6) < 1e-9);
  assert.ok(Math.abs(first.position.x - 1) < 1e-9);
  assert.ok(Math.abs(first.position.y - (2 - PLAYER_HALF_HEIGHT)) < 1e-9);
  assert.ok(Math.abs(first.position.z - 3) < 1e-9);
  assert.ok(Math.abs(first.rotation.y - 0.5) < 1e-9);
});

test('#49 模型阶段切换时按当前可见网格重建（placeholder -> ready）', () => {
  const { parent, group, view } = makeView();

  // placeholder 阶段：把原来两块盒子藏起来，换成一块“模型”。
  for (const child of [...group.children]) {
    child.visible = false;
  }
  const model = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.4, 0.4),
    new THREE.MeshLambertMaterial(),
  );
  model.name = 'PlayerModel';
  model.position.set(0, 0.2, 0);
  group.add(model);

  view.sync([ghost(0)], 'ready');

  const [mesh] = visibleGhostMeshes(parent);
  assert.ok(mesh, '切换后仍应有 1 个可见残影 Mesh');
  assert.equal(
    mesh.geometry.getAttribute('position').count,
    BOX_FACES,
    '只合并当前可见网格（3 个旧 mesh 已隐藏，只剩新模型 1 块盒子）',
  );
});

test('#49 池复用：反复 sync 不新增 Mesh（8 个槽位封顶）', () => {
  const { parent, view } = makeView();
  view.sync([ghost(0), ghost(1)], 'placeholder');
  const initialChildren = parent.children.length;

  for (let round = 0; round < 5; round += 1) {
    view.sync([ghost(0), ghost(1), ghost(2), ghost(3)], 'placeholder');
    view.sync([ghost(4), ghost(5), ghost(6), ghost(7)], 'placeholder');
    view.sync([], 'placeholder');
  }
  view.sync([ghost(0)], 'placeholder');

  assert.equal(parent.children.length, 8 + 1, '最多 8 个残影槽位 + 玩家组，不再新增');
  assert.ok(
    parent.children.length >= initialChildren,
    '槽位只增不减（与 #44 池上限 8 一致）',
  );
  assert.equal(visibleGhostMeshes(parent).length, 1, '只有活跃槽位可见');
});

test('#49 clear() 隐藏全部残影（回到无残影基线）', () => {
  const { parent, view } = makeView();
  view.sync([ghost(0), ghost(1), ghost(2), ghost(3)], 'placeholder');
  assert.equal(visibleGhostMeshes(parent).length, 4);

  view.clear();
  assert.equal(visibleGhostMeshes(parent).length, 0, 'clear() 后不应有任何可见残影');

  // clear() 之后再 sync 空列表也必须保持隐藏。
  view.sync([], 'placeholder');
  assert.equal(visibleGhostMeshes(parent).length, 0);
});
