// 卡 #44 验收草案共享工具。
//
// 草案目录 docs/reports/44-acceptance-draft/ 与冻结后位置 specs/44/acceptance/
// 深度相同（都在仓库根下第 3 层），所以下面的 `../../../src/...` 相对路径在
// promote 之后无需修改。
//
// 本文件定义的是**验收契约**：A1–A3 直接驱动纯状态机 `src/render/trail.js`。
// 该模块的 API 在 spec 里没有逐字段冻结（只写了“纯状态机与 three 适配可分离”），
// 因此由验收侧钉死以下最小接口 —— 见 README「待澄清的 spec 冲突」。
//
//   createTrail(options?) -> trail
//     options 默认：{ maxGhosts: 4, spawnEveryTicks: 5, poolLimit: 8, clearWithinMs: 300 }
//     trail.update(snap, events) -> { active: boolean, count: number }
//       snap   : { stepCount: number, player: { x, y, z } }
//       events : 该帧 drainEvents() 得到的模拟事件数组（只消费 'jump' / 'land'）
//       同一 stepCount 重复调用必须幂等（不重复生成）。
//     trail.ghosts() -> Array<{ opacity: number, tick: number, position: { x, y, z } }>
//       按生成顺序（最旧在前）。
//     trail.stats()  -> { poolSize: number, allocated: number, live: number }
//       allocated = 累计创建的残影实例数（池复用后不再增长）。
//     trail.reset()  -> void

import assert from 'node:assert/strict';

const TRAIL_URL = new URL('../../../src/render/trail.js', import.meta.url);

export async function loadCreateTrail() {
  let mod;
  try {
    mod = await import(TRAIL_URL);
  } catch (error) {
    // 实现尚未交付时，验收在这里变红是**预期**的。用 assert.fail 让失败信息
    // 指向具体判据，而不是一个裸的 ERR_MODULE_NOT_FOUND。
    assert.fail(
      '缺少 src/render/trail.js —— 卡 #44 的实现尚未交付（本验收应在此变红）。'
      + `\n原始错误：${error && error.message ? error.message : error}`,
    );
  }
  assert.equal(
    typeof mod.createTrail,
    'function',
    'src/render/trail.js 必须导出 createTrail(options)',
  );
  return mod.createTrail;
}

export async function makeTrail() {
  const createTrail = await loadCreateTrail();
  return createTrail();
}

// 构造一个最小的 sim 快照：状态机只读 stepCount 与 player 位置。
export function snapAt(stepCount, position = { x: 0, y: 0, z: 0 }) {
  return { stepCount, player: { ...position } };
}

export const JUMP = Object.freeze([{ type: 'jump' }]);
export const LAND = Object.freeze([{ type: 'land' }]);

// 形状校验：把“接口缺失”与“行为错误”区分开，失败信息更可读。
export function assertTrailState(state, label) {
  assert.ok(state && typeof state === 'object', `${label}: update() 应返回对象`);
  assert.equal(typeof state.active, 'boolean', `${label}: update().active 应为布尔`);
  assert.equal(typeof state.count, 'number', `${label}: update().count 应为数字`);
}

export function assertStats(stats, label) {
  assert.ok(stats && typeof stats === 'object', `${label}: stats() 应返回对象`);
  for (const key of ['poolSize', 'allocated', 'live']) {
    assert.equal(typeof stats[key], 'number', `${label}: stats().${key} 应为数字`);
  }
}
