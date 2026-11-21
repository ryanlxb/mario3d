# ADR 0003：相机相对输入（屏幕相对 WASD → 世界轴移动向量）

- 状态：accepted
- 日期：2026-11-21
- 被取代：无
- 卡片：A1（架构，#35）；实现 D1（#36）；验证 V1（#37）
- Epic：`specs/34/cards.json`（A1=35、D1=36、V1=37）
- supersedes：无。**增补** `docs/contracts/v2-sim-contract.md` §3.1 的可选字段
  `moveX` / `moveZ`；旧字段 `left/right/forward/back` 的语义**一字不改**。
- 配套契约：`docs/contracts/v3-camera-relative-input.md`（新增，唯一权威）
- 配套证据（D1 落地后）：`src/input/relative.js`、`tests/unit/input-relative.test.js`、
  `tests/unit/contract.test.js`（新增字段断言）、`report.json`

---

## 1. 现状（以代码为准，先纠正一处说法）

| 事实 | 位置 | 说明 |
|---|---|---|
| `Input` 是**世界轴**布尔量 | `docs/contracts/v2-sim-contract.md` §3.1；`src/input/keys.js:22-42` | `left/right` → 世界 `x`，`forward/back` → 世界 `z`。`↑/w` 永远是 `+z`，与相机朝向无关 |
| `Input` 由锁存器每渲染帧产出 | `src/input/keys.js:44-78`；`src/main.js:196-197` | 一个渲染帧 `consume()` 一次，直接送 `step(world, input, dt)` |
| 相机 `yaw` 跟随**水平速度方向** | `src/render/camera.js:317-324` | `desiredYaw = atan2(p.vx, p.vz)`；速度 ≥ `AIM_SPEED_DEADZONE`(0.5 m/s) 才更新，指数阻尼 6/s，限速 5.24 rad/s，死区 0.05 rad |
| `world.facing` 只是左右符号 | `src/sim/index.js:265` | `vx !== 0` 时取 `±1`；**不是**相机 yaw 的来源。角色模型朝 `atan2(vx,vz)`（`src/render/character.js:163`） |
| `sim` 不得读相机 | 契约 §1；`tests/unit/guards.test.js` | `src/sim/**` 禁止 `three` / DOM / 随机 / 时间；`src/input/**` 禁止导入 `sim`、`three` |
| 唯一能同时看到相机与 sim 的地方 | 契约 §1「main | 全部」 | `src/main.js` 是唯一合法组合点 |
| 相机 yaw 变化点 | `src/render/camera.js` | ①每 substep 速度 ≥0.5 m/s 时向 `atan2(vx,vz)` 收敛；②传送（出生/重开/重生/位移 >4 m）只 snap 位置，**yaw 不重置**；③`yaw` 初值 `π/2`（面向 +x）。本 ADR 不新增触发点 |

**由此产生的缺陷（不是手感偏好，是可复现的错误）**：

1. 相机初始 yaw = `π/2`，画面朝 `+x`；按 `W` 走 `+x`，相机仍在角色背后。
2. 玩家改按 `D`（世界 `+z`）：角色向画面**右方**走，相机 yaw 从 `π/2` 转到 `0`（`atan2(0,+vz)`）。
3. 此时画面朝 `+z`，但 `W` 仍然映射世界 `+x`——在屏幕上是**左**。
   「前」随相机漂移，玩家必须在大脑里维护一个隐式世界坐标系。

---

## 2. 约束（不可协商）

- **NFR-D1 单向依赖**：`sim` 永远不能读相机。输入变换必须发生在 `sim` 之外，
  且 `src/input/**` 仍保持「不导入 `sim`、不导入 `three`」。
- **NFR-D2 v1 验收全绿**：`specs/1/acceptance/**` 只读，且必须继续通过；它们直接以
  世界轴布尔量驱动 `sim`，不得被改动或绕过。
- **NFR-D3 帧率无关**：30/144 Hz 同脚本的轨迹差必须有界且可断言（沿用相机 A10 的 0.15 m 量级）。
- **NFR-D4 确定性/可测性**：变换是纯数学，可在 Node 无 WebGL 下逐值断言；不得引入随机与时间。
- **NFR-D5 无新依赖、无网络**：只允许纯 JS 算术；离线可运行。
- **NFR-D6 可回滚**：不改 `Input` 旧语义，出错时 `main.js` 一处开关即可退回世界轴输入。

---

## 3. 备选与代价

| 方案 | 做法 | 代价 | 结论 |
|---|---|---|---|
| **A. 维持现状（世界轴输入）** | 不改 | 屏幕「前」随相机漂移（§1 复现步骤）；玩家需心算世界坐标系；跨方向连招不可预测 | 否决：正是本卡要修的缺陷 |
| **B. 8 向吸附适配器（`sim` 不动）** | 输入层把旋转后的方向吸附到最近的世界轴组合，仍输出 4 个布尔量 | 相机 yaw 通常不在 0/45/90°，按 `W` 会**偏 22.5°–45°**；方向在吸附边界跳变；无法表达屏幕正前。等于把误差从「随相机漂移」换成「固定角度误差」 | 否决：不可接受的可见偏差，且不可用数值断言「正前」 |
| **C. `Input` 携带相机 `yaw`，`sim` 内部旋转** | `Input.yaw` + 布尔轴，`sim` 每 tick 旋转 | `sim` 的输入变成「视角量」，轨迹不再只由世界量决定；`sim` 记录/回放与 bot 脚本需要模拟相机；契约 §1 的精神（sim 只吃世界量）被破坏；同一世界输入在相机不同朝向时轨迹不同，回归定位变难 | 否决：污染模拟层的确定性叙事 |
| **D. 输入层适配器 + `Input` 增补世界移动向量（本决策）** | 新增纯函数模块 `src/input/relative.js`，`main.js` 用上一帧相机 `yaw` 把屏幕轴旋转成世界向量 `moveX/moveZ`；`sim` 新增一条**可选**的向量输入通路，旧布尔通路逐位保留 | 需要一次 `sim` 小改（仅输入→速度那一段）；需要契约增补；旧布尔路径的对角速度（8.49 m/s）与新向量路径（6 m/s）语义不同，必须显式声明 | **采用** |

D 被选中的关键理由：旋转结果必须是**连续方向**，而 `sim` 的 4 个布尔量只有 8 个方向，
B 在数学上就无法表达。把「世界向量」作为 `Input` 的增补字段，既让 `sim` 只接触世界量
（满足 NFR-D1），又保留旧布尔量（满足 NFR-D2/D6）。

---

## 4. 决策

### 4.1 变换发生在哪里

```
键盘 → createInputLatch()（现有，不动） → RawAxes
     → createInputFrame()（新增，src/input/relative.js，纯数学）
         参考系 yaw = 上一渲染帧的 follow.state().yaw
     → Input { moveX, moveZ, jump, restart }（世界轴单位向量）
     → step(world, input, dt)（sim 只读世界量）
```

- `src/input/relative.js` **不导入任何模块**（不导入 `sim`、`three`、DOM），可在 Node 直接单测。
- `src/main.js` 是唯一提供 `cameraYaw` 的地方（契约 §1 已授权）。
- `sim` 不新增任何对相机的感知；`guards.test.js` 不变且必须继续通过。

### 4.2 精确规则（权威定义见 `docs/contracts/v3-camera-relative-input.md`）

记相机 yaw 为 `y`（弧度），世界轴：

- 前向 `f(y) = (sin y, cos y)`（与 `camera.js:205-206` 完全一致）
- 右向 `r(y) = (-cos y, sin y) = f × up`，`up = (0,1,0)`

原始轴 `ax = right - left`，`az = forward - back`（各取 `-1/0/1`）。

**锁存（latch）规则——这是消除「绕圈」反馈环的核心**：

1. 只有当 `(ax, az)` 相对上一帧**发生变化**（按下沿/换键/全松）时，才重新取参考系：
   `refYaw = cameraYaw`（上一渲染帧的相机 yaw），并计算
   `v = normalize(ax·f(refYaw) + az·r(refYaw))`，写入 `moveX/moveZ`。
2. `(ax, az)` 不变时，`moveX/moveZ` **保持不变**，即使相机 yaw 正在收敛。
3. `(ax, az) = (0,0)` 时输出 `moveX = moveZ = 0`，且不改变 `refYaw`。
4. 全松后再次按键一定重新取参考系（不跨「松开」复用上一次的 `refYaw`）。
5. `jump` / `restart` 原样透传，不参与锁存。

为什么必须锁存：相机 yaw 跟随速度方向。若每帧都用「当前 yaw」重算，按 `A`
得到「左」，速度朝左，相机追到左，下一帧「左」又转 90°——角色会不停画圆。
锁存后，固定的按键组合产生**固定世界方向**的直线运动，相机只是平滑追到背后，
收敛完就静止。这也正好符合无鼠标视角的项目前提下玩家对「转向一次、然后直走」的预期。

### 4.3 `sim` 的输入通路

`fixedTick` 中「输入 → 水平速度」一段（`src/sim/index.js:192-193, 260-265`）改为：

- 若 `moveX`、`moveZ` 都是有限数：目标速度 = `(moveX, moveZ) · MOVE_SPEED`，
  若 `hypot(moveX,moveZ) > 1` 先整体缩放到 1（`|dir| ≤ 1` 硬保证）；两轴仍用
  现有的 `accelAxis`（同一加速度/减速度率）。
- 否则**完全回落到**现有布尔通路，代码路径与 v1 逐位一致（含对角 8.49 m/s 的旧语义）。
- `world.facing` 判定（`vx !== 0 → sign`）与其余 tick 顺序**不变**。

### 4.4 相机 yaw 何时变化（本 ADR 明确回答，不新增规则）

| 触发 | 是否改变 yaw |
|---|---|
| 每 substep 水平速度 ≥ 0.5 m/s | 是，向 `atan2(vx,vz)` 指数收敛（6/s，限速 5.24 rad/s，死区 0.05 rad） |
| 水平速度 < 0.5 m/s（静止/微动） | 否，保持当前 yaw |
| 出生 / 重开 / 重生 / 位移 > 4 m 的 snap | 否；只 snap 相机位置，yaw 沿用当前值 |
| 按下/松开任意移动键 | **不直接改变**；只改变输入锁存，间接经速度影响 yaw |
| 鼠标/键盘视角控制 | 不存在（`specs/12/spec.md` 非目标），本 ADR 不引入 |
| 输入参考系 `refYaw` | 仅在 `(ax,az)` 边沿变化时取一次，随后冻结 |

---

## 5. 契约改动

| 文件 | 改动 | 状态 |
|---|---|---|
| `docs/contracts/v2-sim-contract.md` §3.1 | `Input` 增补可选字段 `moveX?/moveZ?`（世界轴，可为单位向量）；旧字段语义不变；声明两者同时存在时的优先级与 `|dir|≤1` 钳制 | 本 ADR 增补，旧语义 supersede：无 |
| `docs/contracts/v3-camera-relative-input.md` | **新增**：适配器 API、精确公式、边沿/锁存状态机、测试向量、不变式 | 新增，唯一权威 |
| `docs/contracts/v2-sim-contract.md` §3.5（新增小节） | 指向 v3 适配器契约；声明时间线 harness **不**经适配器 | 本 ADR 增补 |
| `docs/contracts/v2-sim-contract.md` §11 时间线/ bot | 明确 `stepTimeline()` 继续用世界轴布尔量（否则 bot 会依赖相机，破坏确定性） | 本 ADR 声明，不改代码 |
| `tests/unit/guards.test.js` | 不新增规则；D1 需补一条：`src/input/relative.js` 不得出现任何 `import` | D1 |

**不做的事**：不改 `src/render/camera.js` 的任何参数或规则；不改相机验收
（`tests/unit/camera.test.js` 应逐条保持通过）；不改 `specs/1/acceptance/**`、
`specs/12/acceptance/**`。

---

## 6. 爆炸半径与迁移

| 文件 | 改动性质 | 负责人 |
|---|---|---|
| `src/input/relative.js` | 新增（约 80 行，纯函数 + 状态） | D1 (#36) |
| `src/main.js:196-197` | `latch.consume()` 后插入 `frame.update(raw, follow.state().yaw)`；`INPUT_MODE` 单一常量控制开关 | D1 |
| `src/sim/index.js:192-193, 260-265` | 仅「输入 → 水平速度」一段新增向量分支，旧分支不动 | D1 |
| `docs/contracts/v2-sim-contract.md` | §3.1 字段、§3.5 指针、§11 声明 | A1（本卡） |
| `docs/contracts/v3-camera-relative-input.md` | 新增 | A1（本卡） |
| 单测 `tests/unit/input-relative.test.js`、`tests/unit/contract.test.js` | 新增用例 | D1 |
| 验收 `tests/unit/relative-input-acceptance.test.js`（CR-*） | 新增 | V1 (#37) |

**迁移顺序**（必须按此顺序，任一步红则停）：

1. 契约落地（本卡完成）→ 2. `sim` 增补向量通路 + 回归 `make test`（a1–a6 必须全绿，
   旧布尔路径逐位不变）→ 3. 适配器 + 单测 → 4. `main.js` 接线（开关默认开）→
   5. 浏览器 e2e 与 30/144 Hz 判据。

**回滚**：`INPUT_MODE = 'world-axis'` 时 `main.js` 直接 `step(world, raw, dt)`，
`sim` 走旧分支，行为与 v2 完全一致。无需改契约、无需回滚数据。

---

## 7. 可执行验收判据（V1 据此写测试，不得弱化）

单位为米/弧度；所有数值断言用 `Math.abs(a-b) <= tol`。

| ID | 判据 | 阈值 |
|---|---|---|
| **CR-01** | 适配器测试向量：`yaw=π/2` 时 `W→(1,0)`、`D→(0,1)`、`S→(-1,0)`、`A→(0,-1)`；`yaw=0` 时 `W→(0,1)`、`D→(-1,0)`；`yaw=π/4` 时 `W→(0.7071,0.7071)` | 每分量 `1e-9` |
| **CR-02** | 锁存：按住 `W` 不变，外部把相机 yaw 连续改变 1 rad，`moveX/moveZ` 漂移 | `≤ 1e-12` |
| **CR-03** | 重取参考：从 `W` 切到 `W+D`，输出 == `rotate((1,1)/√2, 切换帧的 cameraYaw)` | `1e-9` |
| **CR-04** | 全松：`moveX == 0 && moveZ == 0`，且两字段存在（不是 `undefined`） | 精确 |
| **CR-05** | 旧路径零回归：`specs/1/acceptance/**` 全绿；同一布尔输入序列在改动前后轨迹逐 tick 相同 | 逐位 |
| **CR-06** | 向量路径：`moveX=1` 达到 `MOVE_SPEED` 的 tick 数与旧 `right=true` 相同；`move=(0.7071,0.7071)` 稳态速度 | `|v|-6| ≤ 1e-6`，且**永不** 8.49 |
| **CR-07** | 钳制：`move=(3,4)` 时稳态速度 | `≤ 6 + 1e-9` |
| **CR-08** | 浏览器/Node 组合场景：相机 settle 于 `yaw=π/2`，按 `D` 0.3 s → `Δz > 0.3·Δs` 且 `|Δx| < 0.05·Δs`；随后相机 yaw 收敛到 0（误差 ≤ 0.15 rad）；松手再按 `W` → `Δz>0`、`|Δx|` 小 | 如左 |
| **CR-09** | 30/144 Hz：每次换向之前留 ≥300 ms 静止（相机 settle），2 s 脚本终点差 | `≤ 0.15 m` |
| **CR-10** | 回滚开关：`INPUT_MODE='world-axis'` 下 `snapshot` 与 v2 基线相同 | 逐字段 |
| **CR-11** | 重生/重开：`restart` 后输入锁存状态可重放；`latch.clear()` 后 `moveX/moveZ` 归零，无「卡住直走」 | 精确 |

---

## 8. 风险与需要灰度验证的假设

| # | 风险/假设 | 影响 | 验证方式 | 若不成立 |
|---|---|---|---|---|
| R-1 | 按 `S`（纯后退）会让相机 180° 转身（5.24 rad/s → ~0.6 s），玩家可能觉得被「甩」 | 手感 | 浏览器人工冒烟 + CR-08 扩展 | 新 ADR 引入「后退时不转相机」分支；本卡不做 |
| R-2 | 边沿帧的参考 yaw 受帧率影响（一帧最大 ~0.17 rad@30 Hz） | 30/144 轨迹差 | CR-09 | 收紧到仅在速度 <0.5 m/s 时接受换向（需新契约） |
| R-3 | 对角速度由 8.49 降到 6，玩家感知「斜跑变慢」 | 手感 | 人工冒烟 | 属预期修正；若否决，只能在适配器不归一化并放开 `|dir|≤1`，会重新引入超额速度 |
| R-4 | 相机 yaw 收敛期间按键，玩家看到的方向与松开时不同 | 手感 | 人工冒烟 | 可在按键时冻结相机 yaw（需新契约，破坏 A3/A4 相机验收，不建议） |
| R-5 | `moveX/moveZ` 进入快照/回放后 bot 依赖相机 | 确定性 | 契约 §11 已禁止 `stepTimeline` 使用适配器 | 不得把适配器接入 bot 管线 |

---

## 9. 后果

**变容易**

- 屏幕「前」恒定：`W` 永远朝向当前画面正前，玩家不再需要维护隐式世界坐标系。
- 变换是纯函数、纯状态，Node 可逐值断言；`sim` 仍只接触世界量，`guards.test.js` 不变。
- 一条 `INPUT_MODE` 常量即可回滚，回滚不涉及数据与契约回退。

**变难**

- `Input` 多出两个字段，契约 §3.1 与 §11 的边界必须在文档与测试里保持同步（DRY 风险点）。
- 旧布尔路径与新向量路径的对角速度语义不同，必须在契约中显式声明，否则会被当成 bug。
- 输入方向首次与渲染层状态（相机 yaw）耦合，帧率无关系从「sim 内部」扩展到「帧边沿」，
  只能靠 CR-09 的容差保证，不能靠构造保证。

### 5.1 v1 A7 测试修订（2026-11-21）

`specs/1/acceptance/browser_check.py` 原断言“按 d 后 `player.x` 变化”，比
`specs/1/spec.md` A7 原文“按键后位置改变”更严，写死了世界轴语义；相机相对输入下
按 d 是横向（世界 z）移动，会误报。按 Tier 1 以 spec 原文为准，改为断言水平位移
模长 > 0.05 m，并重冻 `MANIFEST.sha256`。方向语义由本卡新增回归与
`docs/design/controls-v2.md` 覆盖。
