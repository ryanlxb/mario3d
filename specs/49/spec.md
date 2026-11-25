# 49 拖尾残影 draw call 拉回预算

- 状态：frozen（人已确认：2026-11-25）
- 规格版本：1
- 负责人：待定（BA）
- 上游：issue #49（`state:proposed`）
- 依赖：#44（`state:done`，实现已合入 main，`fea4705` / #48）

## 问题

- #44 的残影实现（`src/render/trail-view.js`）为每张残影克隆整个 `Player` group：placeholder 阶段 8 个 mesh，glTF 就绪后 14 个 mesh（6 个材质）。同时 4 张残影 → **+32 / +56 draw calls**。
- 视觉预算是硬门禁（`docs/design/art-direction.md` §9 / ART-03）：`metrics().drawCalls ≤ 120`，**任意一帧**。
- 静态估算（未含阴影 pass，实测以验收为准）：level1 基线 placeholder ≈ 89（19 平台 + 19 lip + 31 金币 + 3 敌人 + 3 检查点×2 + 3 终点物件 + 8 角色），4 张残影 → ≈121；glTF 阶段基线 ≈ 95，残影 → ≈151。两种阶段都可能越线。
- #44 的 A1–A4 没有任何 draw call 断言，所以验收全绿，但预算可能已经破了。

## 目标

完成后以下每条都可观测：

1. 在 level1 出生点完成一次跳跃、**4 张残影同时可见的任意一帧**，`__MARIO3D__.metrics().drawCalls ≤ 120`；placeholder 与 glTF 就绪两个阶段都成立。
2. 残影相对「同场景、同一时刻无残影」的 draw call 增量 **≤ 4**（恢复 #44 冻结口径的 +4）。
3. #44 的 A1–A4 继续全绿；`make verify` 退出码 0；不修改 `specs/44/acceptance/**`。
4. 残影视觉仍可辨、不遮挡角色本体（人工 `human_gate`）；保持角色轮廓，允许统一单色 / 单材质。
5. 不新增外部资源或第三方依赖；残影仍随角色网格阶段切换；#44 的池上限 8、连续 20 次跳跃不增长继续成立。
6. 验收必须记录实测基线（无残影时的 draw calls），placeholder 与 glTF 各一个数。

## 非目标

- 顺带合并平台 / 金币 / 敌人的 draw call（基线是否已逼近 120 单独另卡）
- 修改 #44 的验收用例、spec 或状态机接口（`createTrail/update/ghosts/stats` 冻结）
- 改物理、输入、音频、HUD
- 把残影改成粒子、后处理或 motion blur
- 追求 0 增量

## 场景

### S1 placeholder 阶段跳跃

- Given 角色处于 placeholder（glTF 未加载完成）
- When 起跳并保持 4 张残影同时可见
- Then 采样到的任意一帧 `drawCalls ≤ 120`，且残影增量 ≤ 4

### S2 glTF 就绪阶段跳跃

- Given `view().character.assets.character === 'ready'`
- When 同上
- Then 同上

### S3 连续跳跃

- Given 连续 20 次最短跳跃
- When 每次落地后
- Then draw call 峰值不随跳跃次数增长；池不增长（沿用 #44 A3）

### S4 无残影基线

- Given 站立或跑动，没有跳跃
- When 采样
- Then 本卡不新增任何 draw call（残影全部隐藏）

### S5 视觉

- Given 跳跃中截图
- When 人看
- Then 残影可辨、不遮挡角色（人工）

## 验收草案

| # | 判据 | 怎么验 |
|---|---|---|
| A1 | placeholder 跳跃中任意帧 `drawCalls ≤ 120` | 浏览器：逐帧采样 `metrics()` |
| A2 | glTF ready 跳跃中任意帧 `drawCalls ≤ 120` | 同上 |
| A3 | 残影增量 ≤ 4（有残影帧 − 同场景无残影帧） | 浏览器：两次采样对比，记录基线数值 |
| A4 | #44 A1–A4 不回归；`make verify` 退出码 0 | 自动化 |
| A5 | 残影轮廓可辨、不遮挡角色 | **人工（`human_gate`）** |
| A6 | 无残影时不新增 draw call；池上限与复用仍成立 | 自动化（沿用 #44 A3） |

> A1–A4、A6 由 `role:test-designer` 写成 `specs/49/acceptance/*.test.js` 并冻结（生成 `MANIFEST.sha256`）后，本卡才可打 `agent:ready`。A5 永远由人判。

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 判据是绝对 `≤120`、增量 `≤4`，还是两者都要？ | 两者都要：ART-03 绝对值是硬门禁，增量 ≤4 是 #44 冻结口径 |
| Q2 | 压 draw call 时允许视觉退化到什么程度？ | 允许统一单色 / 单材质剪影，但必须保留角色轮廓；A5 人工判 |
| Q3 | 测量在什么时机、哪个场景？ | level1 出生点起跳，4 张全可见的最坏帧；placeholder 与 ready 各测一次 |
| Q4 | 允许用哪些手段？ | 允许 three 内置能力（`InstancedMesh`、`mergeGeometries`、单 mesh 代理），不新增依赖 |
| Q5 | 若基线本身已超 120（与残影无关），本卡顺带修吗？ | 不顺带：另开卡，但本卡验收必须记录基线数值 |
| Q6 | A5 的人工判据与 #44 A6 一致吗？ | 一致：跳跃中截图，残影可辨且不遮挡角色 |

## 爆炸半径

- 预期只改 `src/render/trail-view.js`（可能少量 `src/render/scene.js` 接线）
- 不改 `src/render/trail.js` 的状态机接口（#44 C1 冻结）
- 不改 `specs/44/acceptance/**`（只读）
- 新增 draw call 采样验收（`specs/49/acceptance/`，浏览器）
- 风险：合并 / 实例化后材质透明度、阴影、雾的表现；glTF 多材质可能逼出单色剪影取舍；测量会受相机视锥剔除影响，需固定机位

## 待澄清问题清单（必须人回答）

1. **视觉底线**：允许把残影压成单色剪影吗？（默认：允许，轮廓必须保留）
2. **基线归属**：若实测基线本身已超 120，本卡是否顺带处理？（默认：另开卡，本卡只记录数值）
3. **A5 判据**：沿用 #44 A6 的截图口径，由 owner 判？（默认：沿用）

## 拆卡建议

| 子卡 | role | 内容 | 依赖 |
|---|---|---|---|
| 49-TD | `role:test-designer` | 起草 `specs/49/acceptance/`（draw call 采样 + 增量 + 基线记录）并生成 `MANIFEST.sha256`，人冻结 | spec frozen |
| 49-DEV | `role:dev` | 改 `trail-view.js`（合并 / 实例化 / 单 mesh 代理），跑 #44 A1–A4 + 49 验收 + `VERIFY.log` | 49-TD 冻结 |
| A5 | `role:human` | 视觉确认（并入 49-DEV 的 `human_gate`，不单独开卡） | 49-DEV |

> 若选择顺带压基线（Q5 的另一种答案），追加一张独立的 `role:dev` 卡，不与本卡混在一起。

## 冻结口径（2026-11-25 拍板）

| 项 | 决定 |
|---|---|
| 视觉底线 | **允许**把残影压成单色剪影，但必须保留可辨识的角色轮廓与朝向；A5 人工判 |
| 基线归属 | **不顺带**修基线。本卡只负责「残影增量 ≤4」与「有残影帧 ≤120」；若实测基线本身 >120（与残影无关），另开卡，本卡只记录数值 |
| A5 口径 | 沿用 #44 A6：跳跃中截图，残影可辨且不遮挡角色，由 owner 判 |
| 测量口径 | level1 出生点起跳、4 张全可见的最坏帧；placeholder 与 glTF ready 各测一次；相机机位固定，避免视锥剔除影响 |
