# 18 关卡 1、检查点与终点

> 上游 story #17：`specs/17/spec.md`

# 17 关卡 1、检查点与终点（R4）

- 状态：draft
- 规格版本：1
- 负责人：BA
- 上游权威（只读，按优先级）：`docs/contracts/v2-sim-contract.md` + 两个 schema > `docs/test_cases/v2-acceptance.md`（TD1）> `docs/design/level1.md`（DSN1-B）> 本文件
- 本卡身份：story R4（`specs/6/graph.json`），下游实现卡 DEV5（#18）

> 本文件只定义「什么算对」，不定义实现方式。契约已冻结的部分本文件不复述、不改写；
> 与本文件冲突时以契约为准（契约冲突需新 ADR）。

## 问题

- 当前 `assets/levels/level1.json` 仍是 v1 的 6 块平台直线（x 约 −2…38，`goal` 在 x=28），
  没有 `id`/`name`/`coins`/`enemies`/`checkpoints`；按 DSN1-B 的目标（19 平台、18 跳、
  3 敌人、3 检查点、31 金币、x ∈ [−5,145]）还差整关。
- 模拟核心没有检查点概念：`createWorld` 不产出 `checkpointIndex`，重生目标固定是
  `level.spawn`（`src/sim/index.js` 的 `resetToSpawn`）；快照里没有 `health`、`coins`、
  `checkpointIndex`、`goal.reached`，因此「失败回到最近检查点」「检查点/终点状态可测」
  这两条验收方向现在**无法表达**，也无人能判断对错。
- 现有 v1 验收 A1 用的是测试内联的 `FLAT` 关卡，不读 `level1.json`；而 A7 从 `spawn`
  按住 `d` 600 ms 断言位移 > 0.05 m —— 换掉 `level1.json` 会直接影响 A7，这条回归现在
  没有任何人负责守住。

## 目标

- `assets/levels/level1.json` 能通过 `v2-level.schema.json` 加载，包含出生点、平台路径、
  金币、敌人、检查点、终点区域；关卡几何满足契约 §7 与 DSN1-B §6 的全部门禁。
- 一关的**失败路径**成立：坠落或受伤一律回到**最近已激活的检查点**；从未激活检查点时
  回到出生点（v1 A2 语义不变）；金币与已击杀敌人**不**因重生恢复，`restart` 才全恢复。
- 检查点与终点状态可从 `snapshot()` 读取：`checkpointIndex ∈ {-1,0,1,2}` 且单调不减，
  `goal.reached` 在进入终点区域后为 `true`，`state` 为 `won` 后时间冻结。
- 确定性 bot 在 180 s 模拟时间内从出生点走到终点并 `state === 'won'`，全程
  `checkpointIndex` 不倒退。
- v1 冻结基线（`specs/1/acceptance/**`，A1–A7 共 11 个测试 + `MANIFEST.sha256`）在本卡
  完成后保持一致全绿——包括「换掉 `level1.json` 后 A7 仍通过」。

## 非目标

- 多关卡、关卡选择、关卡编辑器、分支路线、隐藏关、计时挑战、排行榜、存档。
- 移动平台、斜坡、可破坏物、刚体堆叠（ADR 0001 D2 已排除）。
- 新增动作：二段跳、冲刺、滑铲、抓边。关卡**不得**依赖这些动作才能通过。
- 敌人 AI 增强（追击、飞行、Boss）；本卡只消费 DEV4 提供的往返巡逻敌人。
- 关卡美术、贴图、光照、描边（DSN1-A / DEV3 范围）。
- 相机行为与手感参数（R1/R2 范围）；音效、HUD、开始/胜利界面（R5/DEV6 范围）。
- 检查点 UI 提示、过场动画、文本叙事。
- 性能指标与体积门禁（PERF-* / CON-*，TR1 范围）；本卡只要求不劣化到违反它们。
- **重写或调整 `docs/contracts/**`**：契约已冻结，本卡只能在其内工作。

## 场景

### S1 正常路径：关卡数据可加载且结构达标

- Given `assets/levels/level1.json` 被替换为本卡的关卡数据
- When 用 `v2-level.schema.json` 校验，并用它 `createWorld` 建立世界
- Then 校验通过且不抛 `LevelError`；平台 ≥ 6、金币 ≥ 10、敌人 ≥ 1、检查点 ≥ 1、
  `goal.r > 0`；初始快照满足 `levelId === 'level1'`、`checkpointIndex === -1`、
  `goal.reached === false`、`state === 'running'`、`coins === 0`

### S2 正常路径：bot 在 180 s 内通关

- Given 关卡按 S1 加载，bot 是「朝下一平台中心推进 + 边缘起跳 + 遇敌侧移绕行」的
  确定性纯函数（不读 `Math.random` / `Date`）
- When 以固定 1/120 s 步长推进，最多 180 × 120 tick
- Then `state === 'won'`；`elapsedMs ≤ 180000`；全程 `checkpointIndex` 单调不减且到终点
  时为 2；结束时记录 `elapsedMs`、`coins`、`respawns` 供报告使用
- 边界：被 E2/E3 时机门撞到属于**允许**路径——bot 可以硬闯、扣血、回检查点后继续，
  只要仍在 180 s 内到达终点即算通过

### S3 边界：坠落/受伤回到最近检查点（含无检查点）

- Given 玩家已依次激活 CP1、CP2（`checkpointIndex === 1`）
- When 玩家下落到 `y < -10`（或接触敌人受伤）
- Then 进入 `respawning`（受伤则保持 `running`）；0.5 s 后位置等于 CP2 重生点
  `{65, 3.2, 4.5}`、速度全 0、`respawns` +1、`coins` 与已击杀敌人状态不变
- 边界：若 `checkpointIndex === -1`（从未激活），坠落重生位置必须等于 `level.spawn`，
  与 v1 A2 完全一致

### S4 边界：检查点顺序与单调性

- Given 检查点按 x 升序排列（CP1→CP2→CP3）
- When 玩家依次走入三个检查点的 `r` 范围；然后回跑经过 CP1；最后跳过 CP2 直接走进 CP3
- Then `checkpointIndex` 依次为 0、1、2；回跑 CP1 不降低序号；跳过 CP2 时序号按契约
  `max(当前, 本次序号)` 前进（不要求逐个激活）；每次首次激活发一次
  `{type:'checkpoint', index}`，重复经过不再发

### S5 边界：关卡几何门禁（正向断言 + 可复现的负控）

- Given 关卡平台按 x 升序、金币/敌人/检查点按 DSN1-B §7 规则摆放
- When 用几何复算测试逐条检查
- Then 全部成立：
  - 相邻平台（按 x 排序的每一对）**边到边**水平间隙 = `hypot(max(0,dx), max(0,dz))`
    ≤ 3.5 m，顶面高差 ≤ 1.2 m，间隙 > 0（不重叠）
  - 每枚金币存在水平 2.5 m 内的平台，且 `coin.y ≤ 该平台顶面 + 2.4`
  - 每枚金币距任一检查点重生点 > 0.9 m
  - 每个敌人 `from.y − half.y == 所在平台顶面`（±0.01），巡逻 AABB（`min/max(from,to) ± half`）
    在平台内且四边余量 ≥ 0.5 m，`speed ≤ 3.0`
  - 每个检查点中心在平台顶面上（±0.01）且水平在平台内；重生点 `{x, y+0.8, z}`
    到每条敌人巡逻 AABB 的扫掠距离 > 1.0 m；相邻检查点间距 ≤ 60 m

### S6 边界：金币与敌人不随重生恢复

- Given 玩家已拾取至少 1 枚金币、已踩死至少 1 个敌人
- When 玩家坠落重生 / 受伤回检查点 / 再走回原处
- Then `coins` 保持、该金币不可再次拾取、死敌不复活且不再造成碰撞；按 `restart` 后
  `coins === 0` 且金币与敌人全部恢复

### S7 边界：v1 冻结基线不回归

- Given `assets/levels/level1.json` 已被本卡替换
- When 运行 v1 冻结验收 A1–A7、并校验 `specs/1/acceptance/MANIFEST.sha256`
- Then 11/11 通过、`make verify` 首行 `exit=0`、MANIFEST 全部 `OK`；其中 A7 在浏览器中
  从新 `spawn` 按住 `d` 600 ms 后位移 > 0.05 m（即新出生点必须在可站立平台上方且不在
  终点区内）

## 验收草案

> 场景与判据的对应：S1→A1；S2→A2/A3；S3→A4/A5/A6；S4→A7；S5→A8；S6→A9；S7→A10。
> A11 是人工证据项（N，非门禁）。以下文件路径按 TD1 §2 的约定书写；冻结时以
> `specs/17/acceptance/**` 的实际文件名为准。

| # | 判据 | 怎么验 |
|---|---|---|
| A1 | `level1.json` 通过 `v2-level.schema.json`；平台 ≥6、金币 ≥10、敌人 ≥1、检查点 ≥1、`goal.r > 0`；`createWorld` 不抛错；初始快照 `levelId==='level1'`、`checkpointIndex===-1`、`goal.reached===false`、`coins===0` | `tests/unit/level-design.test.js` + `tests/unit/contract.test.js`；负控：删 `goal.r` 应抛 `LevelError` |
| A2 | bot 以 1/120 推进 ≤180×120 tick 后 `state==='won'` 且 `elapsedMs ≤ 180000`；输出 `{state, elapsedMs, coins, respawns}` | `make verify TESTS=tests/unit/bot-level1.test.js`；负控：把 P08→P09 间隙改成 5 m 应变红 |
| A3 | bot 全程 `checkpointIndex` 单调不减；到达终点时 `checkpointIndex === 2` | 同上（bot 运行器逐 tick 采样） |
| A4 | 激活到 CP2 后坠落：进入 `respawning`，第 60 或 61 次 `step(...,1/120)` 后位置 == `{65,3.2,4.5}`（±0.001）、速度全 0、`respawns` 从 0 变 1、`coins` 不变 | `tests/unit/entities.test.js`（或 `level-checkpoint.test.js`）；负控：重生忽略检查点、固定回出生点 |
| A5 | 从未激活检查点时坠落：重生位置 == `level.spawn`，与 v1 A2 语义一致 | `specs/1/acceptance/a2_fall_respawn.test.js` 保持绿 + 同一文件内新增断言 |
| A6 | 接触敌人受伤：`health` −1、位置回到最近检查点重生点、`invulnerableMs ≈ 1500`、`state` 保持 `running`；`checkpointIndex === -1` 时回到出生点 | `tests/unit/entities.test.js`；负控：受伤后留在原地 |
| A7 | 依次走入 CP1/CP2/CP3 后 `checkpointIndex` 为 0/1/2；回跑 CP1 不降低；`drainEvents()` 每次首次激活含一次 `{type:'checkpoint', index}` 且无重复 | `tests/unit/entities.test.js`；负控：`checkpointIndex` 恒 −1 |
| A8 | 按 x 排序的每一对相邻平台：间隙 ≤3.5、高差 ≤1.2、间隙 >0；金币距最近平台 ≤2.5 且 `y ≤ 顶面+2.4`、距任一检查点重生点 >0.9；敌人底面贴顶面 ±0.01、巡逻 AABB 余量 ≥0.5、速度 ≤3.0；检查点重生点距敌人巡逻 AABB 扫掠 >1.0、相邻检查点间距 ≤60 | `tests/unit/level-design.test.js`；负控三条：`P09.x→61`、`P05.y→1.7`、CP2 移回 `(67.5,2.4,2)`，每条各自变红 |
| A9 | 拾取金币并踩死敌人后坠落/受伤回检查点：`coins` 不变、该金币不可再拾取、死敌不复活；`restart` 后 `coins===0` 且金币与敌人全部恢复 | `tests/unit/entities.test.js`；负控：重生时恢复金币 / `restart` 不恢复 |
| A10 | v1 冻结验收 A1–A7 为 11/11，`make verify` 首行 `exit=0`，`cd specs/1/acceptance && shasum -a 256 -c MANIFEST.sha256` 全部 OK；A7 对新 `level1.json` 仍通过 | `make verify` + `shasum -c`；负控：把 `spawn` 放到 P01 水平范围外，A7 应失败 |
| A11 | **（N，非门禁）** 一次完整通关 `elapsedMs` 三次取中位数 ∈ [120,240] s，并记录 `respawns`、`coins` | UAT1 记录表（DSN1-B §8.3 格式）+ 对记录文件做中位数计算，不由自动测试判定 |

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 必须逐字采用 DSN1-B §7 的 19 平台布局吗？ | 不必须。布局是**候选**；硬约束是 A1 的计数阈值与 A8 的全部几何门禁。若实测某跳不可达而移动平台，必须同时更新 DSN1-B §6.3 的实测表并让 A2/A8 继续绿 |
| Q2 | 「一关 2–4 分钟」是否作为本卡的自动化门禁？ | 不作为。自动化门禁只有 bot 180 s（A2）；时长交 UAT1 人工判定（A11，N） |
| Q3 | 金币数量必须是 31 吗？ | 不是。门禁是 ≥10（A1）；31 是设计目标，实际值与 bot 实得数写入 `report.json`，漏币不算失败 |
| Q4 | 敌人数量/位置锁死为 E1/E2/E3 吗？ | 锁 3 个敌人（DSN1-B §7.2 的位置值为默认）；移动位置时 A8 的贴地/余量/速度/离检查点距离门禁不变 |
| Q5 | 检查点重生时是否重置朝向、相机、`elapsedMs`？ | 只保证位置 = `{x, y+0.8, z}`、速度 0、`respawns`+1；`elapsedMs` 不重置（DSN1-B §8.3：时长含死亡时间）；朝向/相机不在本卡范围 |
| Q6 | 检查点需要可见标志物或激活反馈吗？ | 需要一个可辨识的场景标志（玩家否则不知道检查点在哪），但不做 UI 文字/音效（R5 范围）；可测面只有 `checkpointIndex` 与 `checkpoint` 事件 |
| Q7 | 关卡 `name` 用中文（如「晨光群岛」）可以吗？ | 可以。schema 只要求非空字符串；`id` 必须是 `^[a-zA-Z0-9_-]+$`，固定 `level1` |
| Q8 | 检查点可以乱序激活（跳过 CP1 直接到 CP2）吗？ | 可以，按契约 `max(当前, 本次序号)`；A7 的「跳过 CP2 直接进 CP3」即为该口径 |
| Q9 | `docs/design/level1.md` 头部写「父需求 R2」，而 `specs/6/graph.json` 中 DSN1 父卡为 R2、关卡内容归属 R4/DEV5，是否冲突？ | 视为文档笔误，不阻塞；以 graph/board 的 R4 为准，本文件不改该文档 |

## 爆炸半径

- `assets/levels/level1.json`（本卡的核心产物：整关数据）
- `src/sim/level.js`（关卡加载/归一化/`LevelError`；若该文件不存在则由实现方新建）
- `src/sim/index.js`（检查点激活与重生目标、`goal.reached`、快照新增字段的数据来源）
- `src/sim/entities.js`（金币/敌人的世界状态与「重生不恢复」语义；与 DEV4 共享，本卡只消费）
- `tests/unit/level-design.test.js`、`tests/unit/bot-level1.test.js`、`tests/unit/bot-level1.bot.mjs`
- `docs/design/level1.md`（仅在调整平台时更新 §6.3 实测表，不改设计口径）
- **只读，MUST NOT 修改**：`specs/1/acceptance/**`（含 MANIFEST）、`specs/17/acceptance/**`
  （冻结后）、`docs/contracts/**`、`docs/adr/**`

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初稿：7 个场景、11 条验收（A1–A10 门禁 + A11 人工证据）、9 条开放问题、非目标与爆炸半径 | BA (R4 / #17) |

## 本卡验收判据

- level1 可加载，含 6+ 平台/金币/敌人/检查点/终点
- 检查点重生与终点胜利可测
- bot 180s 内可通关
