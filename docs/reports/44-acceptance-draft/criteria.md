# 卡 #44 验收判据（草案）

> 来自 `specs/44/spec.md`「验收草案」。A1–A4 已写成可执行测试；A5 是验收入口
> 本身（由 G3 执行）；A6 是 `human_gate`。详细对照与红绿见 `README.md`。

| # | 判据 | 怎么验 | 文件 |
|---|---|---|---|
| A1 | 跳跃期间每 5 tick 生成一张，`count` 从 0 单调增到 4（起跳 tick count=0，+5/+10/+15/+20 各一张） | 纯状态机按固定 tick 驱动 | `a1_trail_spawn_cadence.test.js` |
| A2 | 透明度按生成顺序严格递减（第 1 张最不透明、第 4 张最淡）；落地后 ≤300ms（36 tick）`count=0` | 纯状态机 + `ghosts()[].opacity` | `a2_trail_opacity_clear.test.js` |
| A3 | 单次跳跃同时残影 ≤4；实例池上限 8；连续 20 次跳跃后累计分配数不增长 | 纯状态机 + `stats()` | `a3_trail_pool.test.js` |
| A4 | `view().effects.trail = { active, count }` 可读；glTF 就绪与 placeholder 两个阶段跳跃都生成残影；无 `console.error` | headless Chromium 实跑 | `a4_browser_placeholder.test.js` + `browser_trail_check.py` |
| A5 | `make verify` 退出码 0，既有单元与冻结验收不回归 | G3 闸门（`VERIFY.log` 首行 `exit=0`） | `a5_verify_gate.md` |
| A6 | 跳跃截图里残影可辨且不遮挡角色本体 | **人工 `human_gate`** | `a6_visual_human_gate.md` |

## 附带的场景覆盖（写在 spec「场景」里，未单列 A 号）

| 场景 | 覆盖在 |
|---|---|
| S2 最短跳跃至少 1 张、不残留 | A1 子测试 |
| S3 连续快速跳跃池不增长 | A3 |
| S4 模型未就绪/加载失败仍可用、无 `console.error` | A4 |
| S5 生成由模拟 tick 驱动、与渲染帧率无关 | A1 子测试（跨 20 tick 一次补齐 4 张） |
| S6 走出平台边缘下落不生成残影 | A1 子测试 |
