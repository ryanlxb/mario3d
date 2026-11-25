// 卡 #44：跳跃拖尾残影的纯状态机。
//
// 不依赖 three / DOM / 墙钟，只由固定 120Hz 模拟 tick 驱动，因此可以在 Node
// 里直接验收（A1–A3）。three.js 侧的投影在 ./trail-view.js。
//
// 接口按 specs/44/acceptance/helpers.mjs 的验收契约（specs/44/spec.md C1）：
//   createTrail(options?) -> { update(snap, events), ghosts(), stats(), reset() }

const SIM_HZ = 120;
const MS_PER_TICK = 1000 / SIM_HZ;

// 起跳后每 5 tick（≈41.7ms）一张，最多 4 张（spec Q4 / C4）。
const DEFAULT_MAX_GHOSTS = 4;
const MAX_GHOSTS_CEILING = 4; // C3：同一时刻最多 4 张
const DEFAULT_SPAWN_EVERY_TICKS = 5;

// 实例池上限 8（spec 目标 5）；实际同时最多 4 张，池子留出余量。
// 视图层按同一上限准备槽位（src/render/trail-view.js），两处必须一致。
export const TRAIL_POOL_LIMIT = 8;
const DEFAULT_CLEAR_WITHIN_MS = 300;

// 第 1 张最不透明，之后按出生顺序线性递减（A2）。
const FIRST_OPACITY = 0.6;
const OPACITY_STEP = 0.12;

// 与 character.js 的 FACING_DEADZONE 同值：低于它视作没有朝向可快照。
const FACING_DEADZONE = 0.1;

export function createTrail(options = {}) {
  const maxGhosts = Math.min(
    options.maxGhosts ?? DEFAULT_MAX_GHOSTS,
    MAX_GHOSTS_CEILING,
  );
  const spawnEveryTicks = options.spawnEveryTicks ?? DEFAULT_SPAWN_EVERY_TICKS;
  const poolLimit = options.poolLimit ?? TRAIL_POOL_LIMIT;
  const clearTicks = Math.ceil(
    (options.clearWithinMs ?? DEFAULT_CLEAR_WITHIN_MS) / MS_PER_TICK,
  );

  let lastTick = null;
  let jumping = false;
  let jumpStartTick = null;
  let spawnOrdinal = 0;
  let landedTick = null;
  const ghosts = [];
  let poolSize = 0;
  let allocated = 0;

  function clearGhosts() {
    ghosts.length = 0;
  }

  function reset() {
    clearGhosts();
    lastTick = null;
    jumping = false;
    jumpStartTick = null;
    spawnOrdinal = 0;
    landedTick = null;
    poolSize = 0;
    allocated = 0;
  }

  // C3：新跳跃开始时清掉上一次残留，保证同时可见 ≤4。
  function beginJump(tick) {
    clearGhosts();
    jumping = true;
    jumpStartTick = tick;
    spawnOrdinal = 0;
    landedTick = null;
  }

  // S6：没有起跳事件的离地（走出平台）不产生残影，因此这里只对
  // “正在跳跃”或“仍有残影”的落地生效。
  function land(tick) {
    if (!jumping && ghosts.length === 0) return;
    jumping = false;
    landedTick = tick;
  }

  function yawFrom(player) {
    if (!player) return null;
    const vx = Number.isFinite(player.vx) ? player.vx : 0;
    const vz = Number.isFinite(player.vz) ? player.vz : 0;
    if (Math.hypot(vx, vz) <= FACING_DEADZONE) return null;
    return Math.atan2(vx, vz);
  }

  function acquireSlot() {
    const used = new Set(ghosts.map((ghost) => ghost.slot));
    for (let slot = 0; slot < poolLimit; slot += 1) {
      if (used.has(slot)) continue;
      if (slot >= poolSize) {
        poolSize = slot + 1;
        allocated += 1;
      }
      return slot;
    }
    // 池子满（理论上 maxGhosts <= poolLimit 时走不到）：复用最旧的槽位。
    return ghosts.length > 0 ? ghosts[0].slot : 0;
  }

  function spawnGhost(tick, player) {
    const ordinal = spawnOrdinal;
    spawnOrdinal += 1;
    ghosts.push({
      tick,
      slot: acquireSlot(),
      // 第 1 张最不透明，第 4 张最淡。
      opacity: FIRST_OPACITY - ordinal * OPACITY_STEP,
      yaw: yawFrom(player),
      position: {
        x: player ? player.x : 0,
        y: player ? player.y : 0,
        z: player ? player.z : 0,
      },
    });
  }

  function update(snap, events = []) {
    const tick = snap && Number.isFinite(snap.stepCount)
      ? snap.stepCount
      : (lastTick === null ? 0 : lastTick + 1);

    // stepCount 回退 = 重开：丢掉上一局残影；池计数保留以便复用。
    if (lastTick !== null && tick < lastTick) {
      clearGhosts();
      jumping = false;
      jumpStartTick = null;
      spawnOrdinal = 0;
      landedTick = null;
    }
    lastTick = tick;

    // 事件顺序即模拟内的发生顺序（jump 与 land 不会同 tick 成对出现）。
    for (const event of events) {
      if (!event) continue;
      if (event.type === 'jump') beginJump(tick);
      else if (event.type === 'land') land(tick);
    }

    // 生成由 tick 驱动：一帧跨多个固定步时在这里补齐（S5，帧率无关）。
    if (jumping && jumpStartTick !== null) {
      const elapsed = tick - jumpStartTick;
      while (
        spawnOrdinal < maxGhosts
        && (spawnOrdinal + 1) * spawnEveryTicks <= elapsed
      ) {
        const spawnTick = jumpStartTick + (spawnOrdinal + 1) * spawnEveryTicks;
        spawnGhost(spawnTick, snap && snap.player);
      }
    }

    // 落地后 300ms（36 tick）内全部消失（A2）。
    if (landedTick !== null && tick - landedTick >= clearTicks) {
      clearGhosts();
      landedTick = null;
    }

    return { active: jumping || ghosts.length > 0, count: ghosts.length };
  }

  return {
    update,
    // 按生成顺序（最旧在前）返回快照副本。
    ghosts: () => ghosts.map((ghost) => ({
      ...ghost,
      position: { ...ghost.position },
    })),
    stats: () => ({ poolSize, allocated, live: ghosts.length }),
    reset,
  };
}
