# 10 实现胶囊控制器与手感

> 上游 story #8：`specs/8/spec.md`

# 8 R1 角色控制器与手感（epic 6 / v2 垂直切片）

- 卡片：8（graph 卡 R1，"角色控制器与手感"）
- 状态：draft（待冻结）
- 规格版本：1
- 负责人：BA
- 日期：2026-11-20

> **上游权威（只读，按优先级）**
>
> 1. `docs/contracts/v2-sim-contract.md`（冻结：§3 输入、§4 判定顺序、§6.1 参数表、§6.2 运动模型）
> 2. `docs/adr/0001-render-physics-assets.md`（I1–I10、D2 控制器、NFR-1/2/3）
> 3. `docs/design/game-feel.md`（DSN2：派生值、A4 量化分析、§10 断言表）
> 4. `docs/test_cases/v2-acceptance.md`（TD1：FEEL-*、IN-* 判据与负控）
> 5. `specs/1/acceptance/**`（v1 冻结基线，**一字不改**，必须保持全绿）
>
> 本文件只定义"什么算对"，不指定实现。手感数值以契约 §6.1 的**发布值**为准，本文件不
> 重复定义参数表；文中出现的具体数字都是这些发布值在 120 Hz 固定步长下的推导结果。
> 若实现需要偏离契约数值，走契约修订（新 ADR），不在本卡范围内。

---

## 问题

- 当前控制器是 v1 MVP 的"直接赋速"：`src/sim/index.js:85-88` 每 tick 令
  `vx = 方向 × MOVE_SPEED`、`vz` 同理。没有加速度、没有摩擦、没有空中控制，
  松手即停、反向瞬变——"手感"无从谈起，也无法调。
- 跳跃只有单一固定初速度（`src/sim/index.js:91-95`）；没有土狼时间、没有跳跃缓冲、
  没有可变跳高。
- `snapshot()` 只有 v1 的五个字段，没有 `hangTimeMs` / `jumpBufferMs` 可读，
  土狼与缓冲无法被自动化断言。
- 输入层按渲染帧采样（`src/main.js:83` 调 `toInput(pressed)`），
  `src/input/keys.js` 只有 `toInput`、没有按下沿锁存：keydown 与 keyup 落在
  同一渲染帧之间时这次按键直接丢失，144 Hz 下更明显（违反 NFR-3）。
- 本卡此前没有规格文档，DEV1 没有"什么算对"的依据，冻结方也无法起草 `acceptance/`。

## 目标

完成后，以下事实可被自动化观测（不依赖主观描述）：

- **平地步感**：从静止按住方向键，水平速度在约 0.1 s 内逼近上限、第 3 tick 时已明显
  不再是 0，但**不是**瞬间满速；满速松手后约 0.08 s 停稳且有一段可测的滑行。
- **满跳可预测**：满跳顶点约 1.58 m、平地滞空约 86 tick，落地时精确停到平台顶面。
- **空中控制**：空中仍能改变水平速度，满速跳跃中反向约 0.17 s 可把水平速度降到 0。
- **可变跳高**：轻点与长按的跳高可区分、可预测，同一输入重跑结果一致。
- **土狼时间**：走出平台边缘后 100 ms 内仍可起跳，超过窗口不可。
- **跳跃缓冲**：落地前 100 ms 内按下的跳键不会丢，落地当 tick 自动起跳；更早按下则失效。
- **帧率无关**：同一输入在 30 Hz 与 144 Hz 下推进 2 s，位置差 ≤ 0.05 m；v1 A4 保持通过。
- **输入不丢 + 反馈时延**：同一帧内的按下/松开仍被消费；按键到 `snapshot()` 反映
  ≤ 2 个渲染帧。
- **不破坏冻结基线**：`specs/1/acceptance/**` 不修改，A1–A7 保持 11/11。

## 非目标

- 二段跳、墙跳、爬墙、冲刺、攀爬、游泳、载具、载具式惯性。
- 斜坡、移动平台、可破坏物、刚体堆叠（ADR D2 已排除，关卡不得依赖）。
- 手柄、触屏、震动、鼠标视角；相机行为属于 R2（DEV2），本卡只要求模拟层可测。
- 角色模型、骨骼动画、美术资源（R2 / DEV3）。
- 金币、敌人、受伤、生命值、无敌帧（R3 / DEV4）。
- 关卡内容、检查点、终点布局（R4 / DEV5）。
- 音效、HUD、开始/胜利界面（R5 / DEV6）。
- 对角线速度归一化（待决 D-1，需要 ADR；本卡按契约不归一化）。
- 手感数值相对契约 §6.1 发布值的调整（需契约修订；本卡验收值即发布值）。
- 1080p 60fps、包体、加载时间等性能硬指标（属 epic / NFR-4，不在本卡验收）。
- 浏览器兼容性扩展（仍为最新 Chrome / Firefox / Safari）。
- 修改 `specs/1/acceptance/**`、`docs/contracts/**`、`.github/**`、`.claude/**`、`CLAUDE.md`。

## 硬约束（来自冻结契约，本卡不得改变）

- 模拟只按固定步长 `1/120 s` 推进；渲染 dt 只决定本次跑几个 tick，不进入物理公式。
- `src/sim/**` 不依赖 DOM / WebGL / three / 时间源 / 随机源，Node 可直接导入。
- 水平运动是"目标速度 + 加速度逼近"：左右同时按下时目标速度为 0。
- 不允许出现契约参数表之外的魔法数。
- v1 的 `state` 三值语义与 `snapshot()` 既有字段语义不变。

## 场景

### S1 正常路径：平地加速、满速与急停

- Given 一块顶面 y=0 的平台，玩家位于 (0, 0.8, 0)、速度为 0
- When 按住右键持续 120 tick（1 s），随后完全松开方向键 10 tick
- Then 加速是渐进的（第 3 tick 时 0 < vx < 3.0）；第 12 tick 起 vx = 6.0；120 tick 位移
  约 5.7 m；松手后 10 tick 内 vx 归零，滑行距离约 0.23 m（既不是瞬停，也不是"冰面"）

### S2 正常路径：满跳弧线与空中控制

- Given 同 S1 的平地，玩家已加速到水平满速
- When 按住跳键起跳并持续按住 ≥ 29 tick；另一次起跳后在空中按住反向键 20 tick
- Then 满跳顶点相对起跳点约 1.58 m，回到地面用时 86 ± 2 tick；落地时 grounded 为真、
  竖直速度为 0；空中反向 20 tick 后水平速度绝对值 ≤ 0.15 m/s

### S3 边界：可变跳高（轻点 vs 长按）

- Given 平地静止
- When ①按下跳键 1 tick 后立即松开；②在一个全新世界里按住跳键 ≥ 29 tick
- Then ①顶点约 0.27 m；②顶点约 1.58 m；两者差 ≥ 1.0 m；同一输入重跑两次顶点差 ≤ 0.01 m；
  跳高模型（连续 / 量化两档）必须在 `report.json` 中声明，且观测行为与声明一致

### S4 边界：土狼时间

- Given 玩家在平台边缘内侧、平地满速走向边缘，平台外为虚空
- When ①走出边缘后第 10 tick 按一次跳键；②另一轮在第 20 tick 按一次跳键
- Then ①2 tick 内产生向上速度；②不产生向上速度（2 tick 内竖直速度不增加）；
  离地后 `hangTimeMs` 从约 100 ms 起以约 8.3 ms/tick 递减，起跳或落地后归零

### S5 边界：跳跃缓冲

- Given 玩家从 5 m 高处自由落体到顶面 y=0 的平台，先测得落地 tick 为 L
- When ①在 L−10 tick 按下跳键并立即松开；②在 L−20 tick 按下跳键并立即松开（另一轮）
- Then ①落地当 tick 自动起跳，竖直速度约 9 m/s；②落地当 tick 及随后 2 tick 都不起跳；
  ①中 `jumpBufferMs` 峰值约 100 ms（±16 ms）；两种情况都不产生二段跳

### S6 边界：帧率无关（硬门禁）

- Given 输入时间线由带时间戳的按下/释放事件定义（前进 + 反向 + 两个 50 ms 跳跃窗口），
  事件时间以模拟起点为 0
- When 分别以 30 Hz 与 144 Hz 的渲染帧间隔驱动同一世界推进 2 s；模拟按固定 tick 消费事件，
  事件在其时间戳对应的 tick 边界生效，而不是把某个渲染帧的布尔值整体当作一个 tick
- Then ①两个世界的玩家位置差 ≤ 0.05 m、`state` 相同；②把同一时间线整体平移 0–33 ms
  的 40 个相位，每轮也都满足 ≤ 0.05 m；③冻结用例 A4 一字不改且保持通过；④同一输入同一
  帧率重跑两次，每 120 tick 的快照逐字段相等；⑤亚步长帧（如 1/144 s）不会被抬成整步，
  步数随累计时间正确增长

> 2026-11-20 修订：原 S6 未定义“逐帧布尔输入”与“50 ms 窗口”的关系，导致相位对齐时
> diff=0、平移 20 ms 后 0.094 m（40 相位中 25 个超标，最坏 1.54 m）。修订后要求时间戳
> 事件按固定 tick 生效，并把相位扫描纳入硬门禁。

### S7 正常路径（浏览器）：短按不丢与 ≤ 2 帧反馈

- Given Chromium 通过本地静态服务器打开 `index.html`，模拟处于运行态
- When ①元素上同一帧内派发 keydown + keyup（Space）；②同步派发 keydown('d') 后逐帧采样；
  ③空中连续按跳 10 次
- Then ①下一次模拟推进仍起跳；②`snapshot().player` 首次变化出现在 ≤ 2 个渲染帧内；
  ③不产生二段跳；④全程无未捕获异常与 `console.error`

## 验收草案

> 路径为建议；冻结方定稿时以 `specs/8/acceptance/**` 的实际文件名为准（TD1 §9-F13）。
> 所有 Node 判据按 `step(world, input, 1/120)` 驱动；容差按 120 Hz 离散推导。
> fixture 使用"顶面 0 的单块平台 + 出生点 (0,0.8,0)"，关卡几何只作为测试支架。

| # | 场景 | 判据（可执行） | 怎么验 |
|---|---|---|---|
| R1-A1 | S1 | ①第 3 tick 时 0 < `player.vx` < 3.0；②第 12 tick 起 `player.vx` = 6.0 ± 0.01，120 tick 时 `player.x` 位移 ∈ [5.65, 5.80] m；③满速松手后 ≤ 10 tick 内 `player.vx` = 0，滑行距离 ∈ [0.18, 0.26] m，且第 5 tick 时 `player.vx` > 0 | `tests/unit/feel.test.js`：逐 tick 采样快照；"直接赋速"的负控必须让 ① 变红 |
| R1-A2 | S2 | ①按住跳键 ≥ 29 tick：峰值 `player.y` − 起跳 y ∈ [1.55, 1.61] m；起跳到落地的 tick 数 ∈ [84, 88]；落地后 `grounded === true`、`vy === 0`；②起跳后（vx = +6）按住反向键 20 tick：`\|player.vx\|` ≤ 0.15 | `tests/unit/feel.test.js`：逐 tick 记录峰值与落地 tick；最大化跳跃高度由快照采样，不读实现内部 |
| R1-A3 | S3 | ①轻点 1 tick：峰值 ∈ [0.20, 0.40] m；②长按 ≥ 29 tick：峰值 ∈ [1.55, 1.61] m；③两者差 ≥ 1.0 m；④同输入两次运行峰值差 ≤ 0.01 m；⑤`report.json.jumpModel` 与观测行为一致（量化两档时，≥6 tick 按住与 ≥29 tick 按住峰值相同 ± 0.01；连续时按 TD1 FEEL-07 的区间） | `tests/unit/feel.test.js` + `tests/unit/contract.test.js`（读 `report.json` 与模型声明） |
| R1-A4 | S4 | 令 L = `grounded` 首次由 true 变 false 的 tick：①L+10 按跳 → 2 tick 内 `vy` > 0；②L+20 按跳 → 2 tick 内 `vy` 不增加；③L 之后 `hangTimeMs` ∈ [84, 100] ms 且每 tick 递减约 8.3 ms；④落地当 tick（grounded 由 false 变 true）`hangTimeMs === 0`，起跳后也为 0 | `tests/unit/feel.test.js`：平台外为虚空；落地归零必须有显式断言 |
| R1-A5 | S5 | 令 L = `grounded` 首次为 true 的 tick：①L−10 按跳并立即松开 → 落地当 tick `vy` ∈ [8.7, 9.3]；②L−20 按跳 → 落地当 tick 与之后 2 tick `vy` 保持 0；③首例 `jumpBufferMs` 峰值 ∈ [84, 100] ms；④空中重复按跳不产生二段跳 | `tests/unit/feel.test.js`：从 5 m 高自由落体，先跑一遍测得 L，再重跑两轮 |
| R1-A6 | S6 | ①30 Hz 与 144 Hz 的同一事件时间线推进 2 s：玩家位置差 ≤ 0.05 m，`state` 相同；②同一时间线平移 0–33 ms 的 40 个相位全部 ≤ 0.05 m；③冻结用例 `specs/1/acceptance/a4_frame_independence.test.js` 通过且 MANIFEST 未变；④同一输入同帧率两次运行每 120 tick 快照 `deepEqual`；⑤`dt = 1/144` 连续两次调用后 `stepCount` 恰 +1（0 tick 后 1 tick） | `make verify TESTS=specs/1/acceptance/a4_frame_independence.test.js` + `tests/unit/feel.test.js`（时间戳事件驱动 + 相位扫描）；确定性用快照逐字段比较 |
| R1-A7 | S7 | ①输入锁存：`press(' ')` 与 `release(' ')` 之间无 `consume()` → 下一次 `consume().jump === true`，再下一次为 false；`'r'` 同理；②浏览器同步派发 keydown('d') 后首个 `player.x` 变化 ≤ 2 个 rAF；③空中反复按跳 `vy` 不超过自然值；④无 `pageerror` / `console.error` | `tests/unit/input-latch.test.js`（①③）+ `specs/8/acceptance/*e2e*`（②④，Playwright Chromium 本地静态服务）；②按 rAF 计数，不按毫秒 |

**本卡完成判据**

1. R1-A1 ~ R1-A7 全部为绿；其中 R1-A6 的冻结基线与 v1 A1–A7 保持 11/11，
   `specs/1/acceptance/MANIFEST.sha256` 校验通过。
2. 每条判据至少配一条负控（TD1 §5 的 FEEL/IN 条目），负控不变红 = 测试无效。
3. `report.json` 含 `jumpModel` 与所有相对契约的偏离项（含契约 §3.3 的量化回退路径）。

## 开放问题

| # | 问题 | 默认处理（不回答时按此执行） |
|---|---|---|
| Q1 | 可变跳高的模型：连续截断（轻点→中间高度连续可调）还是 tick 量化两档（< 50 ms 小跳 / ≥ 50 ms 满跳）？两档在 50 ms 处有 0.54 → 1.58 m 的不连续（DSN2 R-6）。 | 以 A4 硬门禁为准：先按契约 §3.3 的连续实现；若 A4 实测红，切换到契约已授权的量化回退，并在 `report.json` 记录。产品侧暂时接受两档，UAT 若 DSN2 B 项 < 4 再走 D-2 调阈值（需契约修订）。本卡验收只要求"轻点与长按可区分、可预测、与声明一致"，不锁定映射曲线 |
| Q2 | R1 卡体写的"落地吸附"具体指什么？契约与 DSN2 均未定义该机制。 | 解释为 v1 已有语义：落地时精确停到平台顶面、竖直速度归零、`grounded=true`（A3 行为），**不新增**磁吸、边缘助攀、台阶自动登高。若产品指其它机制，移出本卡另立需求 |
| Q3 | "输入到画面反馈 ≤ 2 帧"按什么口径测？帧率不同时等价换算吗？ | 按 rAF 计数，不按毫秒；自动化在 60 Hz headless Chromium 下断言 ≤ 2 个 rAF，与 TD1 IN-02 的同步派发 + 逐帧采样一致。超过 2 帧判红，允许一次重测；相机随动由 R2/CAM-* 覆盖，不在本卡 |
| Q4 | 对角线（右+前）水平速度会达到 √2 × 6 ≈ 8.49 m/s（快 41%），是否归一化？ | 不归一化：按契约 §6.2 执行，FEEL 验收不禁止斜向加速，关卡门禁仍按 3.5 m。归一化属待决 D-1，需新 ADR 改契约，不在本卡 |
| Q5 | 手感数值能否在本卡内微调？ | 不能。契约 §6.1 的默认值即发布值，本卡验收值即发布值；在允许范围内的调整同样需要契约修订（新 ADR 或契约版本 +1）。实现中不得出现表外魔法数 |
| Q6 | 本规格落盘在 `specs/8/spec.md`，但 `specs/6/graph.json` 把 R1 的 artifact 写成 `specs/6/spec.md`，两者冲突。 | 以 `specs/8/spec.md` 为卡 8 的权威规格；epic 6 汇总时引用本文件，不复制内容（避免双写漂移）。冻结方按本文件起草 `specs/8/acceptance/**` |

## 爆炸半径

预计影响面（供收窄上下文与权限，不是实现方案）：

- `src/sim/index.js`（水平运动、跳跃、土狼/缓冲计时、快照新字段）
- `src/sim/tuning.js`（新增：契约 §6.1 参数的单一来源）
- `src/input/keys.js`（按下沿锁存）
- `src/sim/physics.js`（常量归属调整后保持 v1 行为等价）
- `tests/unit/feel.test.js`、`tests/unit/input-latch.test.js`（实现方自测）
- `tests/unit/contract.test.js`（`jumpModel` 声明与契约一致性，若由本卡负责）
- `report.json`（`jumpModel`、偏离项、负控结果）
- `specs/8/acceptance/**`（只读，由冻结方编写，实现方 MUST NOT 修改）
- 不触碰：`specs/1/acceptance/**`、`docs/contracts/**`、`docs/adr/**`、`.github/**`、`.claude/**`、`CLAUDE.md`

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初稿：7 个场景（加速/满跳/可变跳高/土狼/缓冲/帧率无关/输入锁存与反馈）、7 条验收、6 个开放问题、非目标与爆炸半径 | BA (card 8 / R1) |
| 2 | 2026-11-20 | S6 改为时间戳事件时间线 + 固定 tick 生效，R1-A6 增加 40 相位扫描；R1-A4 增加落地当 tick `hangTimeMs===0` 显式判据（verifier 在卡 #10 实测相位平移 20ms diff=0.094m、落地 hangTimeMs=100ms） | Orchestrator (from verifier evidence, card 10) |

## 本卡验收判据

- 土狼时间/跳跃缓冲/可变跳高有自动化测试
- 30/144Hz 同输入位置差 ≤ 0.05m
- 输入到模拟更新无丢帧
