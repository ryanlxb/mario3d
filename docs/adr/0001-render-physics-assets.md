# ADR 0001：渲染、物理与资产管线（v2 垂直切片）

- 状态：accepted
- 日期：2026-11-20
- 卡片：A1 / issue #7（epic 6「3D 平台跳跃 v2：可玩的垂直切片」）
- 决策者：architect
- supersedes：无；被取代（部分）：`docs/adr/0002-quantized-jump-height.md`（取代风险表 #1 的可变跳高实现）
- 配套契约（冻结）：
  - `docs/contracts/v2-sim-contract.md`
  - `docs/contracts/v2-level.schema.json`
  - `docs/contracts/v2-snapshot.schema.json`
- 解除阻塞：DEV1–DEV6、TD1 以本 ADR + 契约为输入开工；TR1 以契约为验收面

---

## 1. 背景

v1（specs/1，frozen）已经交付并可验收：

- 纯静态入口 `index.html` + importmap，运行时 three.js 0.160.0 以单文件 vendor 在
  `assets/vendor/three.module.js`，不依赖构建、不依赖 `node_modules/`。
- 模拟核心 `src/sim/` 不依赖 DOM / WebGL，Node 可直接导入；固定步长 1/120 s。
- `window.__MARIO3D__.snapshot()` 是验收读取的稳定接口。
- `make verify` 跑 `node --test tests/unit/*.test.js` 与 `specs/*/acceptance/*.test.js`；
  A7 用 Python Playwright 起 `python -m http.server` 同源静态服务，断言零外部请求。
- 当前 `VERIFY.log`：11/11 通过，`exit=0`。

v2 要做的是「像游戏」：可量化手感（R1）、第三人称相机 + 真实 glTF 角色（R2）、
金币/敌人/受伤（R3）、2–4 分钟关卡 + 检查点（R4）、音效/HUD/开始胜利界面（R5），
目标 1080p 60fps。本 ADR 只定架构与可测契约，不定美术与手感数值（DSN1/DSN2 负责）。

## 2. 不可谈判的不变量（I1–I10）

| # | 不变量 | 违反后果 |
|---|---|---|
| I1 | 运行时入口仍是仓库根的 `index.html`，由任意静态服务器直接打开；`make verify` 不依赖构建步骤 | A7 与 CI 立即失败 |
| I2 | 所有运行时请求同源；零 CDN、零远程字体/模型/音频 | A7 失败，且离线不可用 |
| I3 | v1 验收 A1–A7 与 `specs/1/acceptance/**` 一字不改并保持全绿 | 等于破坏冻结基线 |
| I4 | `snapshot()` 是 v1 字段的超集；v1 字段语义不变（只允许新增可选字段/新增 `state` 值） | A1–A7 断言漂移 |
| I5 | 模拟核心固定步长 1/120 s，纯 JS、可在 Node 中无 DOM 导入；渲染帧率不得改变模拟结果 | A4 与确定性测试失败 |
| I6 | 运行时第三方依赖只有 three.js 0.160.0 一个，版本号写死；无新增运行时依赖 | 供应链与许可失控 |
| I7 | 最新 Chrome / Firefox / Safari（v1 非目标不变），不支持旧浏览器 | 兼容性返工 |
| I8 | 不引入密钥、`eval`、`new Function`、动态远程脚本；资产许可逐条登记 | 安全红线，发布阻断 |
| I9 | 1080p 60fps 目标必须可测（`metrics()` + 人工记录），不得只写在文档里 | 无法验收性能 |
| I10 | 本 ADR 与契约文件之外，不新增「口头约定」；改契约 = 新 ADR supersede | 漂移无法追踪 |

---

## 3. 决策 D1：构建与 three.js 版本

### 备选

| 方案 | 做法 | 收益 | 代价 |
|---|---|---|---|
| **A. 无构建静态 ESM（选用）** | 根 `index.html` + importmap；three 与 addons 版本化 vendor 到 `assets/vendor/`；`make verify` 直接跑 Node/Playwright | 与 A7/CI/离线完全兼容；零构建依赖；调试直观；发布物就是仓库文件 | 无 HMR；vendor 升级要手工同步 + 更新哈希；importmap 需较新浏览器；首屏下载未压缩 three |
| B. Vite 5 为主构建 | `vite` dev/build，`dist/` 产物部署 | HMR、按需打包、压缩 | 根 `index.html` 被改写，冻结的 A7（直接打开根入口、零外部请求）失效；CI 需先 build；新增 devDependency 与锁文件；dev 与发布两份入口易漂移；v2 只有 6 张 dev 卡，收益撑不起代价 |
| C. esbuild 一次性打包 | 发布时打一个 ESM bundle | 产物更小、请求更少 | 源码入口与 bundle 双路径；哈希清单与调试成本；无 HMR；仍要 vendor 兜底 |

### 决策

选 **A**。Vite **允许**作为个人本地 DX 工具（`npx vite`），但：

- 它 **MUST NOT** 成为 `make verify`、CI、发布的前置条件；
- 根 `index.html` + importmap 是唯一权威运行时入口。

版本策略：

- 固定 `three@0.160.0`（vendor 文件与 `node_modules/three` 同版本）。
- v2 期间不升级 three；升级必须新 ADR，并同时替换 vendor 与重新生成清单。
- vendor 布局（保留 addons 之间的相对引用路径）：

```
assets/vendor/three.module.js                     # three 0.160.0 build
assets/vendor/three-addons/loaders/GLTFLoader.js  # 从 three/examples/jsm 原样复制
assets/vendor/three-addons/utils/BufferGeometryUtils.js
assets/vendor/MANIFEST.sha256                     # 上述文件的 sha256
```

- importmap 增加前缀映射，浏览器与 Vite 都能解析同一份源码：

```json
"three": "./assets/vendor/three.module.js",
"three/addons/": "./assets/vendor/three-addons/"
```

- 运行时不存在 `node_modules` 也必须可玩（README 已声明）。

---

## 4. 决策 D2：角色控制器与物理

### 备选

| 方案 | 做法 | 收益 | 代价 |
|---|---|---|---|
| **A. 自研运动学角色控制器（选用）** | 固定 1/120 s tick；直立胶囊（r=0.4，总高 1.6）对轴对齐盒做扫掠；直接给手感参数建模 | 确定性完全可控；Node 直接跑；与 v1 A1–A6 兼容成本最低；无 WASM/异步初始化；手感（土狼、缓冲、可变跳高）就是一阶逻辑 | 自己处理扫掠/墙角/高速穿透；不支持斜坡/堆叠/移动平台（均为非目标） |
| B. Rapier（WASM） | 刚体 + KinematicCharacterController | 碰撞成熟、可扩展 | WASM 资产须 vendor；异步初始化、Node 侧加载路径复杂；跨 CPU/浏览器的浮点与求解器确定性无保证；对 1 关 6 平台是过度设计 |
| C. cannon-es（纯 JS 刚体） | 胶囊刚体 + 约束 | 纯 JS、Node 可跑 | 胶囊与地面接触抖动/滑移；20 m/s 下不穿透需 CCD 或子步；求解器顺序影响确定性；手感仍要手工写 |

### 决策

选 **A**。控制器的可测语义（精确参数值见契约 §10）：

- 固定步长驱动；渲染 dt 只决定「本次调用跑几个 tick」，不进入物理公式。
- 水平运动是「目标速度 + 加速度逼近」模型；左右同时按下时目标速度为 0（A5 的
  `≤0.01 m` 由目标速度直接为 0 保证，不靠摩擦衰减）。
- 跳跃仅由固定 tick 消费：土狼时间 12 tick（100 ms）、跳跃缓冲 12 tick（100 ms）、
  松开跳键时截断上升速度（可变跳高）。
- 竖直扫掠防止任意速度穿透；水平扫掠防止进入墙面；不实现台阶自动登高。
- 碰撞体外接尺寸必须与 v1 一致（0.8 × 1.6 × 0.8），因此 v1 A3 的几何断言继续成立。
- 输入层必须**锁存**跳跃/重开的按下沿：即使 keydown 与 keyup 发生在同一渲染帧之间，
  该次按下也必须被下一次 `step()` 消费（V1 的「按帧采样」会丢极短按键）。

### 代价

- 斜坡、移动平台、可破坏物、刚体堆叠不进入 v2；关卡设计不得依赖它们。
- 墙上贴角、平台棱边的行为由实现定义，必须用契约 §12 的兼容矩阵回归锁住。

---

## 5. 决策 D3：glTF / GLB 资产管线

### 备选

| 方案 | 做法 | 收益 | 代价 |
|---|---|---|---|
| **A. 原始 GLB + vendor 的 GLTFLoader（选用）** | 角色/道具为 glTF 2.0 单文件 GLB，动画烘焙为 clip；`GLTFLoader` 从同一版本 vendor | 无解码器、无 worker、无额外 WASM；同源加载；调试简单；许可清晰 | 文件未压缩，体积靠资产预算控制 |
| B. DRACO 压缩 GLB | 网格 Draco，vendor decoder + worker | 模型小很多 | 多 ~300–500 KB 解码器与 worker 资产；加载路径与失败模式变复杂；v2 只有 1 个角色 + 少量道具，收益低 |
| C. 程序化几何角色 | 继续用 Box/Cylinder 拼角色 | 零资产、零许可 | 违反 R2/DEV3「真实 glTF 角色与 idle/run/jump/fall 动画」，直接不满足需求 |

### 决策

选 **A**，并冻结以下规则：

- 唯一加载器：`GLTFLoader`（three 0.160.0 同版本），从 `three/addons/` 导入。
- 不引入 DRACO、KTX2、meshopt。触发重审的唯一条件：单个 GLB > 2.5 MiB，
  或运行时资产总量 > 8 MiB（见 NFR-5）；届时新 ADR，不得静默加解码器。
- 动画 clip 名冻结为 `idle`、`run`、`jump`、`fall`；源模型命名不同则 DSN1 在
  `docs/design/art-direction.md` 提供别名映射表，`view().animation.clip` 始终报告
  上述规范名。
- 资产许可：只允许 CC0 / CC-BY（需署名）/ OFL（字体）；逐条登记在
  `assets/credits.json`（path、kind、license、author、source）。`source` 只作文档，
  运行时不得请求。
- 模型异步加载；加载期间用 v1 的几何占位体，模拟从页面加载即刻运行。
  加载失败：`console.warn` + 占位体继续 + `view().assets.character === 'error'`；
  **NEVER** `console.error`（A7 禁止）。
- 阴影：沿用 v1 的 1024 阴影贴图；不新增后处理。

---

## 6. 决策 D4：测试分层与证据

### 备选

| 方案 | 做法 | 收益 | 代价 |
|---|---|---|---|
| **A. 三层 + 非门禁视觉：Node 规则测试 / Playwright 集成 / 视觉冒烟 + 人工 UAT（选用）** | 规则全在 Node；浏览器只验装配与交互；截图只做「非空白/颜色分布」冒烟 | 快、稳定、可在 CI 跑；失败能定位到规则 | 视觉回归弱于像素对比 |
| B. 以像素级 golden 截图为门禁 | Playwright 截图与 golden 比阈值 | 能抓渲染回归 | SwiftShader / 字体 / GPU 跨机器差异导致持续假失败；CI 成本高 |
| C. 只做人工 UAT | 不写 E2E | 成本最低 | 无法防止装配回归，DEV 卡无法自验 |

### 决策

选 **A**：

| 层 | 位置 | 测什么 | 何时跑 |
|---|---|---|---|
| L1 Node 规则 | `tests/unit/**` + `specs/*/acceptance/*.test.js` | 手感/碰撞/金币/敌人/检查点/状态机/事件/确定性 | `make verify`、CI |
| L2 浏览器集成 | Playwright（Chromium） | 启动、WebGL2、零外部请求、输入→snapshot、`view()`/`metrics()`、HUD 文本、音频不报错 | `make verify`（v2 验收）与 TR1 |
| L3 视觉冒烟 | Playwright 截图到 `artifacts/` | canvas 非空、平台/角色配色存在、无黑屏 | TR1（非门禁） |
| L4 人工 | UAT1 | 手感、相机、难度、视觉、音效 | UAT1 |

- 像素 golden **不做**门禁；只保留冒烟（亮度方差、关键色占比、尺寸）。
- 每条规则测试必须配一条负控（去掉功能则失败），由 TD1 在测试矩阵中列明。
- 性能门禁分两级：headless p95 帧间隔 ≤ 33 ms（回归警报）；1080p 平均 ≥ 58 fps
  由 UAT1 人工记录（`metrics()` 采样）。
- 静态守卫（代码强制，非口头）：sim 源码不得导入 three / 访问 DOM / 使用
  `Date.now`、`performance.now`、`Math.random`；vendor 哈希、许可清单、版本钉住
  均由 Node 测试断言。详见契约 §11。

---

## 7. 冻结的接口面（摘要）

完整定义在 `docs/contracts/v2-sim-contract.md`，权威机器可读类型在
`docs/contracts/v2-snapshot.schema.json` / `v2-level.schema.json`。

```js
// src/sim/index.js
createWorld(level) -> World          // 归一化关卡；不修改入参；非法关卡抛 LevelError
step(world, input, dt) -> void       // dt 秒；只把时间换成固定 tick
snapshot(world) -> WorldSnapshot     // 纯读、新对象、JSON 可序列化、不含事件
drainEvents(world) -> SimEvent[]     // 取出并清空事件队列；不影响模拟
```

```js
// 浏览器只读桥（v1 的 snapshot 保持原样，新增 view/metrics）
window.__MARIO3D__ = Object.freeze({
  snapshot(): WorldSnapshot,
  view(): ViewSnapshot,      // 相机、动画 clip、资产状态、HUD 文本、音频状态、UI 阶段
  metrics(): MetricsSnapshot // fps、frameMsP95、drawCalls、triangles、simHz
});
```

`state` 仍是 v1 三值 `running | respawning | won`，**只新增** `gameover`；
开始界面是渲染层 `ui.phase = 'title'`，**不暂停模拟、不改变加载时 `state === 'running'`**
（否则 A7 失效）。首次游戏输入同时关闭标题层并作用于同一帧。

---

## 8. NFR（可测）

| ID | 目标 | 度量方式 | 门禁 |
|---|---|---|---|
| NFR-1 确定性 | 同一关卡 + 同一输入序列，重复运行快照逐字段相等；30/144 Hz 同输入 2 s 位置差 ≤ 0.05 m | Node 单测 + v2 验收 | 硬门禁 |
| NFR-2 帧率无关 | 渲染 dt 只改变 tick 数；重生计时按 60 个固定 tick | A4 等价测试、重生时间线测试 | 硬门禁 |
| NFR-3 输入延迟 | 按键按下到 snapshot 反映 ≤ 2 个 rAF；短暂按键不丢 | Playwright 计数 + A5b 类测试 | 硬门禁 |
| NFR-4 性能 | headless 1280×720 p95 帧间隔 ≤ 33 ms；1080p 人工平均 ≥ 58 fps；drawCalls ≤ 120 | `metrics()` + Playwright + UAT 记录 | 回归警报 + UAT |
| NFR-5 体积 | 首屏运行时代码（three + addons + game）≤ 2.5 MiB；运行时资产总量 ≤ 8 MiB | Node 测试读文件尺寸 | 硬门禁 |
| NFR-6 离线/同源 | 非 `127.0.0.1` / `data:` / `blob:` 请求数 = 0 | Playwright 请求监听 | 硬门禁 |
| NFR-7 浏览器 | 最新 Chrome / Firefox / Safari；自动化只测 Chromium，FF/Safari 在 UAT 人工冒烟 | UAT 记录 | 发布门禁 |
| NFR-8 安全与许可 | 无密钥、无 `eval`/`new Function`、无远程脚本；`assets/credits.json` 覆盖所有模型/音频/贴图 | Node 测试 + 评审 | 硬门禁 |
| NFR-9 可测性 | `src/sim/**` 在 Node 可导入且无 three/DOM/时间/随机源 | 源码扫描测试 | 硬门禁 |
| NFR-10 内存/事件 | 事件队列上限 256，溢出丢最旧并计数；渲染每帧 `drainEvents` | Node 事件测试 | 硬门禁 |

---

## 9. 爆炸半径与 dev 卡输入

| 卡 | 允许改动 | 必读契约章节 | 必须自证 |
|---|---|---|---|
| A1（本卡） | `docs/adr/0001-*`、`docs/contracts/v2-*` | — | 本 ADR + 3 个契约文件 |
| DEV1 控制器手感 | `src/sim/index.js`、`src/sim/controller.js`、`src/sim/tuning.js`、`src/input/keys.js`、`tests/unit/**` | §2、§3、§4、§6、§10、§11、§12 | A1–A6 仍绿；土狼/缓冲/可变跳高/30-144 测试；输入锁存 |
| DEV2 相机 | `src/render/camera.js`、`tests/e2e/**` | §8、§9.1 | `view().camera` 随玩家变化；遮挡回退；不穿墙 |
| DEV3 glTF 角色 | `src/render/character.js`、`assets/models/**`、`assets/vendor/three-addons/**`、`assets/credits.json` | §5、§8、§9.2、NFR-5/8 | 4 个 clip 切换；占位体回退；同源；许可登记；vendor 哈希 |
| DEV4 金币/敌人/受伤 | `src/sim/entities.js`、`src/sim/index.js`（事件）、渲染侧实体 | §3、§4、§5、§6、§10 | 计数、踩踏、1.5 s 无敌、事件序列、重生持久性 |
| DEV5 关卡/检查点/终点 | `assets/levels/level1.json`、`src/sim/level.js` | §7、§5 状态机 | schema 合法；检查点/终点可测；bot 180 s 通关 |
| DEV6 音效/HUD/界面 | `src/ui/**`、`src/audio/**`、`index.html` 覆盖层、`styles.css` | §8、§9.3–9.5 | 标题层不阻塞 A7；音频失败不 `console.error`；HUD 只读 snapshot |
| TD1 验收矩阵 | `docs/test_cases/v2-acceptance.md` | 全文 | 每条含负控；用 §8/§9 的稳定字段 |

依赖方向（单向）：

```
src/sim/**        ← 不导入任何其他 src 模块；不导入 three / DOM
src/input/**      ← 不导入 sim
src/render/**     ← 可导入 three；只消费 snapshot/view 数据
src/ui/**         ← 只消费 snapshot/view 数据
src/audio/**      ← 只消费事件类型
src/main.js       ← 唯一装配点
```

---

## 10. 风险与需要灰度验证的假设

| # | 风险/假设 | 验证方式 | 不成立时的动作 |
|---|---|---|---|
| 1 | 可变跳高 + 土狼/缓冲在 30/144 Hz 下仍满足 A4 的 ≤ 0.05 m | DEV1 第一张测试即跑 A4 与等效输入 | 调整截断时机/常量（不改验收）；**实际处置见 ADR 0002** |
| 2 | 标题覆盖层不暂停模拟，A7 仍能在 3 s 内读到 `running` 且按 `d` 位移 | 本地 Playwright 复跑 A7 | 覆盖层改为纯视觉、输入直通 |
| 3 | importmap 前缀映射 + addons 相对导入在 Safari/Firefox 最新版可用 | TR1 增加 FF 运行；UAT Safari 冒烟 | 退回单文件 addons 打包（新 ADR） |
| 4 | 能找到 CC0 且含 idle/run/jump/fall 的 glTF 角色 | DSN1 在 DEV3 开工前给出资产与映射表 | 用 Kenney/Quaternius CC0 角色 + 别名映射 |
| 5 | headless SwiftShader 性能不代表真机 60fps | UAT1 1080p 实机记录 | 只把 headless 当回归警报，发布以人工记录为准 |
| 6 | WebAudio 在无手势/无音频设备时静默失败 | Playwright 首次按键后检查 `audio.available/unlocked` | `console.warn` + `available=false`，游戏继续 |
| 7 | 胶囊改写破坏 v1 A3 的墙/地面几何断言 | A3 保留在每次 verify；加胶囊-盒面等价单测 | 保持外接尺寸并修正扫掠，不改验收 |
| 8 | 资产超预算 | 构建前检查体积；单 GLB > 2.5 MiB 触发 | 新 ADR 评估 DRACO，而非静默加解码器 |
| 9 | 视觉 golden 跨机器假失败 | 本 ADR 直接不做 golden 门禁 | 已规避 |

## 11. 后果

**变容易**

- 同一套纯 JS 模拟既能被 Node 验收，也能被浏览器驱动；确定性可证明。
- 无构建、无 CDN、无 WASM，离线可玩、发布简单、供应链面最小。
- 音效/VFX 通过事件队列与模拟解耦，30/144 Hz 下都不会漏事件。

**变难**

- vendor 升级需手工同步 3 个文件 + 哈希清单。
- 无 HMR；改代码刷新页面。
- 自研扫掠在墙角/棱边需要额外回归，斜坡与移动平台被永久排除在 v2 之外。
- 资产许可登记是一道人工工序，必须在 DEV3 完成前做完。

## 12. 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初版：D1 构建、D2 控制器、D3 资产、D4 测试分层；NFR、契约、爆炸半径、风险 | architect (A1 / #7) |
