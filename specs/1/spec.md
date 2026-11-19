# 1 网页版 3D 平台跳跃 MVP（Mario 风格）

- 状态：frozen
- 规格版本：1
- 负责人：BA
- 验收冻结：2026-11-19（10 files，MANIFEST.sha256）

## 问题

- 仓库 `src/`、`tests/` 均不存在，只有脚手架（Makefile / verify.sh / hooks）与 `three@0.160.0` 依赖；目前没有任何可运行的玩法，任何关于"游戏对不对"的判断都无从谈起。
- 没有关卡数据、没有可测的运行状态出口，验收无法在不开浏览器的情况下复现玩家轨迹。
- `make verify CARD=1` 目前会失败（`node --test tests/unit` 目录不存在）。

## 目标

- 用浏览器打开一个本地静态页面，键盘即可完成一关：出生 → 沿平台前进与跳跃 → 触碰终点 → 显示胜利状态。
- 坠落会自动重生回出生点并累加重生次数，不出现卡死或无限下坠。
- 物理模拟使用固定步长、与渲染帧率无关，并可在 Node 中脱离浏览器确定性复现，从而让 A1–A6 变成自动化测试。
- 关卡可通过一个 JSON 文件定义，改关卡不需要改代码。

## 非目标

- 敌人、伤害、生命值、死亡动画。
- 金币、分数、道具、能力强化。
- 音效与背景音乐。
- 多关卡、关卡选择、关卡编辑器、存档、排行榜、账号体系。
- 移动端触屏、手柄、VR、鼠标视角控制。
- 角色模型、骨骼动画与美术资源；角色与平台用基础几何体表示即可。
- 联机与任何服务端逻辑。
- 暂停菜单、设置界面。
- 浏览器兼容性（仅最新 Chrome / Firefox / Safari），不考虑 IE 等旧浏览器。
- 帧率、包体、加载时间等性能硬指标。
- 刚体堆叠、布料、可破坏物等物理引擎级特性。

## 场景

### S1 正常路径：从出生点到终点

- Given 关卡 JSON 定义了出生点、≥6 块可站立平台与一个终点区域，所有相邻平台水平间隙 ≤ 3.5 m、高度差 ≤ 1.2 m
- When 玩家用键盘持续前进，在平台边缘起跳，逐块通过
- Then 玩家落到终点区域时进入 `won` 状态；此后输入不再改变位置，`elapsedMs` 停止增长

### S2 边界：坠落与重生

- Given 玩家处于 `running` 状态，重生次数为 0
- When 玩家离开平台并下落到 y < -10
- Then 进入 `respawning` 状态；0.5 s 后回到出生点、速度归零、状态回到 `running`、重生次数 +1；期间输入被忽略

### S3 边界：碰撞不穿透

- Given 一块顶面在 y=2 的平台和一面竖直墙
- When 玩家从 y=5 以 0 初速度下落，或以 20 m/s 高速下落，或水平持续顶住墙面 1 s
- Then 落在平台顶面并停住（最终 y 与平台顶面差 ≤ 0.01 m，竖直速度为 0）；任何速度下都不穿过平台；水平方向不进入墙体内部

### S4 边界：帧率无关

- Given 同一段输入序列（前进 + 两次跳跃）
- When 分别以 30 Hz 和 144 Hz 的渲染帧间隔驱动同一世界推进 2 s
- Then 两个世界先后的玩家位置差 ≤ 0.05 m（不超过一个物理步长的位移量），且状态一致

### S5 边界：输入冲突与非法跳跃

- Given 玩家站在平地上
- When 同时按住左与右持续 1 s；或玩家处于空中时反复按跳跃
- Then 水平位置变化 ≤ 0.01 m（左右输入相互抵消）；空中按键不产生新的向上速度；任何输入下状态量均为有限数（非 NaN / Infinity）

### S6 边界：重开复位

- Given 玩家已重生 2 次，且已移动、已有非零速度
- When 按下重开键（R）
- Then 位置等于出生点、速度归零、重生次数归零、`elapsedMs` 归零、状态为 `running`，与全新世界的快照一致

### S7 正常路径：浏览器中可玩

- Given 通过本地静态服务器打开 `index.html`
- When 页面加载并运行 3 s，期间按下方向键与空格
- Then 页面无未捕获错误（含 `console.error`），canvas 尺寸非零且 WebGL2 上下文创建成功，无任何指向 localhost 之外的网络请求，且可从页面读到运行状态快照：状态为 `running`、`stepCount > 0`、按键后玩家位置发生变化

## 验收草案

> 以下验收由人类/冻结时的 splitter 写成 `specs/<id>/acceptance/*.test.js`（只读）。`make verify CARD=1` 通过 `node --test` 发现并执行该目录。
> 为了让 A1–A6 不需要浏览器，模拟核心 MUST 能直接在 Node 中导入并确定性推进（不依赖 DOM / WebGL）；A7 使用真实浏览器。

| # | 判据 | 怎么验 |
|---|---|---|
| A1 | 用脚本化输入从出生点走完整关，60 s 模拟时间内到达终点；`state === 'won'`，此后 `elapsedMs` 不再增长 | `acceptance/a1_reach_goal.test.js`：Node 导入模拟核心，按固定 120 Hz 步进，逐帧喂输入 |
| A2 | 玩家 y < -10 后进入 `respawning`；500 ms 后位置 == 出生点、速度 == 0、`state === 'running'`、`respawns` 从 0 变 1；重生期间输入无效 | `acceptance/a2_fall_respawn.test.js`：直接放置玩家于平台外，按步推进并断言时间线 |
| A3 | 落到 y=2 平台顶面后最终 y ∈ [1.99, 2.01] 且 vy == 0；以 20 m/s 下落不穿透；水平顶墙 1 s 后玩家包围盒与墙体不相交 | `acceptance/a3_collision.test.js`：三个子用例断言几何关系 |
| A4 | 30 Hz 与 144 Hz 两种帧间隔驱动 2 s 后，玩家位置差 ≤ 0.05 m，两者 `state` 相同 | `acceptance/a4_frame_independence.test.js`：同一输入脚本，两种 dt 序列，比较快照 |
| A5 | 同时按左右 1 s 位移 ≤ 0.01 m；空中按跳不增加 vy；60 s 混合输入后所有状态量为有限数 | `acceptance/a5_input_edges.test.js`：三条断言，含 `Number.isFinite` 全量检查 |
| A6 | 重生 2 次后按 R：位置 == 出生点、速度全 0、`respawns == 0`、`elapsedMs == 0`、`state === 'running'`，且与新建世界快照逐字段相等 | `acceptance/a6_restart.test.js`：比较两次世界快照（忽略非确定性字段，若存在需在实现前声明） |
| A7 | 浏览器加载 3 s 内无 `pageerror` / `console.error`；`canvas.width>0 && canvas.height>0`；`getContext('webgl2') !== null`；无外部域名请求；`snapshot().state === 'running' && stepCount > 0`；按键后位置改变 | `acceptance/a7_browser_boot.test.js`：Playwright Chromium 启动本地静态服务后断言 |

**运行状态契约**（验收读取的稳定接口，改动需升规格版本）：

- 页面暴露只读快照 `window.__MARIO3D__.snapshot()`，字段至少包含：
  `state`（`running` | `respawning` | `won`）、`player: {x, y, z, vx, vy, vz}`、`respawns`、`elapsedMs`、`stepCount`。
- 物理固定步长：`1/120` s；渲染帧率不得改变 `stepCount` 随模拟时间的增长关系（累计误差 ≤ 1 步）。
- 单位：米、秒。重力 25 m/s²，起跳初速度 9 m/s，地面水平速度 6 m/s，玩家包围盒 0.8 × 1.6 × 0.8。
- 由以上数值推得：最大跳跃高度 1.62 m、滞空 0.72 s、满速水平跳距 4.32 m；关卡设计必须落在"间隙 ≤ 3.5 m、高差 ≤ 1.2 m"内。

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 输入设备是否只限键盘？是否需要手柄 / 触屏 / 鼠标视角？ | 只支持键盘：WASD 与方向键移动，Space 跳跃，R 重开。手柄、触屏、鼠标视角一律不做 |
| Q2 | 摄像机行为？ | 第三人称，自动跟随玩家朝向与位置，无玩家手动控制 |
| Q3 | 是否需要检查点（中途存档点）？ | 不做。坠落一律回出生点，`respawns` 累加 |
| Q4 | 模拟核心的 Node 入口与导出形态？ | `src/sim/index.js` 导出 `createWorld(level)` 与 `step(world, input, dt)`；浏览器与测试共用同一份实现 |
| Q5 | 浏览器验收需要引入 Playwright，是否允许新增 devDependency？ | 允许。在 `report.json` 说明理由：这是唯一能证明 WebGL 页面可启动的方式 |
| Q6 | 关卡数据存放方式？ | `assets/levels/level1.json`，包含出生点、终点区域、平台列表；验收 A1 读取同一文件 |
| Q7 | 是否要设帧率/包体等性能指标？ | 不设硬指标。只要求逻辑固定 120 Hz，渲染帧率不影响模拟结果（A4 已覆盖） |
| Q8 | 角色与场景的美术标准？ | 基础几何体 + 纯色/简单光照即可，不做模型、贴图、动画 |
| Q9 | 是否需要 HUD（显示时间、重生次数）？ | 不强制。若实现，HUD 内容只能来自 `snapshot()` 字段，不新增权威数据源 |

## 爆炸半径

- `src/sim/`（新增：固定步长世界、碰撞、玩家状态机、重生/胜利判定）
- `src/render/`（新增：three.js 场景、镜头跟随、渲染循环）
- `src/input/`（新增：键盘输入映射）
- `src/main.js`（新增：装配 + 暴露 `window.__MARIO3D__.snapshot()`）
- `index.html`（新增：canvas 与入口脚本）
- `assets/levels/level1.json`（新增：关卡数据）
- `tests/unit/`（新增：实现方自己的单测，目录须存在否则 `npm test` 失败）
- `package.json`（新增 Playwright devDependency，见 Q5）
- `specs/1/acceptance/`（只读，由人类/冻结时编写，实现方 MUST NOT 修改）

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-19 | 初稿：MVP 玩法、7 个场景、7 条验收、开放问题与非目标 | BA |
