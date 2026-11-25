# 44 角色跳跃拖尾残影

- 状态：frozen（人已确认：2026-11-25）
- 规格版本：1
- 负责人：待定（BA）
- 上游：issue #44（`state:proposed`）

## 问题

- 跳跃期间画面只有角色自身的 `jump` / `fall` 动画（`__MARIO3D__.view().character.clip`），空中没有位置与速度的轨迹线索；单帧截图里无法判断角色正在上跳还是下落。
- 现有验收里没有关于跳跃表现的视觉判据，因此「加拖尾」目前无法被自动验收——不改 spec 而直接写代码，等于没有完成条件。

## 目标

完成后以下每条都可观测：

1. 跳跃期间（模拟事件 `jump` 到 `land`，含下落段）按固定间隔生成残影：**默认 4 张，间隔 40ms**（120Hz 固定步进取整为每 5 tick，约 41.7ms）。
2. 残影随生成顺序透明度递减（第 1 张最不透明，第 4 张最淡）；落地后 **≤300ms** 内全部消失。
3. 只读状态可断言：`__MARIO3D__.view().effects.trail = { active, count }`（字段名可在验收冻结前调整，但必须有可读的 `active` / `count`）。
4. 残影复用当前玩家渲染网格（`src/render/character.js` 的 `Player` group）：glTF 就绪与 placeholder 方块两个阶段都可用，不新增外部资源或依赖。
5. 实例池上限 **8**；连续跳跃 20 次后池大小不变，不产生新的 Mesh 分配。
6. 不改变模拟与物理：跳跃高度、速度、碰撞、输入、音频、HUD 均无变化；`make verify` 退出码 0。
7. 跳跃中截图里残影可辨且不遮挡角色本体——这一条由人判定，标 `human_gate`。

## 非目标

- 跑步 / 冲刺拖尾、单独的下落拖尾、二段跳特效
- 骨骼级拖影（SkinnedMesh 蒙皮克隆）、motion blur、任何后处理
- 粒子系统、新的美术资源或第三方依赖
- 设置项 / UI 开关 / 性能档位
- 改角色模型或材质、改跃物理参数（`src/sim/tuning.js`）、改音效
- 与 39 号换模型强耦合：本卡不依赖 39 冻结，克隆 `Player` group 即可，39 落地后自动跟随

## 场景

### S1 正常路径：一次完整跳跃

- Given 角色站在平台上，残影池为空
- When 起跳并在空中停留 ≥ 200ms 后落地
- Then 空中依次出现 4 张残影，透明度递减；落地后 300ms 内全部消失

### S2 边界：最短跳跃（点按）

- Given 使用默认量化跳跃，点按约 50ms 触发最小高度跳跃
- When 落地
- Then 至少出现 1 张残影，且不残留到下一次跳跃

### S3 边界：连续快速跳跃

- Given 连续触发 20 次最短跳跃
- When 每次跳跃都结束
- Then 池大小始终 ≤ 8，无内存增长，残影不跨跳跃串位

### S4 边界：模型未就绪 / 加载失败

- Given 角色处于 placeholder 阶段（glTF 未加载完成或失败）
- When 跳跃
- Then 残影照常生成（方块形态），且不产生 `console.error`

### S5 边界：帧率无关

- Given 固定 120Hz 模拟步进，分别以 30fps 与 60fps 渲染
- When 完成同一段跳跃输入
- Then 残影数量与出现顺序一致（生成由模拟 tick 驱动，不由墙钟驱动）

### S6 边界：非跳跃的离地

- Given 角色直接走出平台边缘（无 `jump` 事件）
- When 下落并落地
- Then 不生成残影（拖尾只跟跳跃）

## 验收草案

| # | 判据 | 怎么验 |
|---|---|---|
| A1 | 跳跃期间每 5 tick 生成一张，`count` 0→4 单调递增 | 自动化：纯状态机模块按固定 tick 驱动断言 |
| A2 | 透明度按生成顺序递减；落地后 ≤300ms `count=0` | 自动化：同上，并断言材质 opacity |
| A3 | 池上限 8；连续 20 次跳跃后实例数不变 | 自动化：统计分配次数与池长度 |
| A4 | placeholder 阶段可用且无 `console.error` | 浏览器：headless 加载页面、拦截 console |
| A5 | 既有验收回归 | 自动化：`make verify` 退出码 0，`VERIFY.log` 首行 `exit=0` |
| A6 | 截图里残影可读、不遮挡角色 | **人工（`human_gate`）**：起跳后约 150ms 截图，人判 |

> A1–A5 需由 `role:test-designer` 写成 `specs/44/acceptance/*.test.js` 并冻结（生成 `MANIFEST.sha256`）后，本卡才可打 `agent:ready`。A6 永远由人判。

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 残影保留角色原色，还是统一染色 / 偏冷？ | 保留原材质颜色，只降 opacity；不引入新颜色 |
| Q2 | 残影是否投影、是否受雾影响？ | 不 `castShadow`；照常受场景雾与光照 |
| Q3 | 残影是否复制角色姿态（动画帧）？ | 每次生成时快照当前网格的变换与动画姿态 |
| Q4 | 40ms 与 120Hz 不对齐怎么办？ | 按固定 tick 取整为每 5 tick（约 41.7ms），不做墙钟插值 |
| Q5 | 最短跳跃不足 4 张怎么办？ | 有几张算几张，不补齐；S2 只要求 ≥1 |
| Q6 | 残影在落地后是否继续跟随角色移动？ | 否：残影是快照，位置/姿态冻结在生成瞬间 |
| Q7 | 与 39（换模型）的先后？ | 不互相阻塞；克隆 `Player` group，39 落地后自动跟随 |

## 爆炸半径

- 新增 `src/render/trail.js`（纯状态机与 three 适配可分离，便于 Node 单测）
- 修改 `src/render/scene.js`（`sync` 时驱动 trail）、`src/main.js`（`view().effects.trail` 只读暴露）
- 新增 `tests/unit/trail.test.js` 与浏览器检查脚本（沿用 `tests/unit/browser_*.py` 模式）
- 不动 `src/sim/**`、`src/input/**`、`src/audio/**`、`src/ui/**`、`assets/**`
- draw call 预期 +4（最多 4 张同时可见），需与既有 120 drawCall 预算核对
- 依赖 39 的 `Player` group 结构（只读，不改）
- 现有模拟已发 `jump` / `land` 事件（`src/sim/index.js`），本卡消费事件，不改事件定义

## 待澄清问题清单（必须人回答）

1. **A6 的人工判据**：用哪张截图、由谁判？默认：起跳后约 150ms 截图 + 落地后截图；由 owner 判。
2. **draw call 预算**：是否接受 +4？若 39 落地后角色网格更复杂，是否仍克隆整组？默认：接受，仍克隆整组。
3. **冻结排序**：39 尚未冻结，44 是否先冻结？默认：44 与 39 解耦，可先冻结。

## 拆卡建议

| 子卡 | role | 内容 | 依赖 |
|---|---|---|---|
| 44-TD | `role:test-designer` | 起草 `specs/44/acceptance/`（A1–A5 自动化 + A6 human_gate）并生成 `MANIFEST.sha256`，人冻结 | spec frozen |
| 44-DEV | `role:dev` | 实现 `trail.js` + scene 接线 + `view().effects` + 单元测试 + `VERIFY.log` | 44-TD 冻结 |
| A6 | `role:human` | 视觉确认（不单独开卡，作为 44-DEV 的 `human_gate`） | 44-DEV |

> 当前默认值下不需要 `role:architect` / `role:game-designer`；若冻结前改数量、时长或颜色，建议补一张 `role:game-designer` 设计卡。

## 冻结口径（2026-11-25 拍板）

test-designer 起草验收时提出 8 处歧义，以下是人的裁定，作为验收的唯一口径：

| 项 | 决定 |
|---|---|
| C1 API | 冻结最小接口：`createTrail() / update(snap, events) / ghosts() / stats()`。内部实现自由，改签名需重新冻结 spec |
| C2 A2 口径 | A2 只断言状态机暴露的 `ghost.opacity` 严格递减；three 材质是否真被写入由 A4（浏览器）覆盖，不在 A2 里断言 |
| C3 并发上限 | **同一时刻最多 4 张**；新跳跃开始时清掉上一次残留（与 S3 一致）。池容量 8 只是上限，draw call 预算仍为 **+4** |
| C4 首张时刻 | 起跳 tick `count=0`，**+5 tick 生成第一张** |
| C5 `active` | `active = 跳跃进行中 或 count > 0` |
| C6 card-meta | issue 的 `card-meta.status` 与 spec 同步为 `frozen` |
| C7 A5 | 不写成 `.test.js`（会递归调用 `make verify`），交给验收闸门 G3 执行 |
| C8 S5 | 「tick 驱动、帧率无关」并入 A1，不单列判据 |

**验收资产的落地方式（方案 A）**：草案先留在 `docs/reports/44-acceptance-draft/`；dev 按草案实现并让它转绿；人在合并时把草案 promote 进 `specs/44/acceptance/` 并生成 `MANIFEST.sha256` 冻结。目的是让 `make verify`（全局）在实现落地前保持绿。
