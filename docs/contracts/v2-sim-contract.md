# 契约：v2 模拟核心、输入、快照与视图

- 状态：frozen（v2，ADR 0001）
- 日期：2026-11-20
- 适用：DEV1–DEV6、TD1、TR1
- 权威性：本文件与两个 JSON Schema 是 v2 的唯一契约面；与之冲突的实现即缺陷。
  修改本文件需要新 ADR 并注明 supersedes。
- 上游：`specs/1/acceptance/**`（冻结，只读）是 v1 行为基线，**MUST** 继续全绿。

---

## 0. 术语与单位

- 单位：米（m）、秒（s）、弧度（rad）。右手系，+y 向上；关卡主方向为 `+x`。
- **tick**：固定模拟步，`FIXED_DT = 1/120 s`。
- **帧**：一次 `step()` 调用；一帧可包含 0..N 个 tick（由 `dt` 累加决定）。
- `elapsedMs`、`stepCount` 只由 tick 推进。

---

## 1. 模块边界（单向依赖）

| 模块 | 目录 | 可以导入 | 禁止 |
|---|---|---|---|
| sim | `src/sim/**` | 仅 `src/sim/**` | `three`、DOM、`Date`、`performance`、`Math.random`、`fetch`、`console` |
| input | `src/input/**` | 无 | sim、three |
| render | `src/render/**` | `three`、snapshot 的数据形状 | 修改世界、写 sim 状态 |
| ui | `src/ui/**` | 只读 snapshot / view | sim、render 内部状态 |
| audio | `src/audio/**` | WebAudio、事件类型 | sim |
| main | `src/main.js` | 全部 | — |

**代码强制**：`tests/unit/guards.test.js`（DEV1 建）扫描 `src/sim/**` 源码，
出现 `from 'three'`、`window.`、`document.`、`Date.now`、`performance.now`、
`Math.random` 即失败。这是硬门禁，不靠评审。

---

## 2. 公开 API（`src/sim/index.js`）

```js
createWorld(level: Level) -> World
step(world: World, input: Input, dtSeconds: number) -> void
snapshot(world: World) -> WorldSnapshot        // 纯读；返回新对象；不含事件
drainEvents(world: World) -> SimEvent[]        // 清空事件队列，返回副本
```

### 2.1 `createWorld(level)`

- 不修改 `level` 入参（内部深拷贝/归一化）。
- 非法关卡抛 `LevelError`（见 §7.3）。
- 初始快照：`player` 位于 `level.spawn`、速度全 0、`state='running'`、`respawns=0`、
  `elapsedMs=0`、`stepCount=0`、`coins=0`、`health=MAX_HEALTH`、`checkpointIndex=-1`。
- 世界内**不得**存在除 `accumulator`/`respawnTimer` 之外的时间相关字段。

### 2.2 `step(world, input, dtSeconds)`

顺序（不可重排）：

1. `dt` 清洗：
   - `!Number.isFinite(dt) || dt <= 0` → `dt = FIXED_DT`（v1 行为，保持兼容）。
   - 否则 `dt = Math.min(dt, MAX_FRAME_DT)`，`MAX_FRAME_DT = 0.1`（12 tick）。
   - **MUST NOT** 把 `0 < dt < FIXED_DT` 抬到 `FIXED_DT`：144 Hz 每帧都多推进
     时间会让 A4（30/144 Hz 位置差 ≤ 0.05 m）必然失败。
2. 处理 `input.restart`（§3.4）→ 若生效，本帧结束（不推进时间）。
3. 按下沿：`jumpPressed = !!input.jump && !prevJump`；`prevJump = !!input.jump`；
   若 `jumpPressed` 则把跳跃缓冲置为 `JUMP_BUFFER_TICKS`。
4. `state === 'won' || 'gameover'` → 返回（时间冻结；步骤 3 的状态已更新）。
5. `state === 'respawning'` → `respawnTimer += dt`；清空跳跃缓冲；当
   `respawnTimer >= RESPAWN_DELAY` 时执行检查点重生（§5.1）。返回。
   （按秒累加，与 v1 一致；`1/120` 驱动时恰好第 60 次调用完成。）
6. 运行态：`accumulator += dt`；当 `accumulator >= FIXED_DT` 且 `tickGuard < 24` 时
   反复执行 `fixedTick`，每个 tick 后按 §4 的顺序做状态判定，必要时中断。
7. `accumulator` 保留余数跨帧累积，不做取整；`tickGuard` 只防死循环，正常
   `dt ≤ 0.1` 时最多 12 tick，永不触发。

因此 144 Hz 帧（≈6.9 ms）允许 0 tick，30 Hz 帧最多 4 tick。

### 2.3 `snapshot(world)`

结构见 `docs/contracts/v2-snapshot.schema.json`（字段清单以 schema 为准，本节为摘要）。

- 是 v1 `WorldSnapshot` 的**超集**：v1 字段名、类型、含义不变。
- `state ∈ {running, respawning, won, gameover}`；前三个与 v1 完全一致。
- 新增字段：`health`、`coins`、`checkpointIndex`、`invulnerableMs`、`hangTimeMs`、
  `jumpBufferMs`、`facing`、`grounded`、`goal`、`levelId`、`eventsDropped`。
- 仅含 JSON 可序列化值；不引用世界内部对象；连续调用结果相等（无副作用）。

### 2.4 `drainEvents(world)`

- 返回自上次 drain 以来的事件（按发生顺序），并清空队列。
- 事件类型见 §6.3；队列上限 `MAX_EVENTS = 256`，溢出时丢最旧并
  `eventsDropped += 1`（snapshot 可读）。
- 渲染层每帧调用一次；测试可直接调用断言事件序列。

---

## 3. 输入契约

### 3.1 `Input`

```ts
type Input = {
  left?: boolean; right?: boolean; forward?: boolean; back?: boolean;
  jump?: boolean; restart?: boolean;
}
```

缺省字段等价 `false`；未知字段忽略。

### 3.2 原始输入锁存（`src/input/keys.js`）

- 键盘映射沿用 v1：`←/a`、`→/d`、`↑/w`、`↓/s`、`Space`、`r`（大小写不敏感）。
- 新增导出 `createInputLatch()`：
  - `press(key)` / `release(key)`：记录当前按下的键；
  - `consume(): Input`：返回本帧输入；自上次 `consume` 以来只要出现过按下沿，
    `jump` / `restart` 就在本次 `consume` 中为 `true`，即使期间已 release。
- 语义要求：keydown 与 keyup 之间没有任何 `step()` 调用时，下一次 `consume()`
  仍必须报告该键按下（**短按不丢**）。这是 NFR-3 的代码保证。
- 方向键同时按下时 `left` 与 `right` 均为 `true`；抵消由 sim 负责。

### 3.3 跳跃与可变跳高

- 起跳条件：跳跃缓冲 > 0 且 `coyoteTicks > 0`（着地中或离地未超过土狼时间）。
- 起跳：`vy = JUMP_SPEED`；消耗缓冲；`grounded = false`；发射 `jump`。
- 可变跳高：起跳 tick 之后，先施加本 tick 重力；若本 tick `input.jump === false`
  且 `vy > MIN_JUMP_CUT_SPEED`，则 `vy = MIN_JUMP_CUT_SPEED`（松开即截断上升，
  不会让下落更快）。不实现二段跳。
- 空中按跳只写缓冲，不产生向上速度（v1 A5 约束）。
- 土狼时间只在「刚离开平台且未起跳」时倒计时；起跳或落地后清零。

**硬不变式（优先于任何手感偏好）**：可变跳高的实现必须让
`specs/1/acceptance/a4_frame_independence.test.js`（30/144 Hz 同输入 2 s 位置差
≤ 0.05 m）保持通过。若 DEV1 的连续截断实现实测导致 A4 失败，**不得**改验收；
改用 tick 量化阈值实现（键按住 ≥ `JUMP_HOLD_FULL_TICKS` 个 tick 即满跳，提前松开
则截断），并把该偏离记录到 `report.json` 与 ADR 0001 风险表。

### 3.4 重开（`restart`）

- 任意状态（含 `won`/`gameover`）按 `restart`：位置回 `level.spawn`、速度 0、
  `respawns=0`、`elapsedMs=0`、`stepCount=0`、`coins=0`、`health=MAX_HEALTH`、
  `checkpointIndex=-1`、事件队列清空、`state='running'`。
- 重开后快照与 `createWorld(level)` 快照逐字段相等（v1 A6 语义扩展到 v2 字段）。

---

## 4. 状态机与 tick 内判定顺序

态：`running`、`respawning`、`won`、`gameover`。

每个 `fixedTick` 的判定顺序固定为：

1. 输入 → 水平速度、跳跃（§3.3）
2. 竖直/水平碰撞（扫掠，不穿透）
3. 金币拾取
4. 敌人碰撞（踩踏/受伤）
5. 检查点激活
6. 坠落检查（`y < FALL_KILL_Y`）→ `respawning`，**优先于胜利**
7. 胜利检查（进入终点区域）→ `won`

穿越态规则：

| 当前 | 触发 | 下一态 | 副作用 |
|---|---|---|---|
| running | 坠落 | respawning | 速度清零、缓冲清空、`respawnTimer=0`；发 `fell` |
| running | 进入终点（水平 ≤ `goal.r` 且 `\|y-goal.y\| ≤ 1.0`） | won | `goal.reached=true`；发 `won` |
| running | 受到伤害且 `invulnerableMs == 0` | health>1 → running；health==1 → gameover | `health-=1`；`invulnerableMs=INVULN_MS`；回最近检查点；发 `hurt`（转 gameover 时再发 `gameover`） |
| respawning | `respawnTimer >= RESPAWN_DELAY` | running | 位置回检查点（无检查点 → 出生点）；`respawns += 1`；速度 0；发 `respawn` |
| won / gameover | `restart` | running | 全复位（§3.4） |

- `won` / `gameover` 期间除 `restart` 外不推进时间、不响应输入（v1 A1 语义）。
- `respawning` 期间除计时与 `restart` 外忽略输入（v1 A2 语义）。

---

## 5. 玩法规则语义

### 5.1 检查点

- 检查点 `{x, y, z, r}`：玩家中心水平距离 ≤ `r` 且竖直差 ≤ 1.5 m 时激活。
- `checkpointIndex = max(当前, 本次序号)`；重跑旧检查点不改变序号。
- 检查点重生：位置 = `{x, y + PLAYER_HALF_Y, z}`，速度 0。
- 无检查点 → 出生点，与 v1 A2 完全一致。

### 5.2 金币

- 金币 `{x, y, z, r}`：中心距离 ≤ `r` 时拾取，发 `coin`（payload 含金币索引）。
- 每个金币只拾取一次；重生**不**恢复已拾取金币；`restart` 全部恢复。
- `coins` 计数只增不减（直到 `restart`）。

### 5.3 敌人

- 敌人沿 `from`↔`to` 往返，速度 `speed`，端点掉头；不追玩家。
- 敌人移动按固定 tick 推进（确定性）。
- 玩家胶囊与敌人盒相交时：
  - 踩踏：玩家 `vy < 0` 且玩家底部 ≥ 敌人中心高度 → 敌人 `alive=false`，
    玩家 `vy = STOMP_BOUNCE`，发 `stomp`。
  - 否则：受伤（§5.4）。
- 死敌不再参与碰撞；重生/回到检查点不复活敌人（与金币一致）。

### 5.4 受伤与无敌

- `health -= 1`；`invulnerableMs = INVULN_MS`；回最近检查点，速度 0；
  `state` 保持 `running`（`health == 0` 时转 `gameover`）。
- `invulnerableMs > 0` 期间不再受伤；每 tick 减 `1000 * FIXED_DT`。

---

## 6. 手感参数与事件

### 6.1 参数表（**权威**，单一来源 `src/sim/tuning.js`）

本表即 v2 发布值。DSN2 可以在「允许范围」内提出不同数值，但必须通过本契约的修订
（新 ADR 或本文件版本号 +1）落地；实现中不得出现本表之外的魔法数。
未列出的常量（如 `MAX_FRAME_DT`、`FALL_KILL_Y`）在对应章节定义。

| 参数 | 默认 | 允许范围 | 不变式 |
|---|---|---|---|
| `FIXED_DT` | 1/120 s | 固定 | 不得改 |
| `GRAVITY` | 25 m/s² | [20, 40] | > 0 |
| `MOVE_SPEED` | 6 m/s | [4, 10] | 30/144 Hz 同输入差 ≤ 0.05 m |
| `ACCEL_GROUND` | 60 m/s² | [30, 120] | ≥ `ACCEL_AIR` |
| `ACCEL_AIR` | 36 m/s² | [10, 60] | ≤ `ACCEL_GROUND` |
| `DECEL_GROUND` | 72 m/s² | [40, 160] | 0.15 s 内停稳 |
| `JUMP_SPEED` | 9 m/s | [7, 12] | ≥ `MIN_JUMP_CUT_SPEED` |
| `MIN_JUMP_CUT_SPEED` | 3 m/s | [0, `JUMP_SPEED`] | 可变跳高生效 |
| `JUMP_HOLD_FULL_TICKS` | 6（50 ms） | [4, 12] | 仅 §3.3 回退实现使用 |
| `COYOTE_TICKS` | 12（100 ms） | [6, 24] | 整数 tick |
| `JUMP_BUFFER_TICKS` | 12（100 ms） | [6, 24] | 整数 tick |
| `PLAYER_HALF_X` | 0.4 m | 固定 | 外接 0.8 m；v1 A3 |
| `PLAYER_HALF_Y` | 0.8 m | 固定 | 总高 1.6 m；v1 A2/A3 |
| `PLAYER_HALF_Z` | 0.4 m | 固定 | 外接 0.8 m |
| `FALL_KILL_Y` | -10 m | 固定 | v1 A2 |
| `RESPAWN_DELAY` | 0.5 s | 固定 | v1 A2 |
| `STOMP_BOUNCE` | 7 m/s | [5, 10] | > 0 |
| `MAX_HEALTH` | 3 | [1, 9] | 整数 |
| `INVULN_MS` | 1500 | [500, 3000] | 受伤后可测 |
| `MAX_EVENTS` | 256 | 固定 | 队列上限（§2.4） |
| `MAX_FRAME_DT` | 0.1 s | 固定 | 帧 dt 上限（§2.2） |

由默认值推得（v1 已冻结）：最大跳高 ≈ 1.62 m、滞空 ≈ 0.72 s、满速水平跳距 ≈ 4.32 m
→ 相邻平台间隙 ≤ 3.5 m、高差 ≤ 1.2 m。

### 6.2 水平运动模型（精确公式）

```
target = (right - left) * MOVE_SPEED        // 同时按下 → 0
rate   = grounded ? (任一方向键 ? ACCEL_GROUND : DECEL_GROUND) : ACCEL_AIR
v      = moveTowards(v, target, rate * FIXED_DT)   // 不越过 target
```

- 左右同时按住时 `target = 0`，位置变化只来自残余速度的减速；1 s 内位移
  ≤ `0.01 m` 由此保证。
- 前后（z 轴）模型相同，`forward - back` 参与。
- 30/144 Hz 的差异只来自帧边界能否切分 tick；固定 tick + 余数跨帧累积消除该差异。
- 竖直方向：`vy -= GRAVITY * FIXED_DT`；落地时 `vy = 0`、`grounded = true`。

### 6.3 事件（`SimEvent`）

```ts
type SimEvent =
  | { type: 'jump' }
  | { type: 'land' }
  | { type: 'coin'; index: number }
  | { type: 'checkpoint'; index: number }
  | { type: 'stomp'; enemyId: string }
  | { type: 'hurt'; health: number }
  | { type: 'fell' }
  | { type: 'respawn'; checkpointIndex: number }
  | { type: 'won' }
  | { type: 'gameover' }
```

- 事件只在模拟侧产生；`drainEvents` 之外的任何读取都不得消费事件。
- 音效/特效只允许由事件驱动，禁止在渲染循环里比较前后快照推断事件。
- 同 tick 多个事件按§4 的判定顺序入队。

---

## 7. 关卡数据契约（`assets/levels/*.json`）

机器可读定义见 `docs/contracts/v2-level.schema.json`。示例：

```jsonc
{
  "id": "level1",
  "name": "Sky Steps",
  "spawn": { "x": 0, "y": 0.8, "z": 0 },
  "goal":  { "x": 28, "y": 0, "z": 0, "r": 1.5 },
  "platforms": [ { "x": 2, "y": -0.5, "z": 0, "w": 8, "h": 1, "d": 8 } ],
  "coins":     [ { "x": 9, "y": 1.8, "z": 0, "r": 0.6 } ],
  "enemies":   [ { "id": "e1",
                   "from": { "x": 14, "y": 1.2, "z": 0 },
                   "to":   { "x": 18, "y": 1.2, "z": 0 },
                   "speed": 1.5,
                   "half": { "x": 0.5, "y": 0.5, "z": 0.5 } } ],
  "checkpoints": [ { "x": 15, "y": 1.2, "z": 0, "r": 1.0 } ]
}
```

### 7.1 兼容规则

- `spawn`、`goal`、`platforms` 与 v1 完全相同 → 现有 `assets/levels/level1.json`
  必须仍能加载（v1 A1 的 FLAT/HIGH/WALL 内联关卡也必须仍合法）。
- `id`、`name`、`coins`、`enemies`、`checkpoints` 可选；缺省为空数组 / `'level1'`。
- `platforms[*].{w,h,d}` 是**完整尺寸**，`{x,y,z}` 是**几何中心**（与 v1 一致）。

### 7.2 数值约束

- `goal.r > 0`；`platforms[*].{w,h,d} > 0`；`checkpoints[*].r > 0`；
  `coins[*].r > 0`；`enemies[*].speed >= 0`；所有数值必须有限。
- 未知顶层/条目字段忽略（向前兼容）。

### 7.3 错误语义

| 情形 | 行为 |
|---|---|
| 浏览器加载 JSON 失败 | HUD 显示 `boot error: …`，并 `console.error` 一次（成功路径不得有 error） |
| 缺 `spawn`/`goal`/`platforms` | `createWorld` 抛 `LevelError('<字段> missing')` |
| 数值非有限 / 尺寸 ≤0 / `r ≤ 0` | 抛 `LevelError('<path> must be positive finite')` |
| 平台间隙 > 3.5 m 或高差 > 1.2 m | **不抛错**；由 `tests/unit/level-design.test.js` 断言（关卡设计门禁） |

`LevelError` 是 `Error` 子类且 `name === 'LevelError'`，供 `assert.throws` 匹配。

---

## 8. 渲染层视图契约（`window.__MARIO3D__`）

`main.js` 暴露冻结对象（v1 的 `snapshot` 语义不变，其余为新增）：

```ts
window.__MARIO3D__ = Object.freeze({
  snapshot(): WorldSnapshot,
  view(): ViewSnapshot,
  metrics(): MetricsSnapshot
})
```

### 8.1 `ViewSnapshot`

```ts
type ViewSnapshot = {
  camera: { x, y, z, yaw, fov, distance };
  character: {
    visible: boolean;
    clip: 'idle' | 'run' | 'jump' | 'fall';
    assets: { character: 'placeholder' | 'ready' | 'error' };
  };
  ui: { phase: 'title' | 'playing' | 'won' | 'gameover'; overlayVisible: boolean };
  hud: { coins: string; time: string; health: string };   // 已格式化的展示文本
  audio: { available: boolean; unlocked: boolean; muted: boolean };
}
```

- `character.clip` 由快照推导：着地且水平速度 > 0.1 → `run`；着地静止 → `idle`；
  空中 `vy > 0` → `jump`；空中 `vy ≤ 0` → `fall`。
- `ui.phase === 'title'` **不改变** `snapshot().state`（仍为 `running`）与
  `stepCount` 增长；标题层是纯视觉覆盖，首次游戏输入同时关闭它并作用于同一帧。
- v1 验收不读 `view()`，因此新增字段不构成对冻结基线的依赖。

### 8.2 `MetricsSnapshot`

```ts
type MetricsSnapshot = {
  fps: number;          // 最近 60 帧平均
  frameMsP95: number;   // 最近 60 帧 p95
  simHz: number;        // 固定 120
  drawCalls: number;    // renderer.info.render.calls
  triangles: number;    // renderer.info.render.triangles
}
```

---

## 9. 分卡实现要点（实现清单，不是新约定）

### 9.1 DEV2 相机

- 第三人称跟随；常量集中在 `src/render/camera.js` 顶部（距离、高度、阻尼、前瞻、FOV）。
- 遮挡回退：从玩家头部向期望机位发射 `THREE.Raycaster`，命中则把机位移到命中点前
  `0.25 m`；回退后仍指向玩家。
- 机位不得位于平台盒内部（可断言 `view().camera.distance` 小于无遮挡时的期望值）。
- 只消费 snapshot，不写模拟状态。

### 9.2 DEV3 角色

- 加载 `assets/models/<name>.glb`；clip 规范名 `idle/run/jump/fall`。
- `AnimationMixer` 每帧 `update(dt)`；切换用 `crossFadeTo` 0.12 s。
- 加载期用 v1 几何占位体；失败 → `console.warn` + 占位体 +
  `view().character.assets.character === 'error'`。**MUST NOT** `console.error`（A7）。
- `assets/credits.json` 必须含该模型的 `path/kind/license/author/source`。
- `GLTFLoader.js` 与 `BufferGeometryUtils.js`（three 0.160.0 原样）vendor 到
  `assets/vendor/three-addons/`，其 sha256 写入 `assets/vendor/MANIFEST.sha256`。
- 模型打包在仓库内，运行时不请求任何外部域名（NFR-6）。

### 9.3 DEV4 实体

- 金币/敌人状态存在 `world`，按固定 tick 更新；事件写入队列。
- 视觉（金币旋转、敌人挤压、受伤闪烁）只读 snapshot + drainEvents。

### 9.4 DEV5 关卡

- `assets/levels/level1.json` 必须通过 `v2-level.schema.json` 与 §7.2 约束。
- bot 测试：确定性输入脚本在 180 s 模拟时间内到达终点；bot 与关卡可改，契约不可改。

### 9.5 DEV6 音效 / HUD / 界面

- 音频只由事件驱动：`jump`→跳音、`coin`→金币音、`hurt`→受伤音、`won`→胜利音。
- 静音键 `M`；静音状态存 `sessionStorage`（不存敏感信息）。
- 音频不可用：`audio.available=false` + `console.warn`，游戏照常；**MUST NOT**
  `console.error`（A7）。
- HUD 文本只能由 `snapshot()` / `drainEvents` 派生。
- 开始/胜利层是 DOM 覆盖层（`position: fixed`），隐藏后不得拦截键盘。

---

## 10. 验收映射（TD1 用它建矩阵）

| 验收方向 | 稳定读取面 | 负控（去掉后应失败） |
|---|---|---|
| 手感：土狼/缓冲/可变跳高 | `snapshot.player/hangTimeMs/jumpBufferMs` + 固定输入 | 关掉对应计时器 |
| 帧率无关 | 30/144 Hz 同输入快照差 | 用 `dt` 直接积分位置 |
| 相机 | `view().camera` | 相机固定不动 |
| 角色动画 | `view().character.clip` | 不切换 clip |
| 金币/敌人/受伤 | `snapshot.coins/health/invulnerableMs` + `drainEvents` | 不扣金币/不扣血 |
| 检查点/终点 | `snapshot.checkpointIndex/state/goal` | 检查点不记录 |
| 音效 | `audio.available/unlocked` + 事件序列 | 事件不触发 |
| 性能 | `metrics()` 采样 | 人为降帧 |
| 视觉 | 截图冒烟（非门禁） | 黑屏 |
| 离线/同源 | Playwright 请求监听 | 引入一次外部请求 |

---

## 11. 兼容性与回归矩阵（每次 verify 必跑）

| 层 | 来源 | 说明 |
|---|---|---|
| v1 验收 A1–A7 | `specs/1/acceptance/**`（只读） | 一字不改，保持 11/11 |
| v1 单测 | `tests/unit/sim.test.js` | 保持通过 |
| v2 单测 | `tests/unit/**`（新增） | 手感、实体、事件、守卫、关卡设计、vendor 哈希 |
| v2 验收 | `specs/<v2 card>/acceptance/**`（只读） | 由冻结方编写；本契约是其读取面 |
| 浏览器 | Playwright Chromium | 启动、WebGL2、零外部请求、`view()`/`metrics()` |

**A4 门禁**：DEV1 的第一张测试就是 A4。可变跳高、加速度模型、土狼/缓冲任何一项
让 A4 变红，先按 §3.3 的回退实现处理，**不得**修改验收或降低容差。

任何一项红了都按回归处理：先归因（本次改动 / 既有缺陷 / 环境），既有缺陷不得通过
修改冻结资产或测试绕过。

---

## 12. 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初版：模块边界、状态机、手感参数、关卡与快照契约、view/metrics、验收映射 | architect (A1 / #7) |
