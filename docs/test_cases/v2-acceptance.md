# v2 验收矩阵与负控（TD1）

- 卡片：TD1 / board card 21（epic 6「3D 平台跳跃 v2：可玩的垂直切片」）
- 作者：test-designer
- 日期：2026-11-20
- 状态：draft（供 DEV1–DEV6 写测试、TR1 执行、UAT1 接手人工项）
- 产物：`docs/test_cases/v2-acceptance.md`（本文件）
- 卡体来源：`specs/6/graph.json` → card `TD1`（本环境 board MCP 未授权，内容与卡体等价）

上游权威（只读，按优先级）：

1. `docs/contracts/v2-sim-contract.md` + `v2-snapshot.schema.json` + `v2-level.schema.json`（冻结）
2. `docs/adr/0001-render-physics-assets.md`（accepted，I1–I10、D1–D4、NFR-1..10）
3. `docs/design/game-feel.md`（DSN2 §10 断言表）、`docs/design/level1.md`（DSN1-B §9 LVL 表）、
   `docs/design/art-direction.md`（DSN1-A §12 ART 表）
4. `specs/1/spec.md` + `specs/1/acceptance/**`（v1 冻结基线，**一字不改，必须继续全绿**）

> **本文件不写测试代码、不改 `src/**`、不改 `specs/**/acceptance/**`。**
> 它定义「必须存在哪些测试、读什么字段、容差多少、怎么证明测试有效」。
> 测试代码由 DEV 卡写进 `tests/unit/**`；v2 验收由冻结方写进 `specs/6/acceptance/**`（建议路径）。

**ID 策略**：凡上游已定义的判据 ID（FEEL-01..12、IN-01..03、CAM-01..09、ART-01..06、LVL-01..13）
**沿用上游编号与语义**，本矩阵只补容差、证据与负控；新增判据用接续编号（FEEL-13、IN-04..05、
ART-07..08、LVL-14）并在行内注明「新增」。

---

## 0. 先读：当前仓库状态与本矩阵的关系

| 事实 | 证据 | 对本矩阵的意义 |
|---|---|---|
| v1 已交付且全绿 | `VERIFY.log`：`exit=0`，11/11（A1–A7） | 本矩阵的回归基线 |
| 当前 `src/sim/**` 是 v1 实现：直接赋速、无加速度/土狼/缓冲/金币/敌人/事件 | `src/sim/index.js`（`fixedTick` 中 `p.vx = horizontalDir(input) * MOVE_SPEED`）、`src/sim/physics.js` | **FEEL/ENT/TIM 等 v2 判据现在跑必然红**。这是 TDD 的 RED 起点，不是回归 |
| 当前 `src/render/camera.js` 是 v1 相机（7.5 / 3.6 / 4.5 / 8，无前瞻、无遮挡、线性插值） | `src/render/camera.js` 顶部常量与 `update()` | CAM-* 全部是新增能力 |
| `make verify CARD=<id>` 中 `CARD` **无实际作用**；`scripts/verify.sh` 只按 `TESTS` 环境变量循环 | `Makefile`（verify 目标把 `CARD`/`TESTS` 传给脚本）、`scripts/verify.sh` 的 `if [ -n "${TESTS:-}" ]` 分支 | 证据命令一律写成 `make verify TESTS=...`；不要依赖 `CARD` |
| `make verify` 每次都覆盖 `VERIFY.log`，首行为 `exit=<code>` | `scripts/verify.sh` 结尾 `{ echo "exit=$code"; cat "$log"; } > VERIFY.log` | TR1 的最后一条命令必须是完整 `make verify`（不带 TESTS） |
| `make verify` 默认会跑 `tests/unit/*.test.js` 与 `specs/*/acceptance/*.test.js` | 同上脚本的 `else` 分支 | `specs/6/acceptance/*.test.js` 会被自动发现；`browser_harness.py` 只经 Node 包装器调用 |

**测试通过 ≠ 测试有效。** 每个 gating 判据都配一条负控（§5）：把实现改坏后该判据必须变红；
负控不变红的判据，即使绿也判 **reject（测试无效）**。

---

## 1. 分层、命名与门禁级别

### 1.1 层（ADR 0001 D4）

| 层 | 位置 | 内容 | 何时跑 |
|---|---|---|---|
| L1 Node 规则 | `tests/unit/**` | 手感、输入锁存、相机数学、实体、事件、关卡几何、守卫、契约 | 每次 `make verify` / CI |
| L2 浏览器集成 | `specs/6/acceptance/e2e_*.test.js` → `browser_harness.py` | 启动、WebGL2、输入延迟、view/metrics、HUD、音频、同源 | 每次 `make verify` / TR1 |
| L3 视觉冒烟 | 同上，写 `artifacts/*.png` | 非空白、色彩占比 | TR1（非门禁） |
| L4 人工 | UAT1 | 手感/相机/难度/视觉/音效/1080p 60fps | UAT1 |

### 1.2 门禁级别

- **G（硬门禁）**：红即 reject，不得合并。
- **A（回归警报）**：红需归因并记录，不单独阻断发布（ADR D4：headless 性能）。
- **N（非门禁证据）**：产物必须存在并记录，不判 pass/reject。
- **M（人工门禁）**：UAT1 评分与 1080p 采样。

### 1.3 ID 命名

- 本矩阵：`FEEL / IN / CAM / ART / ENT / CP / LVL / AUD / UI / PERF / TIM / CON`。
- 浏览器验收 10 条：`E2E-A1..A10`。epic 成功指标写的「Playwright A1–A10 全绿」按**本组 10 条**解释
  （v1 的 A1–A7 是 Node 冻结基线，两组编号不混用；见 §9-F1）。
- 负控：`NC-xx`（§5 目录）。
- 回归：`R-01`（v1 A1–A7 保持 11/11）。

### 1.4 测试接缝（DEV 必须提供，否则判据不可执行）

这些是**可测性要求**，不是新玩法。缺失时对应判据判 reject（原因：不可验证）。

| # | 接缝 | 要求 | 服务的判据 |
|---|---|---|---|
| S1 | `src/sim/tuning.js` | 导出契约 §6.1 全部常量（单一来源，无魔法数） | FEEL-*、TIM-*、CON-* |
| S2 | `src/sim/tuning.js` | 导出 `JUMP_MODEL: 'continuous' \| 'quantized'`，与 `report.json` 一致 | FEEL-07/13 |
| S3 | `src/render/camera.js` | 导出 `CAMERA_TUNING`（DSN2 §8.1 键名）；提供可在 **Node 无 WebGL** 运行的相机逻辑（`createFollowCamera(aspect, {colliders})` 或 `update(snap, dt, colliders)`） | CAM-01..09、E2E-A4 |
| S4 | `src/input/keys.js` | `createInputLatch()` → `{press, release, consume, clear}`（契约 §3.2） | IN-01、TIM-11 |
| S5 | `world.enemies[i] = {id, alive, x, y, z}`、`world.coins[i].collected` | 文档化形状；仅 **Node 单测**可读写，浏览器只读 `snapshot/view` | ENT-08（若拒绝，见 §9-F3 回退） |
| S6 | `window.__MARIO3D__` | `Object.freeze({snapshot, view, metrics})`，字段严格按契约 §8 | E2E-*、ART-*、UI-*、PERF-* |
| S7 | `src/sim/index.js` | 导出 `LevelError`（`name === 'LevelError'`） | CON-04 |
| S8 | `src/sim/index.js` | 导出 `drainEvents`（契约 §2.4） | ENT-*、AUD-01、TIM-05、CON-11 |

---

## 2. 证据类型与命令约定

| 证据 | 命令 / 位置 | 说明 |
|---|---|---|
| 单文件判据 | `make verify TESTS=<file>` | `scripts/verify.sh` 按 TESTS 逐个跑 |
| 全量验收 | `make verify` | 先 `tests/unit/*.test.js`，再 `specs/*/acceptance/*.test.js`；写 `VERIFY.log` |
| v1 冻结校验 | `cd specs/1/acceptance && shasum -a 256 -c MANIFEST.sha256` | 任何 `FAILED` = 验收被篡改 = reject |
| 快照 | `artifacts/<id>.png` | E2E 测试写出，TR1 记录 sha256 |
| 指标 | `artifacts/metrics-<run>.json` | `view()/metrics()` 采样 |
| 报告 | `report.json` | 跳跃模型、偏离项、负控结果、性能中位数（§6.3） |

**路径约定**（冻结方定稿为准）：

```
tests/unit/feel.test.js          tests/unit/input-latch.test.js
tests/unit/camera.test.js        tests/unit/entities.test.js
tests/unit/events.test.js        tests/unit/level-design.test.js
tests/unit/contract.test.js      tests/unit/guards.test.js
tests/unit/bot-level1.test.js    tests/unit/bot-level1.bot.mjs
specs/6/acceptance/e2e_a1_boot.test.js  … e2e_a10_visual.test.js
specs/6/acceptance/browser_harness.py   （playwright + 静态服务 + 事件收集）
```

E2E 采用 v1 A7 的同一模式：Node `test` 包装器 `execFileSync('python3', [harness])`，
脚本成功打印 `OK <json>` 并以 0 退出，失败打印 `FAIL: <原因>` 并以非零退出
（见 `specs/1/acceptance/a7_browser_boot.test.js` 与 `browser_check.py`）。

---

## 3. 判据矩阵

> 每行格式：**ID｜Given → When → Then｜读取面｜容差｜门禁｜证据｜负控**
> 所有「米/秒/毫秒」按契约 §0。Node 测试默认用 `step(w, input, 1/120)` 驱动，除非另注。
> E2E 默认视口 1280×720、Chromium headless、`wait_until="load"`。

### 3.1 控制器与手感（DEV1）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| FEEL-01 | 平地（fixture FLAT）站在平台上 → 按住 `right` 120 tick → `vx == MOVE_SPEED`，且 `x` 位移符合加速度模型 | `player.vx/x` | `vx` ±0.01；位移 ∈ [5.65, 5.80]（离散推导 5.725） | G | `make verify TESTS=tests/unit/feel.test.js` | NC-01 |
| FEEL-02 | 平地静止 → 按住 `right` 6 tick → `vx ≈ 3.0`；12 tick → `vx == 6.0`；且第 3 tick 时 `0 < vx < 3`（排除直接赋速） | `player.vx` | ±0.01 | G | 同上 | NC-02 |
| FEEL-03 | 平地满速 6 m/s → 松开方向键 → 10 tick 内 `vx == 0`，滑行距离 ∈ [0.18, 0.26]（离散 0.225）；且第 5 tick 时 `vx > 0`（排除瞬停，双侧断言） | `player.vx/x` | 距离 ±0.02 | G | 同上 | NC-03 |
| FEEL-04 | 平地静止 → 同时按住 left+right 120 tick → `\|Δx\| ≤ 0.01` 且 `vx == 0`（v1 A5a 语义） | `player.x` | 0.01 | G | `make verify TESTS=specs/1/acceptance/a5_input_edges.test.js`（冻结，保持绿）+ 本矩阵自测 | NC-04 |
| FEEL-05 | 平地满跳（按住 jump ≥ 29 tick）→ 采样 `player.y` 峰值与落地 tick | `player.y`、`grounded` | 峰值 1.58 ±0.03；滞空 86 ±2 tick | G | `tests/unit/feel.test.js` | NC-05 |
| FEEL-06 | 平地轻点 1 tick 松键 → 顶点峰值 | `player.y` 峰值 | ∈ [0.20, 0.40]，且比满跳低 ≥0.8 | G | 同上 | NC-08 |
| FEEL-07 | 按 `JUMP_MODEL` 分支：`quantized` → peak(6 tick) == peak(20 tick) ±0.01 且 == 满跳 ±0.03；`continuous` → peak(6) ∈ [0.50,0.75]、peak(20) ∈ [1.20,1.45]、peak(29) ≈ 满跳 | `player.y` 峰值 | 见左 | G | 同上 | NC-09 |
| FEEL-08 | 从平台边缘走出（`grounded` true→false 记 tick L）→ L+10 tick 按 jump 成功（≤2 tick 内 `vy > 0`）；另一次 L+20 tick 按 jump 失败（`vy` 不增加）；离地后 `hangTimeMs` 从 ≈100 以 ≈8.33 ms/tick 递减 | `player.vy/y`、`hangTimeMs` | 成功/失败二值；ms ±16 | G | 同上 | NC-06 |
| FEEL-09 | 从高处自由落体，先测得落地 tick L → L−10 tick 按一下 jump 并立即松开 → 落地当 tick 起跳（`vy ≈ 9`）；另一次 L−20 tick 按 → 落地不起跳（`vy == 0`）；`jumpBufferMs` 峰值 ≈100 | `player.vy`、`jumpBufferMs` | `vy` ±0.3；ms ±16 | G | 同上 | NC-07 |
| FEEL-10 | 空中（`grounded == false`）连续按 jump 10 次 → `vy` 不超过起跳后同 tick 的自然值（不出现二段跳） | `player.vy` | ≤0.01 偏差 | G | 同上 + v1 A5 | NC-10 |
| FEEL-11 | 30 Hz 与 144 Hz 同输入驱动 2 s → 位置差 ≤ 0.05 m，`state` 相同（v1 A4，不得修改） | 快照差 | 0.05 m | G | `make verify TESTS=specs/1/acceptance/a4_frame_independence.test.js` | NC-11 |
| FEEL-12 | 60 s 混合输入（含跳跃/坠落/重开，含水平速度为 0 时被归一化/除零的路径）→ 快照所有数值 `Number.isFinite` | 全字段 | — | G | `tests/unit/feel.test.js` | NC-12 |
| FEEL-13（新增） | `report.json.jumpModel` == `tuning.JUMP_MODEL`，且与 FEEL-07 实际观测行为一致 | 代码常量 + 报告 | 精确 | G | `tests/unit/contract.test.js` + 读 `report.json` | NC-09 |

**FEEL-01 离散推导（供实现复核）**：`ACCEL_GROUND·FIXED_DT = 0.5 m/s per tick`；
12 tick 满速，位移 `Σ(0.5k)/120 = 0.325`；随后 108 tick × 0.05 = 5.4 → **5.725 m**。

### 3.2 输入（DEV1）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| IN-01 | `createInputLatch()` → `press(' ')` 后立即 `release(' ')`，期间无 `consume()` → `consume().jump === true`；第二次 `consume().jump === false`；`r` 同理 | latch 返回值 | 二值 | G | `make verify TESTS=tests/unit/input-latch.test.js` | NC-13 |
| IN-02 | 浏览器加载完成 → 在 `page.evaluate` 内**同步**派发 `keydown('d')` → rAF 循环采样 `snapshot().player.x`，返回首个变化帧号 | 快照 + rAF 计数 | ≤2 帧 | G | `make verify TESTS=specs/6/acceptance/e2e_a2_input.test.js` | NC-13 |
| IN-03 | 任意状态（running/respawning/won/gameover）按 `restart` → 快照与 `createWorld(level)` 快照逐字段相等（含 v2 全部字段） | 快照全字段 | 精确（`deepEqual`） | G | `tests/unit/feel.test.js`（IN-03 子测试）+ v1 A6 | NC-14 |
| IN-04（新增） | `toInput(new Set(['A','D','R',' ']))` → `left/right/restart/jump` 均 true（大小写不敏感）；`toInput(new Set(['m']))` → 全 false（M 不进 Input） | `toInput()` | 精确 | G | `tests/unit/input-latch.test.js` | NC-15 |
| IN-05（新增） | 持有 `d` 时触发 `window.blur` → 等 30 帧 → `player.x` 不再变化（卡键不得发生） | 快照 | Δx ≤0.01 | G | `e2e_a2_input.test.js` | NC-16 |

**IN-02 测量法（避免 flake）**：不用 `page.keyboard.down`（异步时机不可控），而是在
`page.evaluate` 里同步 `window.dispatchEvent(new KeyboardEvent('keydown',{key:'d'}))`，
随后用 rAF 循环采样 `snapshot().player.x` 返回首个变化帧号。60 Hz 下第 1 帧即应变化，
144 Hz 下 ≤2 帧。若首轮测到 3，记录实测并允许一次重测；两次都 >2 判红。

### 3.3 相机（DEV2）

> 相机判据优先在 **Node** 用 S3 接缝跑（确定、快、无 GPU）；E2E-A3/A4 只做浏览器装配复验。
> fixture：`CAM-FLAT`（40×1×40 平台，顶面 0）与 `CAM-WALL`（玩家 −x 侧 3 m 处放
> `{x:-3,y:2,z:0,w:1,h:6,d:4}` 的墙）。

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| CAM-01 | 启动 → `camera.fov == 55` | `view().camera.fov` | ±0.01 | G | `make verify TESTS=tests/unit/camera.test.js` | NC-73 |
| CAM-02 | CAM-FLAT，按住 `d` 0.3 s 使 yaw 稳定到 +x → 静止 1 s → `distance ≈ 6.9`，且 `camera.x − player.x ≈ −6.5` | `view().camera` | distance ±0.2；dx ±0.3 | G | 同上 | NC-75 |
| CAM-03 | 同起点：静止时 `camera.x − player.x ≈ −6.5`；满速奔跑 1 s 后 ≈ −5.3；两者差 ≈ 1.2 | `view().camera.x`、`player.x` | 差 ±0.5 | G | 同上 | NC-18 |
| CAM-04 | 按住 `d` 0.5 s → yaw ≈ π/2；再按住 `forward` 0.5 s → yaw → 0（`atan2(vx,vz)` 语义） | `view().camera.yaw` | ±0.15 rad | G | 同上 | NC-17 |
| CAM-05 | 静止 1 s（速度 0）→ yaw 变化 | `view().camera.yaw` | ≤0.01 rad | G | 同上 | NC-74 |
| CAM-06 | CAM-WALL：玩家面向 +x 静立 → `distance` 比无遮挡期望值至少小 1.0 m；相机不在任何平台 AABB 内；玩家移到 z=8（脱离遮挡）→ 0.25 s 去抖后 2 s 内 `distance` 恢复 6.9 ±0.2 | `view().camera` + 关卡 AABB | 0.2 m | G | 同上 | NC-20 |
| CAM-07 | 触发坠落重生 → 重生当帧之后 1 帧内，相机与期望机位距离 | `view().camera` vs 期望 | ≤0.5 m | G | 同上 | NC-21 |
| CAM-08 | 30 Hz 与 144 Hz 分别驱动同一输入 2 s → 相机位置差与 yaw 差 | 两次运行的 camera | 位置 ≤0.15 m；yaw ≤0.026 rad（1.5°） | G | 同上 | NC-19/NC-22 |
| CAM-09 | 任意 10 s 运行内逐帧采样 → 相机从不位于任何平台 AABB 内（含遮挡回退期间） | `view().camera` + 关卡 AABB | 0 次 | G | 同上 | NC-20 |
| CAM-TUNE（新增） | `CAMERA_TUNING` 含 DSN2 §8.1 全部键且取值在允许范围；把 `LEAD_DISTANCE` 改 0 后 CAM-03 的差值随之 ≈0（可配置性） | 代码常量 | 键集合精确、范围 | G | `tests/unit/camera.test.js` | NC-76 |

### 3.4 角色、动画与资产（DEV3 / DSN1-A §12.1）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| ART-01 | 页面加载后 10 s → `view().character.assets.character ∈ {ready, placeholder}`（`error` 判红；发布要求 `ready`，见 §6.4） | `view().character` | 枚举 | G | `make verify TESTS=specs/6/acceptance/e2e_a5_character.test.js` | NC-23 |
| ART-02 | 脚本 4 s：静止 0.5 s → 按 `d` 1 s → 按空格 → 采样每帧 clip → 集合 ⊇ {idle, run, jump, fall}，且任何时刻 clip 只在 4 个规范名内 | `view().character.clip` | 集合包含 | G | 同上 | NC-24 |
| ART-03 | 任意一帧 `metrics().drawCalls ≤ 120` 且 `triangles ≤ 60000`（与 PERF-02 同源，此处登记为视觉预算判据） | `metrics()` | 硬上限 | G | `e2e_a10_visual.test.js` | NC-56 |
| ART-04 | 截图写 `artifacts/e2e-a10-visual.png`；亮度方差 > 100；`PLATFORM_TOP` 与 `PLAYER_PRIMARY` 像素占比 > 1% | 截图 | 见左 | N | `e2e_a10_visual.test.js` | NC-27 |
| ART-05 | `assets/credits.json` 覆盖 `assets/**` 下全部 `.glb/.gltf/.ogg/.png`，每条含 `path/kind/license/author/source` | 文件 | 100% 覆盖 | G | `make verify TESTS=tests/unit/contract.test.js` | NC-26 |
| ART-06 | 无 `console.error`、无非同源请求（A7 已覆盖，v2 继续；即 E2E-A1） | 控制台 + 请求 | 零 error / 零外部 | G | `e2e_a1_boot.test.js` | NC-25/NC-70 |
| ART-07（新增） | 加载 10 s 后 `assets.character === 'ready'` 时，clip 名不得出现源模型别名（`Idle_A`/`Walk` 等） | `view().character.clip` | 集合精确 | G | `e2e_a5_character.test.js` | NC-24 |
| ART-08（新增） | 注入加载失败（`addInitScript` 让 `GLTFLoader.load` 抛错）→ `assets.character === 'error'`、占位体可见、有 `console.warn`、**无 `console.error`**、`snapshot.state === 'running'` 且 `stepCount` 继续增长 | 控制台 + 快照 | 零 error | G | 同上 | NC-25 |

**ART-04 解码方法**（不新增依赖）：Python 标准库 `zlib` + `struct` 解 PNG（IHDR/IDAT + 反滤波）后统计；
或 Node `node:zlib`。**不得**引入像素 golden 门禁（ADR D4、风险 #9）。

### 3.5 金币、敌人、受伤、检查点（DEV4）

> 实体单测使用**自建 fixture**（敌人 `speed: 0` 固定位置），保证确定性与可定位；
> 关卡真实值的判据在 §3.6。fixture `FIX-ENT`：`spawn(0,0.8,0)`、`goal(999,0,0,r 1)`、
> 平台 `{x:0,y:-0.5,z:0,w:40,h:1,d:20}`（顶 0）、金币 `{x:2,y:1.3,z:0,r:0.6}`、
> 检查点 `{x:1,y:0,z:0,r:1.0}`、敌人 `{id:'e',from/to:(5,0.5,0),speed:0,half:(0.5,0.5,0.5)}`（底面 0）。

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| ENT-01 | FIX-ENT 从 spawn 向右走 1 s → 金币被拾取：`coins == 1`；`drainEvents()` 含 `{type:'coin',index:0}` | `snapshot.coins`、事件 | 精确 | G | `make verify TESTS=tests/unit/entities.test.js` | NC-28 |
| ENT-02 | 拾取后再走回原点 → `coins` 仍为 1（不重复计数）；同一金币只发一次事件 | 同上 | 精确 | G | 同上 | NC-28 |
| ENT-03 | 拾取后坠落重生 → `coins` 保持 1（重生不恢复金币）；按 `restart` → `coins == 0`（重开恢复） | `snapshot.coins` | 精确 | G | 同上 | NC-29 |
| ENT-04 | 玩家从 (5,3,0) 自由落体到敌人头顶 → `vy < 0` 且玩家底部 ≥ 敌人中心高度 → 发 `stomp`、`health` 不变、`vy ≈ STOMP_BOUNCE(7)`；若暴露 S5 则 `alive === false` | 事件 / `vy` / `health` | `vy` ±0.3 | G | 同上 | NC-79 |
| ENT-05 | 玩家在地面（底部 0 < 敌人中心 0.5）走进敌人 → 发 `hurt`、`health` 3→2、`invulnerableMs ≈ 1500`、位置回到检查点重生点 | 事件 / 快照 | ms ±20；位置 ±0.01 | G | 同上 | NC-31 |
| ENT-06 | 受伤后 T+150 tick（≈1.25 s）把玩家放回敌人处 → 不再扣血（`health` 不变、`invulnerableMs > 0`）；T+190 tick 再次接触 → `health` 再 −1 | `health/invulnerableMs` | tick ±5 | G | 同上 | NC-32 |
| ENT-07 | `health` 为 1 时受伤 → `state === 'gameover'`、发 `gameover`；此后按 `restart` → `running`、`health == MAX_HEALTH` | 快照 / 事件 | 精确 | G | 同上 | NC-33 |
| ENT-08 | 敌人巡逻（`speed > 0` fixture）：运行 10 s 采样 `world.enemies[0]`（S5）→ 位置始终在 `from`/`to` AABB 内、端点掉头、不越出平台边界。**无 S5 回退**：把玩家放在巡逻线一端，按固定 tick 前进，断言受伤发生在预期窗口内且在端点处不掉头穿越 | 内部或事件时序 | 位置 ±0.02 | G | 同上 | NC-34 |
| ENT-09 | 死敌（踩踏后）不再造成伤害；重生/回检查点不复活敌人 | `health` / `alive` | 精确 | G | 同上 | NC-30 |
| ENT-10 | 事件负载：`coin.index`、`checkpoint.index`、`stomp.enemyId === 'e'`、`hurt.health`、`respawn.checkpointIndex` | 事件对象 | 字段精确 | G | 同上 | NC-35 |
| CP-01 | 走进检查点 r 内 → `checkpointIndex` −1→0，发 `{type:'checkpoint',index:0}`；重复经过不改变序号 | `snapshot.checkpointIndex` | 精确 | G | 同上 | NC-36 |
| CP-02 | 依次激活 3 个检查点（fixture 三个）→ `checkpointIndex` 为 0/1/2；回跑旧检查点不降低 | 同上 | 精确 | G | 同上 | NC-36 |
| CP-03 | 激活检查点后坠落 → 0.5 s 后重生位置 == `{x, y+0.8, z}`（不是出生点），`respawns +1`，速度 0 | 快照 | 位置 ±0.001 | G | 同上 | NC-37 |
| CP-04 | 未激活任何检查点坠落 → 回到出生点（v1 A2 语义不被破坏） | 快照 | 精确 | G | `specs/1/acceptance/a2_fall_respawn.test.js` + 本行 | NC-80 |

### 3.6 关卡 1 与 bot（DEV5 / DSN1-B §9）

> 全部读 `assets/levels/level1.json`。DSN1-B §6.3 的 18 次相邻跳已人工复算一致
> （最大 gap 2.5 m @P08→P09；最大上升 +0.6 m；全部 ≤ 契约门禁 3.5 / 1.2）。

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| LVL-01 | `level1.json` 满足 `v2-level.schema.json`（必需 `spawn/goal/platforms`，`r>0`、`w/h/d>0`、数值有限） | schema 校验 | — | G | `make verify TESTS=tests/unit/level-design.test.js` | NC-38 |
| LVL-02 | 平台按 `x` 升序排列后，相邻对（共 18 对）的 AABB **边到边**水平间隙 = `hypot(max(0,dx),max(0,dz))` ≤ 3.5 | 几何复算 | 0 | G | 同上 | NC-39 |
| LVL-03 | 相邻对顶面高差 ≤ 1.2 m（候选布局实测最大 +0.6） | 几何复算 | 0 | G | 同上 | NC-40 |
| LVL-04 | 相邻对水平投影不重叠（间隙 > 0） | 几何复算 | 0 | G | 同上 | NC-41 |
| LVL-05 | 计数：平台 ≥6、金币 ≥10、敌人 ≥1、检查点 ≥1、`goal.r > 0`；记录实际计数（候选 19/31/3/3） | 计数 | 阈值 | G | 同上 | NC-38 |
| LVL-06 | 出生点在某个平台顶面上方 0.8 m（±0.01）且水平在平台内；出生点到终点水平距离 > `goal.r + 1` | 几何 | 0.01 | G | 同上 | NC-42 |
| LVL-07 | 每枚金币存在平台 P，使金币到 P 的水平 AABB 间隙 ≤ 2.5 m 且 `coin.y ≤ top(P) + 2.4` | 几何 | 0.01 | G | 同上 | NC-43 |
| LVL-08 | 每个敌人：`from.y − half.y == 所在平台顶面`（±0.01）；巡逻 AABB（`min/max(from,to) ± half`）在平台内且四边余量 ≥ 0.5 m；`speed ≤ MOVE_SPEED/2` | 几何 | 0.01 | G | 同上 | NC-44 |
| LVL-09 | 检查点：按 x 排序相邻间距 ≤ 60 m；中心在平台顶面上（±0.01）且水平在平台内；重生点 `{x,y+0.8,z}` 到**每个敌人巡逻线段的 AABB 扫掠距离** > 1.0 m | 几何（swept AABB） | 0.01 | G | 同上 | NC-45 |
| LVL-10 | 确定性 bot 在 180 s 模拟时间内 → `state === 'won'` | `snapshot.state` | — | G | `make verify TESTS=tests/unit/bot-level1.test.js` | NC-46 |
| LVL-11 | bot 路线中 `checkpointIndex` 单调不减，且到终点前为 2（允许 bot 绕行导致跳序，但不得倒退） | `snapshot.checkpointIndex` | 单调 | G | 同上 | NC-36 |
| LVL-12 | bot 结束时记录 `coins`（目标 31；**漏币不算失败，但必须写进报告**）；`0 ≤ coins ≤ 31` | `snapshot.coins` | 记录 | N | 同上 + `report.json` | NC-29 |
| LVL-13 | 改 `level1.json` 后 v1 A7 仍绿（A7 从 spawn 按 `d` 600 ms，位移 > 0.05 m） | v1 A7 | — | G | `make verify TESTS=specs/1/acceptance/a7_browser_boot.test.js` | NC-47 |
| LVL-14（新增） | 无金币落在任一检查点重生点 0.9 m 内（DSN1-B §7.1 硬规则，防「重生顺带捡币」） | 几何 | 0.9 | G | `tests/unit/level-design.test.js` | NC-48 |

**LVL-09 口径（DSN1 表与测试口径不一致，必须统一）**：DSN1-B §7.3 表里的距离是**中心到中心**
（CP2 = 3.45 m）；按 **AABB 扫掠**算是 **2.55 m**（本矩阵手算：E2 扫掠盒 `x[67.55,68.45]`，
CP2 x=65 → 2.55）。两者都 > 1.0 m，所以当前布局通过；但测试与负控必须钉死口径，
否则「把 CP2 移回 (67.5,2.4,2)」的负控可能失效。**本矩阵采用 AABB 扫掠距离**，DSN1 表数字保留为文档参考（§9-F2）。

**LVL-10 bot 契约**（DEV5 实现、TR1 运行）：

- `tests/unit/bot-level1.bot.mjs` 导出 `makeInput(snapshot, ctx) -> Input` 纯函数；
  `ctx` 只含 `level`、`stepIndex`、`checkpointIndex` 等由快照/关卡派生的只读数据。禁止读 `Math.random/Date`。
- 参考策略：朝下一平台中心移动；`grounded` 且前方 0.3 m 内是边缘 → 按 jump；
  遇敌按 z 侧移 1.5 m 绕行；被撞后从检查点继续。
- 运行器按 1/120 推进，最多 `180 * 120` tick；输出 `{state, elapsedMs, coins, respawns}`。
- **不得**为过关修改 `specs/1/acceptance/**` 或降低 LVL-02/03 的门禁。

### 3.7 音效、HUD 与界面（DEV6）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| AUD-01 | `addInitScript` 包装 `AudioBufferSourceNode.prototype.start` 与 `HTMLMediaElement.prototype.play` 计数；首次输入后按 jump、捡金币、受伤、通关 → 对应事件后计数递增 | `window.__audioStarts` + `drainEvents` | 每类 ≥1 | G | `make verify TESTS=specs/6/acceptance/e2e_a9_audio.test.js` | NC-35 |
| AUD-02 | 首次按键后 → `audio.available === true && unlocked === true` | `view().audio` | 精确 | G | 同上 | NC-49 |
| AUD-03 | 按 `m` → `muted === true`；刷新页面后仍 true（sessionStorage）；再按 `m` → false | `view().audio` | 精确 | G | 同上 | NC-50 |
| AUD-04 | `addInitScript` 让 `AudioContext` 构造抛错 → `available === false`；有 `console.warn`；**无 `console.error`**；`stepCount` 继续增长 | 控制台 + 快照 | 零 error | G | 同上 | NC-51 |
| UI-01 | 页面加载 1 s 内：`ui.phase === 'title'`、`overlayVisible === true`，同时 `snapshot.state === 'running'`、`stepCount > 0`（标题层不暂停模拟） | `view().ui` + 快照 | 精确 | G | `make verify TESTS=specs/6/acceptance/e2e_a8_flow.test.js` | NC-52 |
| UI-02 | 标题层可见时按 `d` → 标题层关闭（`phase === 'playing'`、`overlayVisible === false`）且该输入**同一帧**生效（2 帧内 `x` 变化） | `view().ui` + 快照 | ≤2 帧 | G | 同上 | NC-52 |
| UI-03 | 到达终点 → `ui.phase === 'won'`、覆盖层可见；`state === 'won'` 且 `elapsedMs` 冻结 | `view().ui` + 快照 | 精确 | G | 同上 | NC-53 |
| UI-04 | won 后按 `r` → `state === 'running'`、`phase === 'playing'`、`elapsedMs === 0`（**TD1 默认口径**，契约未规定重开后 phase，见 §9-F4） | 同上 | 精确 | G | 同上 | NC-53 |
| UI-05 | 游戏中采样 `view().hud` → `parseFloat(hud.time)` 与 `elapsedMs/1000` 一致；`hud.coins` 数字部分 == `snapshot.coins`；`hud.health` 数字部分 == `snapshot.health`；HUD 无独立计数状态 | `view().hud` vs 快照 | 时间 ±0.02 s，计数精确 | G | 同上 | NC-54 |
| UI-06 | `gameover` 时 `ui.phase === 'gameover'`、覆盖层可见；按 `r` 回到 `playing` | `view().ui` | 精确 | G | 同上 | NC-33 |

**AUD-01 计数法的边界**：若用 WebAudio `createBufferSource().start()`，包装 `start`；
若用 `HTMLAudioElement`，包装 `play()`。两者都包装、任一递增即可，避免绑定实现细节。

### 3.8 性能与体积（DEV1–DEV6 / TR1）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| PERF-01 | headless 1280×720 运行 120 帧 → `metrics().frameMsP95 ≤ 33`；取 3 次运行中位数 | `metrics()` | 33 ms | A | `e2e_a10_visual.test.js` → `artifacts/metrics-*.json` | NC-55 |
| PERF-02 | 任意采样帧 `drawCalls ≤ 120` 且 `triangles ≤ 60000` | `metrics()` | 硬上限 | G | 同上 | NC-56 |
| PERF-03 | 文件尺寸：运行时首屏代码（`three.module.js` + `three-addons/**` + `src/**`）≤ 2.5 MiB；`assets/**` 总量 ≤ 8 MiB；单个 `.glb` ≤ 2.5 MiB | 文件大小 | 硬上限 | G | `tests/unit/contract.test.js` | NC-57 |
| PERF-04 | 1080p 实机平均 ≥ 58 fps（`metrics()` 采样），人工记录 | `metrics()` + UAT 记录 | ≥58 fps | M | UAT1 记录 | — |

### 3.9 时序、并发与优先级（全卡）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| TIM-01 | `respawning` 期间按 `restart` → 立即 `running`、`respawns == 0`、位置为出生点、**不发** `respawn` 事件 | 快照/事件 | 精确 | G | `tests/unit/events.test.js` | NC-14 |
| TIM-02 | `won` 期间按 `restart` → `running`、`elapsedMs == 0`、`coins == 0`、事件队列清空（随后 `drainEvents()` 返回 `[]`） | 快照/事件 | 精确 | G | 同上 | NC-14 |
| TIM-03 | `won`/`gameover` 期间：`elapsedMs`、`stepCount` 不增长；移动输入不改变位置；不产生新事件（`restart` 除外） | 快照/事件 | 精确 | G | 同上 | NC-53 |
| TIM-04 | 玩家位于终点 xz 内但 `y < FALL_KILL_Y` → 先判坠落：`state === 'respawning'`，不得 `won`（§4 判定顺序 6 先于 7） | `state` | 精确 | G | 同上 + v1 A2b | NC-58 |
| TIM-05 | 单 tick 同时发生：金币 + 接触敌人 + 检查点 → `drainEvents()` 顺序为 `[coin, hurt, checkpoint]`（按 §4 顺序 3→4→5） | 事件序列 | 顺序精确 | G | 同上 | NC-59 |
| TIM-06 | `step(w, {}, 1.0)`（帧卡顿）→ 单次调用推进 ≤ 0.1 s（≤12 tick），不得 120 tick | `stepCount/elapsedMs` | ≤12 tick | G | 同上 | NC-60 |
| TIM-07 | `dt ∈ {0, -1, NaN, Infinity}` → 按 `FIXED_DT` 处理（恰好 1 tick），状态量保持有限 | `stepCount` | 1 tick | G | 同上 | NC-61 |
| TIM-08 | `dt = 1/144` 连续 2 次（每次 < FIXED_DT）→ 第 1 次 0 tick、第 2 次 1 tick（余数跨帧累积，**不得**把亚步长抬到 FIXED_DT） | `stepCount` | 精确 | G | 同上 | NC-61 |
| TIM-09 | 10 次 `dt = 1/120` 与 1 次 `dt = 1/12` 推进结果一致（tick 总数相同，快照位置差 ≤1e-9） | 快照 | 1e-9 | G | 同上 | NC-11 |
| TIM-10 | 120 Hz 驱动坠落重生 → 完成发生在第 **60 或 61** 次调用（浮点累加不确定，见 §9-F5）；30 Hz 驱动 → 第 15 或 16 帧 | 调用计数 | ±1 | G | 同上 | NC-62 |
| TIM-11 | 浏览器持有 `d` → 派发 `blur` → 输入锁存清空（同 IN-05）；重新 `focus` 后不残留 | 快照 | Δx ≤0.01 | G | `e2e_a2_input.test.js` | NC-16 |

> **TIM-10 为什么允许 60/61**：`Σ(1/120)` 在 IEEE-754 下不等于 0.5，`respawnTimer >= 0.5`
> 可能落在第 61 次。契约 §2.2 写「恰好第 60 次」在浮点实现下不可保证；
> 若实现改用整数毫秒累加达到 60，测试同样通过。**断言集合 {60,61}，不得断言单一值。**

### 3.10 契约、守卫、确定性与安全（全卡）

| ID | Given → When → Then | 读取面 | 容差 | 门 | 证据 | 负控 |
|---|---|---|---|---|---|---|
| CON-01 | 扫描 `src/sim/**` 源码 → 不得出现 `from 'three'`/`require('three')`、`window.`、`document.`、`Date.now`、`performance.now`、`Math.random`、`fetch(`、`console.` | 源码 | 0 命中 | G | `make verify TESTS=tests/unit/guards.test.js` | NC-63/NC-77 |
| CON-02 | `Object.freeze(deep clone(level))` 后 `createWorld(level)` → 不抛错（不修改入参） | 调用 | 不抛错 | G | `tests/unit/contract.test.js` | NC-64 |
| CON-03 | 连续两次 `snapshot()` `deepEqual`；改返回值不影响世界；`JSON.parse(JSON.stringify(s))` 成功；**v2 字段全部存在**（`health/coins/checkpointIndex/invulnerableMs/hangTimeMs/jumpBufferMs/facing/grounded/goal/levelId/eventsDropped`）；键集合 ⊆ `v2-snapshot.schema.json` properties | 快照 | 字段存在且严密 | G | 同上 | NC-65 |
| CON-04 | 非法关卡：缺 `spawn/goal/platforms` → `LevelError`（name 匹配、message 含字段名）；`r ≤ 0`、`w/h/d ≤ 0`、非有限数 → `LevelError`，message 匹配 `<path> must be positive finite` | 异常 | name + 正则 | G | 同上 | NC-66 |
| CON-05 | 关卡含未知字段（顶层与条目）→ 正常加载（向前兼容）；缺 `id` → `snapshot.levelId === 'level1'`；缺 `coins/enemies/checkpoints` → 空数组、游戏可玩 | 快照 | 精确 | G | 同上 | NC-67 |
| CON-06 | 同一关卡 + 同一输入序列重复两次运行（各 1200 tick）→ 每 120 tick 快照 `deepEqual` | 快照 | 精确 | G | 同上 | NC-77 |
| CON-07 | `package.json.dependencies` 恰为 `{three: "0.160.0"}`（I6：无新增运行时依赖） | 文件 | 精确 | G | 同上 | NC-68 |
| CON-08 | `assets/vendor/MANIFEST.sha256` 与文件实际 sha256 一致；`three.module.js` 与 `node_modules/three@0.160.0` 同版本 | 文件哈希 | 精确 | G | 同上 | NC-69 |
| CON-09 | `assets/credits.json` 覆盖全部运行时资产；每条字段完整；`license` 属 CC0*/CC-BY*/OFL* | 文件 | 100% | G | 同上 | NC-26 |
| CON-10 | 静态扫描运行时文件（`index.html`、`styles.css`、`src/**`、`assets/levels/**`）→ 无 `http://`/`https://`/`//cdn` 外链；`importmap` 只映射本地 `three`、`three/addons/` | 文件 | 0 命中 | G | 同上 | NC-70 |
| CON-11 | 同 tick 产生 300 个 `coin` 事件（fixture：300 枚同点金币）→ `drainEvents().length === 256`、`eventsDropped === 44`、首个保留事件 `index === 44`（丢最旧） | 事件/快照 | 精确 | G | `tests/unit/events.test.js` | NC-71 |
| CON-12 | 所有 `tests/unit/**` 与 `specs/6/acceptance/**` 无 `skip`/`only`/`todo` | 源码扫描 | 0 命中 | G | `tests/unit/guards.test.js` | NC-81 |
| R-01 | v1 冻结验收 A1–A7 保持 11/11，`MANIFEST.sha256` 校验通过 | `VERIFY.log` + shasum | 11/11 | G | `make verify` + `shasum -c` | NC-72 |

---

## 4. 浏览器验收套件 E2E-A1..A10（对应 epic「Playwright A1–A10 全绿」）

| ID | 覆盖 | 关键断言 | 对应规则判据 | 门 |
|---|---|---|---|---|
| E2E-A1 | 启动/WebGL/同源 | 无 `pageerror`/`console.error`；canvas 非零；`getContext('webgl2')` 非空；非本机/`data:`/`blob:` 请求 = 0；`state='running'`、`stepCount>0`；v1 A7 全部断言保持 | CON-10、ART-06 | G |
| E2E-A2 | 输入 | IN-02 延迟 ≤2 帧；IN-05 blur 清键；短按锁存（同帧 keydown+keyup 仍起跳） | IN-01/02/05、TIM-11 | G |
| E2E-A3 | 相机跟随 | 按键后 `view().camera` 随玩家变化；静止 `distance ≈ 6.9`；转身 yaw 变化 | CAM-02/04 | G |
| E2E-A4 | 相机遮挡 | 用 CAM-WALL 类关卡（需 S3/`?level=`，§9-F6）在浏览器复跑 `distance` 收近且不穿墙；不提供 fixture 时降级为 Node-only 并记录 | CAM-06/09 | G（可降级，须记录） |
| E2E-A5 | 角色/动画 | clip 4 态切换；`assets.character ∈ {ready, placeholder}`；别名不外泄 | ART-01/02/07 | G |
| E2E-A6 | 金币/HUD | 走到金币 → `snapshot.coins` +1、HUD 文本同步 | ENT-01、UI-05 | G |
| E2E-A7 | 受伤/重生 | 受伤 → `health-1`、`invulnerableMs≈1500`、回检查点；HUD health 同步 | ENT-05/06、UI-05 | G |
| E2E-A8 | 流程 | title→playing→won→restart；won 冻结；重开后复位 | UI-01..04/06、TIM-02/03 | G |
| E2E-A9 | 音频 | 事件驱动播放计数；静音持久；音频不可用不 `console.error` | AUD-01..04 | G |
| E2E-A10 | 性能/视觉 | `metrics()` 采样写 `artifacts/metrics-*.json`；截图写 `artifacts/e2e-a10-visual.png` | PERF-01/02、ART-03/04 | A/N |

> E2E-A1 以 v1 `specs/1/acceptance/browser_check.py` 为基线扩展，**不得**修改该文件；
> v2 版本另建 `specs/6/acceptance/browser_harness.py`。

---

## 5. 负控目录（把实现改坏，测试必须红）

**复现协议**（对每一条 NC）：

```bash
# 1) 在干净工作区确认目标判据当前为绿
make verify TESTS=<目标测试文件>

# 2) 施加一处最小改动（只改 src/** 或 assets/**；NC-81 例外，改 tests/）
#    例：sed -i '' 's/COYOTE_TICKS = 12/COYOTE_TICKS = 0/' src/sim/tuning.js

# 3) 复跑同一命令 → 必须非零退出，且 VERIFY.log 首行为 exit=1
make verify TESTS=<目标测试文件>; echo "exit=$?"

# 4) 还原
git checkout -- src/ assets/ tests/
```

判定：**步骤 3 仍为 exit=0 = 测试无效 = reject**，与功能是否正确无关。

| NC | 改动（示例，语义即可） | 期望变红的判据 |
|---|---|---|
| NC-01 | `tuning.MOVE_SPEED = 5` | FEEL-01/02 |
| NC-02 | `fixedTick` 里直接 `vx = dir * MOVE_SPEED`（去掉加速度逼近） | FEEL-02/03 |
| NC-03 | `DECEL_GROUND = 100000`（瞬停） | FEEL-03（双侧断言：滑行距离下限） |
| NC-04 | 左右输入不抵消 | FEEL-04、v1 A5 |
| NC-05 | `GRAVITY = 20` | FEEL-05 |
| NC-06 | `COYOTE_TICKS = 0` | FEEL-08 |
| NC-07 | `JUMP_BUFFER_TICKS = 0` | FEEL-09 |
| NC-08 | 松键不截断上升（无可变跳高） | FEEL-06 |
| NC-09 | `JUMP_MODEL='quantized'` 但实现连续截断（或反之） | FEEL-07/13 |
| NC-10 | 允许空中起跳（去掉 `grounded` 条件） | FEEL-10 |
| NC-11 | 用 `dt` 直接积分位置（物理穿帧） | FEEL-11、TIM-09 |
| NC-12 | 水平速度为 0 时归一化除以模长（产生 `0/0 = NaN`） | FEEL-12 |
| NC-13 | `createInputLatch.consume()` 直接读当前按下集（不锁存按下沿） | IN-01/02 |
| NC-14 | `restart` 漏复位某字段（如不清 `coins`/事件队列） | IN-03、TIM-01/02 |
| NC-15 | `toInput` 不做 lower-case 或把 `m` 映射进 Input | IN-04 |
| NC-16 | `blur` 不清空按下集合 | IN-05、TIM-11 |
| NC-17 | 相机 yaw 不跟随 facing（`update` 里删除 yaw 更新） | CAM-04 |
| NC-18 | `LEAD_DISTANCE = 0`（或删掉 lead 逻辑但保留常量） | CAM-03 |
| NC-19 | 用 `min(1, λ·dt)` 代替指数核（yaw 与位置） | CAM-08 |
| NC-20 | 去掉遮挡射线（直接放期望机位） | CAM-06/09、E2E-A4 |
| NC-21 | 去掉瞬移吸附（重生后平滑飞行） | CAM-07 |
| NC-22 | 相机 `update` 与渲染帧绑定且用帧积分 | CAM-08 |
| NC-23 | 加载失败时 `assets.character` 仍报 `ready` | ART-01/08 |
| NC-24 | 永远播放 `idle`（不切 clip），或直接透出别名 | ART-02/07、E2E-A5 |
| NC-25 | 资产加载失败时 `console.error` | ART-06/08、E2E-A1 |
| NC-26 | 删除 `credits.json` 中某条模型记录 | ART-05、CON-09 |
| NC-27 | 截图时隐藏平台材质（黑屏/单色） | ART-04（非门禁也要有可见变化，否则冒烟无效） |
| NC-28 | 金币拾取后不移除（可重复计数） | ENT-01/02、LVL-12 |
| NC-29 | 重生时恢复已拾取金币（或 restart 不恢复） | ENT-03 |
| NC-30 | 死敌仍参与碰撞（`alive` 无效） | ENT-09 |
| NC-31 | 受伤不扣血（`health` 不变） | ENT-05、E2E-A7 |
| NC-32 | `INVULN_MS = 0`（无无敌帧） | ENT-06 |
| NC-33 | `health == 1` 受伤不进 `gameover` | ENT-07、UI-06 |
| NC-34 | 敌人无视平台边界巡逻（穿墙/悬空） | ENT-08、LVL-08 |
| NC-35 | 事件不入队（`drainEvents` 永远空）或事件载荷缺字段 | ENT-10、AUD-01、TIM-05 |
| NC-36 | 检查点不记录序号（`checkpointIndex` 恒 −1） | CP-01/02、LVL-11 |
| NC-37 | 重生固定回出生点（忽略检查点） | CP-03 |
| NC-38 | 删除 `goal.r` 或把 `platforms` 减到 5 块 | LVL-01/05 |
| NC-39 | 把 `P09.x` 改成 61（P08→P09 间隙 2.5→5.0） | LVL-02 |
| NC-40 | 把 `P05.y` 改成 1.7（高差 +1.7） | LVL-03 |
| NC-41 | 把 `P02.x` 改成 12（与 P03 投影重叠） | LVL-04 |
| NC-42 | 把 `spawn` 放进终点区 | LVL-06 |
| NC-43 | 把某金币 `y` 抬高 +4 | LVL-07 |
| NC-44 | 把 `E1.y` 改成 2.5（敌人悬空） | LVL-08 |
| NC-45 | 把 CP2 移回 `(67.5, 2.4, 2)`（贴在 E2 巡逻线上） | LVL-09 |
| NC-46 | 把 P08→P09 间隙改 5 m（bot 不可达） | LVL-10 |
| NC-47 | 把 spawn 放在 P01 边缘外（A7 按住 d 后位移 < 0.05 m） | LVL-13 |
| NC-48 | 在 CP1 重生点旁 0.5 m 放一枚金币 | LVL-14 |
| NC-49 | 音频初始化后不标记 `available/unlocked` | AUD-02 |
| NC-50 | 静音不写 sessionStorage（刷新即丢失） | AUD-03 |
| NC-51 | 音频不可用走 `console.error` | AUD-04、E2E-A1 |
| NC-52 | 标题层暂停模拟（`step` 不推进） | UI-01/02、E2E-A1、v1 A7 |
| NC-53 | won 后仍推进时间/响应输入 | UI-03/04、TIM-02/03 |
| NC-54 | HUD 用独立计数器而非快照 | UI-05、E2E-A6/A7 |
| NC-55 | 人为降帧（渲染循环里空转 60 ms） | PERF-01（警报） |
| NC-56 | 平台不合并（每块 + lip 各自 Mesh），drawCalls > 120 | PERF-02、ART-03 |
| NC-57 | 放入一个 3 MiB 的 GLB | PERF-03 |
| NC-58 | 胜利判定放在坠落判定之前 | TIM-04、v1 A2b |
| NC-59 | 同 tick 事件顺序反转（先 checkpoint 后 coin） | TIM-05 |
| NC-60 | 去掉 `MAX_FRAME_DT` 钳制 | TIM-06 |
| NC-61 | `dt` 清洗把 `0 < dt < FIXED_DT` 抬到 `FIXED_DT` | TIM-07/08、FEEL-11 |
| NC-62 | 重生用 `> RESPAWN_DELAY` 且 tick 计数错位（61→62） | TIM-10 |
| NC-63 | 在 `src/sim/**` 里 `import * as THREE from 'three'` 或 `Date.now()` | CON-01 |
| NC-64 | `createWorld` 直接改写入参 `level` | CON-02 |
| NC-65 | 快照漏掉 `eventsDropped` 或返回内部对象引用 | CON-03 |
| NC-66 | 非法关卡不抛错（返回空世界） | CON-04 |
| NC-67 | 缺 `coins` 时崩溃 | CON-05 |
| NC-68 | `package.json` 新增 `cannon-es` | CON-07 |
| NC-69 | 修改 `three.module.js` 一个字节（不更新 MANIFEST） | CON-08 |
| NC-70 | `index.html` 引入 CDN 字体或远程脚本 | CON-10、E2E-A1 |
| NC-71 | 去掉事件队列上限（无界增长） | CON-11 |
| NC-72 | 修改 `specs/1/acceptance/**` 任一文件 | R-01（MANIFEST 校验失败即 reject） |
| NC-73 | `FOV_VERTICAL = 65`（或相机参数未接入 ProjectionCamera） | CAM-01 |
| NC-74 | 去掉静止死区：速度 0 时仍 `atan2(vx,vz)` 驱动 yaw（→ 漂移到 0） | CAM-05 |
| NC-75 | `DISTANCE_H = 3`（相机拉近） | CAM-02 |
| NC-76 | 从 `CAMERA_TUNING` 删掉 `LEAD_DISTANCE` 键 | CAM-TUNE |
| NC-77 | 在 `src/sim/**` 引入 `Math.random()` | CON-01（源码扫描）、CON-06（确定性） |
| NC-79 | 删除踩踏判定（敌人接触一律按受伤处理） | ENT-04 |
| NC-80 | 重生位置加 `+0.5` 竖直偏移 | CP-04 |
| NC-81 | 在任一 `tests/unit/**` 或 `specs/6/acceptance/**` 加 `test.skip` | CON-12 |

> NC 编号跳过 78（预留给「相机 lead 与距离耦合」的细分负控，本版不需要）。

**负控最小集合（TR1 必跑，至少）**：NC-01、NC-06、NC-09、NC-13、NC-20、NC-31、NC-36、NC-39、NC-52、NC-63。
其余负控由各 DEV 卡自验时跑，结果写 `report.json`。

---

## 6. 判定规则（verifier 用）

### 6.1 PASS 必须同时满足

1. `make verify`（无 TESTS 过滤）退出码 0，`VERIFY.log` 首行 `exit=0`。
2. §3 中所有 **G** 判据绿；R-01 = v1 A1–A7 **11/11**。
3. `shasum -a 256 -c MANIFEST.sha256`（`specs/1/acceptance`）全部 OK —— 冻结基线未被改动。
4. §5 最小负控集合逐条复现为红（记录命令、退出码、失败断言）。
5. 证据齐：`artifacts/e2e-a10-visual.png`、`artifacts/metrics-*.json`、`report.json`。
6. `report.json` 含 `jumpModel`、偏离项（含契约 §3.3 回退路径）、负控结果、PERF 三次中位数、LVL-12 金币实得数。

### 6.2 REJECT 的任一条件

- 任一 G 判据红；
- 任一负控**未变红**（测试无效）；
- `specs/**/acceptance/**` 被修改或 MANIFEST 校验失败；
- `report.json` 缺少 `jumpModel` 或与实现不一致；
- 用「跳过/只看/待办」（`skip`/`only`/`todo`）绕过判据。

### 6.3 `report.json` 最小字段

```json
{
  "card": "TR1",
  "commit": "<sha>",
  "jumpModel": "continuous|quantized",
  "deviations": [{ "contract": "§3.3", "what": "...", "why": "...", "approvedBy": "ADR/architect" }],
  "negativeControls": [{ "id": "NC-06", "target": "FEEL-08", "result": "red", "exit": 1 }],
  "perf": { "runs": [33.1, 30.2, 31.4], "medianP95": 31.4, "drawCallsMax": 42, "trianglesMax": 18400 },
  "level": { "platforms": 19, "coins": 31, "enemies": 3, "checkpoints": 3, "botCoins": 31, "botElapsedMs": 0 },
  "artifacts": { "screenshot": "artifacts/e2e-a10-visual.png", "metrics": "artifacts/metrics-1.json" }
}
```

### 6.4 不可自动化项（交 UAT1 / 人工 review）

| 项 | 判定方式 | 记录 |
|---|---|---|
| 手感、相机舒适度、难度、敌人公平性 | DSN2 §12.2 A–H，平均 ≥4.0，D/E 各 ≥4，任何一项不得 1 | UAT1 表 |
| 关卡节奏、路线可读、检查点位置 | DSN1-B §11.1 A–H，平均 ≥4.0，A/B/D 各 ≥4，时长 ∈ [120,240] s | UAT1 表 |
| 美术可读性、角色辨识、金币可见性 | DSN1-A §13 A–G，平均 ≥4.0，A/C/D/E 各 ≥4 | UAT1 表 + 截图 |
| 1080p ≥58 fps | `metrics()` 采样 + 实机观察 | UAT1 记录 |
| FF/Safari 冒烟 | UAT1 人工 | UAT1 记录 |
| 许可页面核实、任天堂近似判定 | 人工 review `assets/credits.json` + 设计文档禁令 | 评审记录 |

---

## 7. TR1 test-run 执行清单

### 7.1 前置检查

```bash
git status --porcelain                 # 记录工作区状态；不得有 specs/** 改动
node --version                         # 期望 v22.x（当前 22.23.5）
python3 -c "import playwright; print('pw ok')"
cd specs/1/acceptance && shasum -a 256 -c MANIFEST.sha256 && cd -
```

### 7.2 执行顺序（必须按此顺序；最后一步保留 VERIFY.log）

| 步 | 命令 | 期望 | 记录 |
|---|---|---|---|
| 1 | `make verify TESTS="specs/1/acceptance/a1_reach_goal.test.js specs/1/acceptance/a2_fall_respawn.test.js specs/1/acceptance/a3_collision.test.js specs/1/acceptance/a4_frame_independence.test.js specs/1/acceptance/a5_input_edges.test.js specs/1/acceptance/a6_restart.test.js specs/1/acceptance/a7_browser_boot.test.js"` | 11/11 | 基线未回归 |
| 2 | `make verify TESTS=tests/unit/contract.test.js` | 绿 | CON-01..12、PERF-03、ART-05 |
| 3 | `make verify TESTS=tests/unit/feel.test.js` | 绿 | FEEL-01..13、IN-03 |
| 4 | `make verify TESTS=tests/unit/input-latch.test.js` | 绿 | IN-01/04 |
| 5 | `make verify TESTS=tests/unit/camera.test.js` | 绿 | CAM-01..09、CAM-TUNE |
| 6 | `make verify TESTS=tests/unit/entities.test.js` | 绿 | ENT-01..10、CP-01..04 |
| 7 | `make verify TESTS=tests/unit/events.test.js` | 绿 | TIM-*、CON-11 |
| 8 | `make verify TESTS=tests/unit/level-design.test.js` | 绿 | LVL-01..09、LVL-14 |
| 9 | `make verify TESTS=tests/unit/bot-level1.test.js` | 绿 | LVL-10/11/12 |
| 10 | `make verify TESTS="specs/6/acceptance/e2e_a1_boot.test.js ... e2e_a10_visual.test.js"` | 全部 `OK` | E2E-A1..A10 |
| 11 | 负控最小集合（§5） | 每条 exit≠0 | `report.json.negativeControls` |
| 12 | 连跑 3 次第 7/10 步 | 结果一致 | 确定性 |
| 13 | `make verify`（无过滤） | `exit=0` | **最终 VERIFY.log** |

### 7.3 通过标准

- 步骤 1–13 全部满足期望；`VERIFY.log` 首行 `exit=0`；
- `report.json` 字段完整（§6.3）；
- 截图与指标文件存在且 sha256 记入报告；
- 任何一步失败：**归因**（本次改动 / 既有缺陷 / 环境），不得通过修改冻结验收或降低容差绕过；
  未归因的失败按 reject 处理。

### 7.4 常见陷阱（TR1 执行者必读）

| 陷阱 | 规避 |
|---|---|
| `make verify CARD=21` 不会只跑第 21 张卡 | 用 `TESTS=` |
| `make verify` 覆盖 `VERIFY.log` | 最后一次跑完整命令 |
| 浏览器测试在无 GPU 环境慢或抖动 | 先跑 Node 层定位；浏览器失败记录帧时间与 p95 |
| 30 Hz 下输入粒度 4 tick（DSN2 R-8） | 土狼/缓冲断言按 120 Hz；30 Hz 只跑 A4 等价 |
| `specs/6/acceptance/**` 尚不存在 | 由冻结方先产出；缺失时 TR1 判「不可执行」而非「通过」 |
| `tests/unit/*.test.js` 默认发现顺序不确定 | 各判据文件互相独立，不共享全局状态 |

---

## 8. DEV 卡验收标准 → 测试 ID 映射（完整性检查）

| 卡 | 验收标准（`specs/6/graph.json`） | 覆盖判据 |
|---|---|---|
| DEV1 | 土狼/缓冲/可变跳高有自动化测试 | FEEL-06/07/08/09 |
| DEV1 | 30/144 Hz 同输入位置差 ≤0.05 m | FEEL-11（v1 A4） |
| DEV1 | 输入到模拟更新无丢帧 | IN-01、IN-02、TIM-08 |
| DEV2 | 阻尼/前瞻可配置 | CAM-TUNE、CAM-03 |
| DEV2 | 遮挡回退且不穿墙 | CAM-06、CAM-09 |
| DEV2 | Playwright 断言相机随玩家变化 | E2E-A3、E2E-A4 |
| DEV3 | idle/run/jump/fall 按状态切换 | ART-02、ART-07、E2E-A5 |
| DEV3 | 许可记录在 `docs/design` | ART-05、CON-09（+ §6.4 人工） |
| DEV3 | 无外部 CDN 请求 | CON-10、E2E-A1 |
| DEV4 | 金币计数/拾取音效/特效 | ENT-01/02、AUD-01、E2E-A6 |
| DEV4 | 踩踏击杀、接触受伤 +1.5 s 无敌 | ENT-04/05/06、E2E-A7 |
| DEV4 | 受伤/重生可从 snapshot 读取 | ENT-05/07、CP-03 |
| DEV5 | level1 可加载，6+ 平台/金币/敌人/检查点/终点 | LVL-01..09、LVL-13 |
| DEV5 | 检查点重生与终点胜利可测 | CP-01..04、UI-03 |
| DEV5 | bot 180 s 内通关 | LVL-10/11/12 |
| DEV6 | 音效可播放且可静音 | AUD-01/02/03 |
| DEV6 | HUD 金币/时间/生命来自 snapshot | UI-05、E2E-A6/A7 |
| DEV6 | 开始/胜利/重开流程可操作 | UI-01..04/06、E2E-A8 |
| epic | Playwright A1–A10 全绿 | E2E-A1..A10 |
| epic | 1080p 60 fps | PERF-01/02 + PERF-04（人工） |
| epic | 一关 2–4 分钟可通关 | LVL-10 + UAT 时长 |
| epic | 人工 playtest ≥4/5 | §6.4（UAT1） |
| R1 | 输入到画面反馈 ≤2 帧 | IN-02 |
| R3 | 敌人巡逻不穿墙 | ENT-08、LVL-08 |
| R4 | 关卡 JSON 可加载 | LVL-01 |

---

## 9. 已知歧义与需上游裁决项

这些不是本矩阵的缺陷，是**上游文档之间的冲突或不可执行处**。TD1 不擅自改契约；
每条给出「本矩阵采用的默认口径」，上游裁决后以裁决为准。

| # | 问题 | 本矩阵默认 | 受影响判据 |
|---|---|---|---|
| F1 | epic 写「Playwright A1–A10 全绿」，但 v1 的 A1–A6 是 Node 测试；编号会撞车 | 新增 `E2E-A1..A10` 专指浏览器套件（§4），v1 编号不动 | E2E-*、R-01 |
| F2 | DSN1-B §7.3 的检查点—敌人距离是**中心距**（CP2=3.45 m），AABB 扫掠是 2.55 m | 测试用 AABB 扫掠；两种口径当前都 >1.0 m，不影响布局 | LVL-09、NC-45 |
| F3 | 敌人巡逻状态不在 `snapshot()`/`view()` 中（契约未暴露）；「不穿墙」无法从公开面验证 | 要求 S5（`world.enemies` 文档化形状，仅 Node 可读）；DEV4 拒绝时改用 ENT-08 的行为回退断言（弱） | ENT-08、LVL-08 |
| F4 | 契约只规定加载时 `ui.phase='title'`，未规定 `restart` 后的 phase | 默认 `playing`（不再显示标题） | UI-04 |
| F5 | 契约 §2.2 称重生「恰好第 60 次调用完成」，浮点累加下可能是第 61 次 | 断言集合 {60, 61}；建议实现用整数毫秒累加 | TIM-10 |
| F6 | 遮挡回退在真实 `level1.json` 中无可用几何（平台太矮），浏览器无法直接复现 CAM-06 | 相机判据优先 Node（S3）；E2E-A4 需 `?level=` 或 fixture 支持，不提供则该条降级为 Node-only 并记录 | CAM-06/09、E2E-A4 |
| F7 | ADR D3 与 DSN1-A §6.4 写 `view().assets.character`，契约 §8.1 写 `view().character.assets.character` | 以契约为准；建议 architect 修正文档漂移 | ART-01/08 |
| F8 | 契约 §5.3 踩踏条件「玩家底部 ≥ 敌人中心高度」对极高下落速度可能先穿透再判定（未定义扫掠） | 判据只覆盖 ≤12 m/s 下落（跳跃可达范围），更高速度记为未定义 | ENT-04 |
| F9 | `view().hud` 只规定「已格式化文本」，未规定格式 | 测试只做数值解析比对（`parseFloat`），不匹配格式 | UI-05 |
| F10 | DSN1-B §7.1「金币 y ≤ 所在平台顶面 + 2.4」对跨间隙的弧线金币没有「所在平台」 | 采用「存在水平 2.5 m 内平台且 y ≤ top+2.4」 | LVL-07 |
| F11 | 契约 §9.3 说实体状态「存在 `world`」但未冻结字段名 | S5 提出文档化形状；不影响公开契约 | ENT-08 |
| F12 | `v2-snapshot.schema.json` 只 required 5 个 v1 字段，`additionalProperties:false` 下 v2 字段可省略 | 按契约 §2.3 要求 v2 字段**全部存在**（测试依赖 `hangTimeMs/jumpBufferMs` 等） | CON-03 |
| F13 | `tests/unit/**` 与 v2 验收路径尚未存在；冻结方定稿可能改名 | 本文件路径为建议；TR1 以实际冻结路径为准，缺失即「不可执行」 | 全部证据命令 |

---

## 10. 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初版：分层/门禁、12 组 70+ 条判据（G/W/T + 证据 + 负控）、E2E-A1..A10、负控目录 80 条、判定规则、TR1 执行清单、DEV 覆盖映射、13 条上游歧义；逐条复核负控有效性后修正 6 处映射（FOV/距离/死区/可配置/踩踏/无检查点/确定性/Skip） | test-designer (TD1 / #21) |
