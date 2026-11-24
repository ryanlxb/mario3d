# 39 马里奥风 3D 角色模型适配

- 状态：draft
- 规格版本：1
- 负责人：产品负责人（issue #39）
- 上游：`https://github.com/ryanlxb/mario3d/issues/39`

## 问题

- 玩家角色 `assets/models/scout.glb` 由 6 个方块拼成，屏幕上的观感就是「方格子」；issue #39 明确要求换成马里奥的 3D 模型。
- `docs/design/art-direction.md` §6.3 / §8.4 原本把「红帽 + 大胡子 + 背带裤」这类可辨识的马里奥近似列为发布阻断。产品负责人在本卡明确授权覆盖该禁令；仍然禁止使用任天堂的模型、贴图、音频等原始资产（§8.4 前半条继续有效）。

## 目标

- 用**程序化原创几何体**（球体 / 半球 / 盒体）重建玩家角色，具备马里奥风可辨识元素：红帽 + 帽檐、大圆鼻、胡子、红上衣、蓝背带裤、白手套、棕鞋、黄纽扣。
- 保持 v2 契约不回归：
  - 脚底 y=0，视觉身高 1.60 ± 0.05 m，水平外接 ≤ 0.90 m，前向 +Z；
  - 四个 canonical clip：`idle` / `run` / `jump` / `fall`，仍由快照推导；
  - GLB 自包含、无外部 URI、无贴图、≤ 2.5 MiB、三角面 ≤ 3000、材质 ≤ 6；
  - 加载失败仍回退占位体、只发一次 `console.warn`、不 `console.error`；
  - 页面零外部请求（沿用 A14）。
- 保留节点动画（不做骨骼/蒙皮），跑/跳/落的姿态与新模型匹配。

## 非目标

- 不修改关卡平台、敌人、金币、终点、HUD、音效的外观。
- 不引入外部模型/贴图/第三方依赖，不新增网络请求。
- 不复制任天堂原始资产，不复刻任天堂角色造型的精确比例/贴图。
- 不做面部表情、手指、布料、骨骼 IK。

## 场景

### S1 正常路径：玩家看到圆形角色

- Given 页面通过本地静态服务器打开，玩家角色 GLB 加载成功
- When 角色待机、跑动、起跳、下落
- Then 屏幕上是一个圆润的马里奥风角色（红帽、胡子、背带裤、白手套），四个动画状态正常切换，无控制台错误

### S2 尺寸与预算

- Given 新生成的 `assets/models/scout.glb`
- When 离线解析 GLB JSON / 包围盒
- Then 脚底 y≈0、身高≈1.60 m、宽 ≤0.90 m、帽檐在 +Z 侧、三角面 ≤3000、材质 =6、四个 clip 齐全、无外部 URI

### S3 降级

- Given 角色 GLB 返回损坏内容
- When 页面加载
- Then 占位体可见、`view().character.assets.character === 'error'`、一次 `console.warn`、无 `console.error`、模拟继续推进

## 验收判据

| # | 判据 | 怎么验 |
|---|---|---|
| A1 | 角色不再是 6 方块，包含 Head/Nose/Mustache/Cap/Brim/Eye/Overalls/Button/Glove/Shoe 等命名部件 | `tests/unit/character-model.test.js` |
| A2 | 三角面 ≥800 且 ≤3000；材质 =6；`glTF.extras.nintendoAssets === false` | 同上 |
| A3 | 脚底 y≈0、身高 1.55–1.65 m、宽 ≤0.90 m、帽檐 z>0.15 | 同上 |
| A4 | 单 GLB ≤2.5 MiB、无外部 buffer/image URI | 同上 + `tests/unit/assets.test.js` |
| A5 | 四态动画、加载成功/失败降级、零外部请求不回归 | `tests/unit/character.test.js`（浏览器） |
| A6 | 全量既有单测与冻结验收通过 | `make verify` |

## 视觉证据

- `docs/reports/39-character-model.png`：模型 3/4 视图（正面朝向 +Z）
- `docs/reports/39-character-ingame.png`：游戏内奔跑时的相机视角

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 是否要连关卡平台也去方块化？ | 不做；本卡只改玩家角色（产品负责人已确认） |
| Q2 | 是否接入任天堂原始模型？ | 禁止；只使用本仓库生成器产出的原创几何体 |

## 爆炸半径

- `tests/tools/generate-character.mjs`、`assets/models/scout.glb`
- `tests/unit/character-model.test.js`（新增）
- `docs/design/art-direction.md` §4.1 / §6.3 / §8.4（同步授权的例外）
- 不改 `src/render/**`：GLB 契约、加载器、动画别名映射全部保持不变

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-24 | 初稿：马里奥风原创角色，授权例外记录 | 产品负责人 / implementer |
