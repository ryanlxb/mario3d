# 20 音效、HUD 与开始/胜利界面

> 上游 story #19：`specs/19/spec.md`

# 19 音效、HUD 与开始/胜利界面（R5）

- 状态：draft
- 规格版本：1
- 负责人：BA（卡 R5 / board card 19，父 epic 6「3D 平台跳跃 v2：可玩的垂直切片」）
- 上游（只读，按权威顺序）：
  1. `docs/contracts/v2-sim-contract.md` §8（`view()`）、§9.5（音效/HUD/界面）
  2. `docs/adr/0001-render-physics-assets.md`（I2/I6/I8、NFR-5/6/8、D3/D4）
  3. `docs/test_cases/v2-acceptance.md`（AUD-01..04、UI-01..06、F4/F9 口径）
  4. `docs/design/game-feel.md` §4.1/§9、`docs/design/art-direction.md` §4/§8.2/§8.4
  5. `specs/1/spec.md` + `specs/1/acceptance/**`（v1 冻结基线，**一字不改**）

> 本卡不改变 v1 行为基线：A1–A7 必须继续全绿（ADR I3）。本卡新增的界面/音效
> **不得**暂停模拟、**不得**改变 `snapshot()` 的 v1 字段语义（ADR I4）。

---

## 问题

现状（可核实的事实，不是形容词）：

- `index.html:19-23` 只有 `#hud` 三个 span（state / respawns / time）与一行帮助文本；
  没有开始层、胜利层、game-over 层，也没有音量/静音入口。
- `src/main.js:55-59` 由渲染循环直接写 DOM；`src/main.js:74-76` 的
  `window.__MARIO3D__` 只暴露 `snapshot()`，契约 §8 要求的 `view()` / `metrics()`
  尚不存在（`view().hud` / `view().ui` / `view().audio` 是本卡唯一的稳定读取面）。
- `src/main.js:15-27` 的键盘处理不识别 `m`；`src/input/keys.js:9` 也没有静音键，
  与 `docs/design/game-feel.md` §4.1「M 只由渲染/音频层消费」不一致（现在无处消费）。
- 仓库没有 `src/ui/**`、`src/audio/**`、`assets/audio/**`，也没有 `assets/credits.json`。
- 没有任何音效资产、没有音频降级路径，无法回答「音频不可用时游戏是否照常可玩」。
- `VERIFY.log` 目前只证明 A1–A7 绿；本卡的验收面（AUD-*、UI-*）**全部无测试**，
  即 TD1 矩阵 §3.7 现在必然全红（这是 RED 起点，不是回归）。
- `make verify CARD=<id>` 中 `CARD` 无实际作用（TD1 §0 已记录）；证据命令一律用
  `make verify TESTS=<file>`。

## 目标

完成后，以下四件事可观测、可自动化：

1. **HUD 只读快照**：金币 / 时间 / 生命三个展示值全部由 `snapshot()` 派生；
   不存在第二份计数状态；数值与快照一致。
2. **音效由事件驱动**：`jump` / `coin` / `hurt` / `won` 四类事件发生后有可计数的
   播放；无事件不发声；音频不可用或资产加载失败时游戏照常可玩且不产生
   `console.error`。
3. **开始 / 胜利 / 失败覆盖层**：加载即显示标题层但**不暂停模拟**；首次游戏输入
   同帧关闭标题层；`won` / `gameover` 显示覆盖层且时间冻结；`R` 重开后恢复可玩；
   覆盖层隐藏后不拦截键盘。
4. **音频资产合规**：全部同源、仓库内、许可登记、无新增运行时依赖。

## 非目标

- **BGM / 背景音乐**：v2 不做（卡片「背景音乐版权曲目；用 CC0/原创」= 不引入版权曲目，
  不是「必须做 BGM」）。只做事件音效。
- 完整设置界面：音量滑杆、分类音量、键位重绑、语言切换、画质选项。
- 暂停菜单、暂停语义（`snapshot()` 仍只有 `running/respawning/won/gameover`）。
- 音频空间化 / 3D 定位 / 混响 / 动态音乐。
- 移动端触屏、手柄、鼠标视角（v1 非目标不变）。
- 字幕、无障碍朗读、屏幕阅读器语义（`aria` 标注除必要的隐藏语义外不做）。
- 用像素 golden 做界面视觉回归（ADR D4 明确不做门禁）。
- 音频资产之外的第三方库（I6：运行时依赖仍只有 three@0.160.0）。
- 美术/关卡评分本身（ART-01..04、LVL-*、DSN1/DSN2 的 UAT 评分归其他卡）。

## 场景

### S1 正常路径：加载即标题层，且模拟不被暂停

- Given 通过同源静态服务器打开根 `index.html`，关卡加载成功
- When 页面加载后 1 s 内读取 `view().ui`、`snapshot()`；随后派发一次游戏输入
  （如 `keydown 'd'`），再推进 2 帧读取
- Then 加载后 `ui.phase === 'title'` 且 `overlayVisible === true`，同时
  `snapshot().state === 'running'`、`stepCount > 0`、`elapsedMs` 持续增长；
  首次输入后 `ui.phase === 'playing'`、`overlayVisible === false`，且该输入在
  ≤2 帧内使 `snapshot().player.x` 变化；v1 A7 的三条断言保持通过

### S2 正常路径：HUD 三个数值只来自快照

- Given 玩家在 `running` 状态，尚未拾币、未受伤
- When 依次：拾取 1 枚金币、受到 1 次伤害、进入终点；每步后读取 `view().hud` 与 `snapshot()`
- Then 每一步 `hud.coins` 的数字部分 == `snapshot().coins`，`hud.health` 的数字部分
  == `snapshot().health`，`hud.time` 的数值与 `elapsedMs/1000` 差 ≤ 0.02 s；
  `won` 之后 `hud.time` 不再变化；HUD 不存在独立计数器（把快照字段改坏，HUD 必须跟随变坏）

### S3 正常路径：音效由模拟事件驱动，并在首次输入后解锁

- Given 页面加载完成，尚未有任何用户输入
- When 首次按下任意键，随后依次触发跳跃、拾取金币、受伤、通关
- Then 首次按键后 `view().audio.available === true` 且 `unlocked === true`；
  `jump` / `coin` / `hurt` / `won` 每类事件发生后 ≤2 帧内音频播放计数（包装
  `AudioBufferSourceNode.prototype.start` 与 `HTMLMediaElement.prototype.play`）递增；
  期间没有任何事件时不递增

### S4 边界：静音键与持久化，且不污染输入契约

- Given 游戏中，未静音
- When 按 `m` → 刷新页面（同一标签页）→ 再按 `m`
- Then 第一次 `view().audio.muted === true`，之后新事件不再增加播放计数；
  刷新后 `muted` 仍为 `true`；再按一次回到 `false`；`m` 不出现在 `Input`
  （`toInput(new Set(['m']))` 全 false）；持久化只写一个布尔键，不写任何敏感信息

### S5 边界：音频不可用时降级，不影响可玩性与控制台

- Given 用 `addInitScript` 让 `AudioContext` 构造抛错（或运行环境完全无 WebAudio）
- When 页面运行、按键移动与跳跃、触发金币与伤害事件
- Then `view().audio.available === false`；控制台有 `console.warn`；
  没有 `console.error`、没有 `pageerror`；`stepCount` 继续增长、`player.x` 随输入变化；
  按 `m` 不抛异常；`view().ui` 流程（title→playing→won）不受影响

### S6 边界：胜利/失败覆盖层、重开与键盘不被拦截

- Given 玩家分别到达终点，或 `health` 归零
- When 读取 `view()` / `snapshot()`，随后按 `r`
- Then 到达终点：`ui.phase === 'won'`、`overlayVisible === true`、`state === 'won'`、
  `elapsedMs` 冻结；`health` 归零：`ui.phase === 'gameover'`、覆盖层可见、
  `state === 'gameover'`；按 `r` 后 `state === 'running'`、`phase === 'playing'`、
  `overlayVisible === false`、`elapsedMs === 0`、`coins === 0`、`health === MAX_HEALTH`；
  覆盖层隐藏后按 `d` / `Space` 在 ≤2 帧内生效（无焦点陷阱、无 `pointer-events` 拦截）

### S7 边界：音频资产同源、许可完整、体积在预算内

- Given `assets/audio/**` 放置了音效文件并被运行时引用
- When 静态扫描运行时文件与网络请求，并读取许可清单
- Then 所有音频为仓库内相对路径；非本机/`data:`/`blob:` 请求数 = 0；
  `assets/**` 下每个 `.ogg` / `.wav`（以及既有 `.glb/.png`）在 `assets/credits.json`
  有且只有一条记录，含 `path/kind/license/author/source`；`license` ∈
  `CC0*` / `CC-BY*` / `OFL*`；单条音效 ≤ 50 KB（超限须在 `report.json` 说明理由）；
  `assets/**` 总量 ≤ 8 MiB；`package.json.dependencies` 仍只有 `three@0.160.0`

## 验收草案

> 每条都能变成一个测试；「怎么验」给的是 TD1 已定义的读取面与证据命令。
> v2 验收文件路径以冻结方定稿为准（TD1 §9-F13）；缺失即「不可执行」，不判通过。
> `EXTRA` = 本卡新提出、TD1 未列编号的判据，需 TD1 补编号后落测试。

| # | 场景 | 判据 | 怎么验 |
|---|---|---|---|
| A1 | S1 | 加载 1 s 内 `ui.phase === 'title'` 且 `overlayVisible === true`；同时 `state === 'running'`、`stepCount > 0`、`elapsedMs` 增长 | `make verify TESTS=specs/6/acceptance/e2e_a8_flow.test.js`（UI-01） |
| A2 | S1 | 标题层可见时派发 `keydown 'd'`：`phase === 'playing'`、`overlayVisible === false`，且 ≤2 帧内 `player.x` 变化 | 同上（UI-02 + IN-02） |
| A3 | S1 | v1 A7 保持绿：无 `pageerror`/`console.error`、canvas 非零、WebGL2 非空、零外部请求、按 `d` 600 ms 位移 > 0.05 m | `make verify TESTS=specs/1/acceptance/a7_browser_boot.test.js`（R-01 子集） |
| A4 | S2 | 拾币后 `hud.coins` 数字 == `snapshot().coins`；受伤后 `hud.health` == `snapshot().health`；`parseFloat(hud.time)` 与 `elapsedMs/1000` 差 ≤ 0.02 s | `e2e_a8_flow.test.js`（UI-05）；负控 NC-54（HUD 用独立计数器） |
| A5 | S2 | `won`/`gameover` 后 `hud.time` 连续 10 帧不变（时间冻结） | 同上 + `tests/unit/events.test.js`（TIM-03） |
| A6 | S3 | 首次按键后 `audio.available === true && audio.unlocked === true` | `make verify TESTS=specs/6/acceptance/e2e_a9_audio.test.js`（AUD-02） |
| A7 | S3 | 分别触发 `jump`/`coin`/`hurt`/`won`：每类事件后 ≤2 帧内 `window.__audioStarts` 递增至少 1；事件序列可由 `drainEvents()` 核对 | 同上（AUD-01）；负控 NC-35（事件不入队） |
| A8 | S3 | 在 `won`/`gameover` 冻结期间按跳/移动：`window.__audioStarts` 不增加（无事件则无声） | 同上 + TIM-03 |
| A9 | S4 | 按 `m` → `muted === true` 且新事件不增加播放计数；刷新后仍 `true`；再按 → `false` | 同上（AUD-03） |
| A10 | S4 | `toInput(new Set(['m']))` 六个字段全 `false`；`sessionStorage` 只新增 1 个布尔键，值为 `"true"`/`"false"` | `make verify TESTS=tests/unit/input-latch.test.js`（IN-04）+ EXTRA 源码/存储断言 |
| A11 | S5 | `AudioContext` 构造抛错 → `available === false`、有 `console.warn`、零 `console.error`/`pageerror`、`stepCount` 继续增长、按键仍使 `player.x` 变化 | `e2e_a9_audio.test.js`（AUD-04）；负控 NC-51 |
| A12 | S5 | 音频不可用时按 `m`：`muted` 可切换且不抛异常；`ui.phase` 流程不受影响 | 同上（EXTRA，与 AUD-03/AUD-04 组合） |
| A13 | S6 | 到达终点 → `phase === 'won'`、覆盖层可见、`state === 'won'`、`elapsedMs` 冻结；`health` 归零 → `phase === 'gameover'`、覆盖层可见 | `e2e_a8_flow.test.js`（UI-03、UI-06） |
| A14 | S6 | `won`/`gameover` 按 `r` → `running`、`phase === 'playing'`、`overlayVisible === false`、`elapsedMs === 0`、`coins === 0`、`health === MAX_HEALTH` | 同上（UI-04、TIM-02） |
| A15 | S6 | 覆盖层隐藏后按 `d`/`Space` ≤2 帧生效；覆盖层不可见时不接收键盘/点击 | `e2e_a8_flow.test.js` + `e2e_a2_input.test.js`（UI-02、IN-02） |
| A16 | S7 | 运行时文件零外部 URL；`assets/**` 每个音频/模型/贴图在 `credits.json` 有唯一记录且字段完整、license 合法；单条音效 ≤ 50 KB | `make verify TESTS=tests/unit/contract.test.js`（CON-09、CON-10、PERF-03） |
| A17 | S7 | `package.json.dependencies` 恰为 `{ three: "0.160.0" }`（音频只用 WebAudio，不引入库） | 同上（CON-07） |
| A18 | S3 | `src/audio/**` 不导入 `src/sim/**` 或 `src/render/**`；音效触发只消费事件（源码静态检查 + 负控：把某事件从队列移除，对应音效不得响） | EXTRA 源码扫描 + NC-35；契约 §1 模块边界 |

## 开放问题

| # | 问题 | 默认处理（不回答就按此执行） |
|---|---|---|
| Q1 | HUD 文本格式（`hud.time` 是否 `mm:ss`、`hud.coins` 是否 `x/31`、`hud.health` 用数字还是心形）？契约只规定「已格式化文本」 | 只要求可解析出正确数值（`parseFloat`），格式自由；但数字必须等宽、不抖动；不要求 `x/31` 这类分母 |
| Q2 | `won`/`gameover` 后按 `R`，`ui.phase` 应回到什么？契约未规定 | 回到 `playing`（TD1 §9-F4 默认），不再显示标题层 |
| Q3 | 哪些键算「首次游戏输入」、会关闭标题层？`m` 算吗？ | 方向键 / `Space` / `r` 关闭；`m` 不关闭（它只影响音频，不是游戏输入） |
| Q4 | 必须发声的事件集合？DSN2 §9 列了 9 类 | 门禁只要求 `jump`/`coin`/`hurt`/`won`；`land`/`stomp`/`checkpoint`/`fell`/`respawn` 允许有，但不判红；`land` 的「撞击 ≥ 5 m/s 才响」不算门禁（快照无撞击速度读取面） |
| Q5 | 静音的持久范围？跨标签页还是跨会话？ | `sessionStorage`：同标签页刷新保持；新标签页默认未静音（与契约 §9.5 一致） |
| Q6 | 是否要做 BGM？卡片非目标提到「背景音乐版权曲目；用 CC0/原创」 | 不做 BGM；非目标。只做事件音效 |
| Q7 | 若 `credits.json` 出现 CC-BY 资产，是否必须在页面内展示署名？ | 是：存在任一 CC-BY 项时，页面必须有一个可见的 credits 入口；全 CC0 时不要求 |
| Q8 | 覆盖层与 HUD 的文案语言 | 简体中文（与 `index.html` 的 `lang="zh-CN"` 一致）；技术标识（`WASD`、`R`、`M`）保持原样 |
| Q9 | 音频文件格式与单条体积 | 允许 `.ogg` / `.wav`；单条 ≤ 50 KB；超限须在 `report.json` 写理由（DSN1-A §8.2 的预算） |
| Q10 | 音频解锁失败（浏览器拒绝自动播放、无输出设备）算不算 `available=false`？ | `available` 表示「音频子系统可用」，`unlocked` 表示「已获得播放许可」；解锁失败时 `available=true`、`unlocked=false`，有 `console.warn`，不报错、不影响可玩性 |
| Q11 | HUD 的 DOM 文本与 `view().hud` 是否必须一致？ | 必须同源：DOM 显示的数字与 `view().hud` 一致（只允许前缀/单位差异）；测试仍以 `view().hud` 为主读取面 |
| Q12 | 现有 HUD 的 `state` / `respawns` 两个 span 是否保留？ | 可以保留（v1 有帮助），但**不是**本卡门禁；`view().hud` 只规定 coins/time/health 三项 |
| Q13 | 覆盖层是否允许点击交互（如「开始」按钮）？ | 不要求点击入口：键盘即可开始（A7 要求输入直通）；如提供按钮，不得成为唯一入口 |

## 爆炸半径

- `src/ui/**`（新增：HUD 文本、覆盖层状态与 DOM 更新，只读 snapshot/view）
- `src/audio/**`（新增：音频初始化、事件→音效映射、静音与持久化）
- `index.html`、`styles.css`（新增覆盖层节点与样式；`position: fixed`、隐藏后不拦截键盘）
- `src/main.js`（装配：暴露 `view()`/`metrics()`；`drainEvents` 每帧调用一次并分发给 ui/audio）
- `assets/audio/**`（新增音效文件）、`assets/credits.json`（新增许可登记）
- `tests/unit/**`、`specs/6/acceptance/**`（证据落点；验收文件由冻结方定稿，本卡只读）
- 不动：`src/sim/**`、`src/input/**` 的输入语义（`m` 不进 `Input`）、`specs/1/acceptance/**`、
  `docs/contracts/**`（契约变更需新 ADR，ADR I10）

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初稿：7 个场景（标题层不暂停、HUD 只读快照、事件驱动音效、静音持久、音频降级、结束态覆盖层、资产合规）、18 条验收、13 条开放问题与非目标 | BA |

## 本卡验收判据

- 跳跃/金币/受伤/胜利音效可播放且可静音
- HUD 金币/时间/生命来自 snapshot
- 开始/胜利/重开流程可操作
