# ADR 0002：可变跳高改用 tick 量化 + JUMP_HOLD_FULL_TICKS = 4

- 状态：accepted
- 日期：2026-11-20
- 卡片：DEV1（#10）、DSN2（#9）；复盘卡 RETRO1（#25）
- supersedes：ADR 0001 中「可变跳高按连续截断实现」这一条（仅该条，其余不变）
- 被取代：无
- 配套证据：`report.json` → `jumpModelDecision` / `deviations`；`src/sim/tuning.js`
- 可执行检查：`tests/unit/contract.test.js`（`JUMP_MODEL` 与 `report.json` 一致、阈值落在 [4,12]）；
  `tests/unit/retro-v2.test.js`「tuning.js matches contract §6.1 unless report.json declares the deviation」；
  `tests/unit/feel.test.js` R1-A3/A6

---

## 1. 背景

契约 §3.3 的默认实现是**连续截断**：每 tick 若 `input.jump === false` 且
`vy > MIN_JUMP_CUT_SPEED`，就把 `vy` 截到 3 m/s。§3.3 同时写明：如果这个实现让
`specs/1/acceptance/a4_frame_independence.test.js`（30/144 Hz 同输入 2 s 位置差 ≤ 0.05 m）
变红，**不得改验收**，改用契约已授权的 tick 量化回退，并记录到 `report.json` 与
ADR 0001 风险表。

DEV1 实测：连续截断下，一个 50 ms 的跳键窗口在不同帧率下被采样到的 tick 数不同
（30 Hz ≈ 4 tick，144 Hz ≈ 6–7 tick），顶点因帧边界漂移，违反 R1-A6 的 0.05 m 门禁。
DSN2 §6.4 / R-2 已预判此结果，并建议把阈值从发布值 6 收到 4。

## 2. 备选

| 方案 | 做法 | 代价 |
|---|---|---|
| A. 连续截断（契约默认） | 每 tick 检查是否松键并截 `vy` | A4/R1-A6 实测变红；顶点依赖渲染帧率 |
| B. tick 量化，阈值保持 6（契约发布值） | 按住 < 6 tick 小跳，≥ 6 tick 满跳 | 30 Hz 一帧只覆盖 4 tick，50 ms 窗口在 30 Hz 会被判成小跳 |
| C. tick 量化，阈值 4（本决策） | 按住 < 4 tick 小跳，≥ 4 tick 满跳 | 两档不连续（50 ms 处 0.54 → 1.58 m）；需契约修订才成权威 |

## 3. 决策

采用 **C**：可变跳高改为 tick 量化，`JUMP_HOLD_FULL_TICKS = 4`（契约允许范围 [4,12] 的下沿）。

理由：4 是唯一同时满足「50 ms 轻点仍是满跳」与「30 Hz 下一帧 4 tick 也能触发满跳」的值；
这让 §3.3 的硬不变式（A4 全绿）在任何受支持帧率下都成立。产品侧接受两档不连续
（DSN2 R-6），由 UAT 观察是否需在下一版调阈值。

## 4. 后果

**变容易**

- A4 / R1-A6 在 30 Hz 与 144 Hz 下都稳定通过；变跳高行为可被自动化断言。
- 阈值语义简单（数 tick），不依赖帧采样密度。

**变难**

- 与契约 §6.1 发布值（6）不一致。在契约按本 ADR 修订（版本 +1 或新 ADR）之前，
  契约文本与实现存在已声明的偏离；`retro-v2.test.js` 会持续校验该偏离**必须**在
  `report.json` 中登记，否则失败。
- 短跳/满跳之间没有中间高度；若 UAT 认为手感需要中间档，需新 ADR 重新评估。
