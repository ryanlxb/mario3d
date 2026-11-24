# #39 玩家角色视觉升级：去方块化的原创低模

- 来源：GitHub issue #39「马里奥的 3D 模型适配」（2026-11-24）
- 状态：accepted（已完成实现与验证）
- 范围：**仅玩家角色**。敌人、金币、平台与关卡美术不动。

## 1. 目标

把玩家角色从「6 个盒子拼成的方块人」升级为圆润的风格化低模吉祥物，
让第三人称视角下不再读作方块。

## 2. 非目标

- 不引入任天堂资产、角色造型或可辨识近似（`docs/design/art-direction.md` §8.4）。
- 不改碰撞体、模拟、相机、关卡、敌人、金币、音效。
- 不改渲染管线（ADR 0001 / D3 冻结）。

## 3. 规格冲突与裁决（RFC）

issue 原文要求「马里奥的 3D 模型」，与 `art-direction.md` §6.3 / §8.4 的
「NEVER 制作与马里奥等角色可辨识近似的资产；红帽 + 大胡子 + 圆鼻子 +
双排扣工装裤是明确禁区」直接冲突，且使用任天堂模型属于 IP 侵权。

裁决（用户确认，2026-11-24）：**采用原创圆角低模**，保留平台跳跃吉祥物的
视觉机制（大头、短腿、高对比剪影、背包朝向线索），但**不使用**任天堂的
角色造型、配色组合或名称。`§8.4` 禁令不变。

## 4. 验收判据

| # | 判据 | 自动化证据 |
|---|---|---|
| A1 | 角色不再是盒体拼装：GLB 三角面 ≥ 600 且 ≤ 3000 | `tests/unit/character-model.test.js` |
| A2 | 头部圆润：Head 网格 ≥ 80 面、法线方向 > 12 | 同上 |
| A3 | 尺寸契约不变：高 1.55–1.65 m、水平 ≤ 0.95 m、脚底 y≈0 | 同上 |
| A4 | 锚带（`PLAYER_ANCHOR`）覆盖剪影高度 ≥ 40%（§6.3） | 同上 |
| A5 | 朝向线索保留：眼睛在 +Z、背包在 -Z | 同上 |
| A6 | 4 段规范动画 idle/run/jump/fall 不退化 | `tests/unit/assets.test.js` + `tests/unit/character.test.js` |
| A7 | 加载失败降级、零外部请求、无 console.error 不退化 | `tests/unit/character.test.js`（3 个浏览器用例） |
| A8 | 全量回归 `make verify` = exit 0 | `VERIFY.log` |

## 5. 实现

- `tests/tools/generate-character.mjs`：改用 icosphere/椭球程序化生成，
  flat shading，3 个材质（primary / anchor / accent），节点动画骨架
  （Torso / Head / ArmL / ArmR / LegL / LegR / Hips / Pack / Eyes / Hands / Boots）。
- `assets/models/scout.glb`：重新生成（约 134 KB，1,480 三角面，自包含）。
- `docs/design/art-direction.md` §6.2：手由「方块」改为「圆角手套」，追加变更记录。
- 模型仍由脚本可复现；`assets/credits.json` 中登记为 original work，无需改动。

## 6. 已知限制

- 肢体仍是**刚体节点转动**（非蒙皮骨骼）。在第三人称距离下可读，但近看仍有
  机械感；如需平滑变形，后续可开「程序化 + 蒙皮」卡。
- 占位体（模型加载中/失败时）仍是盒体图元；正常加载完成前仅出现数毫秒。
