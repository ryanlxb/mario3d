# 契约：v3 相机相对输入适配器

- 状态：frozen（v3，ADR 0003）
- 日期：2026-11-21
- 卡片：A1（#35，本契约作者）；实现 D1（#36）；验收 V1（#37）
- 权威性：本文件 + ADR 0003 定义「屏幕相对 WASD → 世界移动向量」的唯一契约。
  与实现冲突即缺陷；修改需新 ADR 并注明 supersedes。
- 上游：`docs/contracts/v2-sim-contract.md` §1（模块边界）、§3.1（`Input`）、§11（时间线）。
- 兼容承诺：本契约**不改变** v2 的 `left/right/forward/back` 语义；
  `docs/contracts/v2-sim-contract.md` 与 `specs/1/acceptance/**` 继续全绿。

---

## 0. 术语

- **相机 yaw**：`view().camera.yaw`，弧度，与 `src/render/camera.js` §8.1 同义。
- **参考系 yaw（`refYaw`）**：本帧输入采用的相机 yaw 快照，只在轴边沿更新。
- **屏幕轴**：`W/↑` = 屏幕前，`S/↓` = 屏幕后，`D/→` = 屏幕右，`A/←` = 屏幕左。
- **世界向量**：`Input.moveX / Input.moveZ`，世界 `x/z` 分量，单位米/秒的方向（长度 ≤ 1）。

坐标系与 v2 一致：右手系，+y 向上，关卡主方向 +x。

---

## 1. 模块边界

| 模块 | 目录 | 可以导入 | 禁止 |
|---|---|---|---|
| relative input | `src/input/relative.js` | **无**（零 import） | `sim`、`three`、DOM、`Date`、`performance`、`Math.random` |
| input | `src/input/keys.js` | 无 | 同上 |
| main | `src/main.js` | 全部 | — |

- `relative.js` 只做算术与一阶状态，可在 Node 直接单测（无 WebGL、无 DOM）。
- `src/sim/**` **MUST NOT** 读取相机或本适配器；它只看到 `Input` 中的世界量。
- 强制检查（D1 补入 `tests/unit/guards.test.js`）：`src/input/relative.js` 源码中
  不出现任何 `import` / `require` / `from '`。

---

## 2. 公开 API（`src/input/relative.js`）

```ts
type RawAxes = { left: boolean; right: boolean; forward: boolean; back: boolean };

type RelativeFrame = {
  // 每渲染帧调用一次。cameraYaw 为上一渲染帧的 view().camera.yaw。
  // 返回新的 Input（含 moveX/moveZ 与透传的 jump/restart）。
  update(raw: RawAxes, cameraYaw: number, passthrough?: { jump?: boolean; restart?: boolean }): Input;

  // 只读，供测试与调试：当前锁存的轴与参考系。
  state(): { refYaw: number; ax: number; az: number; latched: boolean };

  // 清空锁存（重开/重生/失焦时调用），下次 update 必重新取参考系。
  reset(): void;
};
```

- `Input` 字段由 v2 契约 §3.1 + 本契约 §3 共同定义：
  `{ moveX, moveZ, jump?, restart? }`。适配器**不**输出 `left/right/forward/back`。
- 返回对象**每次都是新对象**；`moveX/moveZ` 恒为有限数（不是 `undefined`）。

---

## 3. `Input` 增补字段（v2 §3.1 的增量）

```ts
type Input = {
  // —— v2，语义不变 ——
  left?: boolean; right?: boolean; forward?: boolean; back?: boolean;
  jump?: boolean; restart?: boolean;
  // —— v3 增补 ——
  moveX?: number;  // 世界 x 方向的期望移动，单位向量分量，|move| ≤ 1
  moveZ?: number;  // 世界 z 方向的期望移动
}
```

**优先级（sim 侧，MUST）**：

1. `moveX`、`moveZ` 都是有限数 → 走**向量通路**；忽略 `left/right/forward/back`。
2. 否则 → 走 **v2 布尔通路**，行为与 v2 逐位一致。
3. `jump` / `restart` 两条通路都照常生效。
4. 向量通路中若 `hypot(moveX, moveZ) > 1`，先整体缩放至 1（`sim` 侧的硬保证，
   不只依赖适配器）。
5. 向量通路的目标速度 = `(moveX·MOVE_SPEED, moveZ·MOVE_SPEED)`，两轴使用与布尔通路
   相同的 `accelAxis` 加速度/减速度率；**不做**「斜向超额加速」。

---

## 4. 变换公式

记 `y = refYaw`：

```
f(y) = ( sin y,  cos y)      // 屏幕前 → 世界
r(y) = (-cos y,  sin y)      // 屏幕右 → 世界；r = f × up
ax = right ? 1 : 0  -  (left  ? 1 : 0)
az = forward ? 1 : 0 - (back ? 1 : 0)
d  = ax · r(y) + az · f(y)                 // 世界方向，未归一化
v  = |d| > 0 ? d / |d| : (0, 0)
```

`f(y)` 与 `src/render/camera.js:205-206` 同式，保证「前」与相机视线水平投影同向。

**不做** 8 向吸附：任意 `y` 都输出连续方向。这是本方案相对「吸附到世界轴」的
唯一理由，见 ADR 0003 §3 方案 B。

---

## 5. 锁存状态机（MUST，逐条可测）

状态：`refYaw: number`、`ax: number`、`az: number`、`latched: boolean`。

| 事件 | 条件 | 动作 |
|---|---|---|
| 初始化 | 首次 `update` | `latched=false`；按「轴变化」处理 |
| 轴变化 | `(ax,az) ≠ (上一帧 ax, az)` | `refYaw = cameraYaw`；重算 `v`；`latched = (ax,az) ≠ (0,0)` |
| 轴不变 | `(ax,az) == 上一帧` 且 `≠ (0,0)` | **保持** `refYaw` 与上一次的 `moveX/moveZ`；与 `cameraYaw` 无关 |
| 全松 | `(ax,az) == (0,0)` | 输出 `moveX = moveZ = 0`；`latched = false`；`refYaw` 保持但下次按键必重取 |
| `reset()` | 显式调用 | 清空 `refYaw/ax/az`，`latched=false`；下一次 `update` 视为轴变化 |
| 全松 → 再次按下 | `(ax,az)` 从 `(0,0)` 变为非零 | 必定重取 `refYaw = cameraYaw` |

说明（非规范性）：锁存是为了打破「相机跟随速度 → 输入参考系随速度转动 → 平移方向
随之前转」的正反馈；按键组合不变时，世界移动方向必须恒定，否则角色会绕圈。

`cameraYaw` 为 `NaN` / 非有限数时：**MUST** 沿用上一次有效的 `refYaw`；若无有效值则
`moveX = moveZ = 0`（不得把 `NaN` 写入 `Input`）。

---

## 6. 测试向量（V1 与 D1 共用，容差 1e-9）

| # | `refYaw` | 按键 | 期望 `(moveX, moveZ)` |
|---|---|---|---|
| T1 | `π/2` | W | `(1, 0)` |
| T2 | `π/2` | D | `(0, 1)` |
| T3 | `π/2` | S | `(-1, 0)` |
| T4 | `π/2` | A | `(0, -1)` |
| T5 | `0` | W | `(0, 1)` |
| T6 | `0` | D | `(-1, 0)` |
| T7 | `π/4` | W | `(0.7071067811865476, 0.7071067811865476)` |
| T8 | `π/4` | W+D | `(0, 1)` |
| T9 | 任意 | W+A（`ax=-1, az=1`） | 长度 1，方向 = `f - r` 归一化 |
| T10 | 任意 | 无键 | `(0, 0)`，且字段为数字 |
| T11 | `NaN` | W（无历史） | `(0, 0)` |
| T12 | 任意 | W 保持 30 帧，每帧 `refYaw` 变化 0.03 | 输出漂移 ≤ 1e-12 |

---

## 7. `main.js` 接线契约

```js
const raw = latch.consume();
const input = INPUT_MODE === 'camera-relative'
  ? relative.update(raw, follow.state().yaw, { jump: raw.jump, restart: raw.restart })
  : raw;                       // 'world-axis'：v2 原样
step(world, input, dt);
```

- `INPUT_MODE` 是 `src/main.js` 顶部的单一常量（字符串），不是散落的布尔开关。
- 参考系用的是**上一渲染帧**的 `follow.state().yaw`（`follow.update()` 在渲染阶段才推进），
  因此变换发生在 `step()` 之前、不引入回环。
- 任何重开/重生/窗口失焦事件调用 `relative.reset()`。
- **MUST NOT** 把 `relative` 接入 `stepTimeline()` / bot 管线（v2 §11）：时间线 harness
  继续使用世界轴布尔量，以保证确定性回归。

---

## 8. 不变式（可在测试直接断言）

1. `|(moveX, moveZ)| ∈ [0, 1]`，恒有限。
2. 轴组合不变时，连续帧的 `moveX/moveZ` 逐位相等（CR-02）。
3. 任意 `refYaw` 下 `refYaw+2π` 产生逐位相同输出（角度周期）。
4. `update` 是纯函数 + 一阶状态：同输入序列 → 同输出序列（无随机、无时间）。
5. 旧路径不受影响：`Input` 无 `moveX/moveZ` 时 `snapshot` 与 v2 基线逐字段相等。

---

## 9. 与 v2 契约的关系

- 本契约**增补** v2 §3.1 的字段，**不 supersede** 任何 v2 条款。
- v2 §11 的时间线/bot 明文继续使用布尔量；本适配器不在其管辖内。
- `docs/contracts/v2-sim-contract.md` 需增补：§3.1 字段清单、§3.5 指针到本文件、
  §11 一句「harness 不经相机相对适配器」。上述增补由 ADR 0003 授权，属 v3 范围。
