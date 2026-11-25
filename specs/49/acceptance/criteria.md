# 卡 #49 验收判据（草案）

> 来自 `specs/49/spec.md`「验收草案」（status frozen）。A1–A4、A6 已写成可执行
> 测试；A5 是 `human_gate`。详细对照、红绿证据与 spec 冲突见 `README.md`。

| # | 判据 | 怎么验 | 文件 | 当前状态（未修复基线） |
|---|---|---|---|---|
| A1 | placeholder 跳跃中任意帧 `drawCalls ≤ 120` | 浏览器逐帧采样 `metrics()` | `a1_placeholder_draw_budget.test.js` | 🟢 绿（实测 116，见冲突 C1） |
| A2 | glTF ready 跳跃中任意帧 `drawCalls ≤ 120` | 同上 | `a2_gltf_draw_budget.test.js` | 🔴 红（实测 231） |
| A3 | 残影增量 ≤ 4（有残影帧 − 同场景无残影基线） | 浏览器两阶段采样对比 | `a3_trail_draw_delta.test.js` | 🔴 红（ready +120 / placeholder +28） |
| A4 | #44 A1–A4 不回归；`make verify` 退出码 0 | 重跑冻结 #44 测试 + 外层闸门 | `a4_no_regression_44.test.js`（+ README §4 闸门） | 🟢 绿（回归闸门） |
| A5 | 残影轮廓可辨、不遮挡角色 | **人工 `human_gate`** | `a5_visual_human_gate.md` | ⚪ 人工 |
| A6 | 无残影时不新增 draw call；池上限与复用仍成立 | 浏览器清零/起跳帧对比 + 重跑 #44 A3 | `a6_no_ghost_draw.test.js` | 🟢 绿（回归闸门） |

辅助文件：
- `browser_draw_check.py` —— headless Chromium 逐帧测量（只测量、输出 JSON）。
- `helpers.mjs` —— 测量缓存、阈值常量、跑冻结 #44 测试。

## 覆盖的场景（spec「场景」节）

| 场景 | 覆盖在 |
|---|---|
| S1 placeholder 阶段跳跃 | A1 / A3（placeholder 阶段） |
| S2 glTF 就绪阶段跳跃 | A2 / A3（ready 阶段） |
| S3 连续跳跃（池不增长、峰值不随次数增长） | A6 第二半（复用 #44 A3）+ A2 绝对门禁 |
| S4 无残影基线不新增 draw call | A6 第一半 |
| S5 视觉（人工） | A5 |
