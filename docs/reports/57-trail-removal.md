# 57 跳跃残影全部移除（只保留状态机读数）报告

- 卡：#57（仓库 ryanlxb/mario3d）
- 分支：`ryanlxb/trail-ground-fix`
- 决策来源：卡 #57 + owner 2026-11-29 决定「跳跃残影整件事不要了」
- 结论：运行时不创建、不渲染任何残影 mesh；`trail.js` 状态机与
  `view().effects.trail = { active, count }` 读数原样保留（#44 A1–A4 依赖它）。

## 1. 复现 / 验证数据

headless Playwright（Chromium，1280×720）驱动真实页面，在 level1 出生点点按跳跃，
逐帧采样 `metrics().drawCalls / triangles`、`view().effects.trail`、`snapshot()`。

「修复前」用请求拦截把 `src/render/scene.js` 换回 `HEAD`（= `a8ac425`，#57 之前的
版本），其余文件来自当前工作区；「修复后」直接跑工作区。两次都在
`trail.count == 4` 的那一帧截取 canvas（rAF 回调节点，避免截图耗时越过落地）。

| 采样点（count=4 帧） | 修复前 | 修复后 |
|---|---|---|
| `drawCalls` | **115**（基线 111，+4） | **111**（= 基线） |
| `triangles` | **15736**（基线 5688） | **5688**（= 基线） |
| 跳跃中 `drawCalls` 取值集合 | 111 / 112 / 114 / 115 | 仅 111 |
| 跳跃中 `triangles` 取值集合 | 5688 / 8200 / 13224 / 15736 | 仅 5688 |
| `effects.trail.count` 峰值 | 4 | 4 |
| `effects.trail.active` 跳跃期间 | true | true |
| 落地后 `drawCalls` | 111 | 111 |
| 截图帧相位 | `clip=fall`，`playerY=1.175`，tick 151 | `clip=fall`，`playerY=1.185`，tick 152 |

- 修复前：残影每张 1 个 draw call（#49 合并几何版本），4 张 = +4 calls / +10048
  三角；跳跃中相机逐帧稳定，增量只来自残影。
- 修复后：**整个跳跃过程中 drawCalls 与 triangles 恒等于无残影基线** —— 场景里
  不存在任何残影 mesh，逐帧无残影可画。
- 截图对照（同一跳跃相位 `count=4`）：
  - `docs/reports/57-before-jump.png` —— 角色身后可见半透明复制体；
  - `docs/reports/57-after-jump.png` —— 只有角色本体，无任何残影。
- `effects.trail` 形状未变：`{ active: boolean, count: number }`，跳跃期间
  `count` 仍按 1→4 增长（#44 A4 的 `count ≥ 1` 仍成立）。
- 全程无 `console.error` / `pageerror`（仅截图 ReadPixels 的性能 warning）。

## 2. 改了哪些文件

| 文件 | 改动 |
|---|---|
| `src/render/scene.js` | 删除 `createTrailView` 的 import、实例化、`sync()` 调用与 `restoreVisuals()` 里的 `clear()`；`trail` 状态机与 `trailState` 读数保持不变。改动处注明卡 #57 + owner 2026-11-29 决定。 |
| `docs/reports/57-*.png`（新增） | 修复前/后同一 `count=4` 帧截图。 |
| `docs/reports/57-trail-removal.md`（新增） | 本报告。 |

未改：`specs/44/**`、`specs/49/**`（含 acceptance 与 MANIFEST）、`src/sim/**`、
音频、`src/render/trail.js`（状态机照旧）、`src/render/trail-view.js` 与
`tests/unit/trail-view.test.js`（模块保留、只是不再接线，单测仍绿）。

## 3. verify 结果

`PATH=/opt/anaconda3/bin:$PATH make verify` → 退出码 0；`VERIFY.log` 首行：

```
exit=0
```

- `tests/unit/*.test.js`：175 tests / 175 pass / 0 fail（含 `trail-view.test.js`
  与 `trail-land-clear.test.js`）
- `specs/*/acceptance/*.test.js`：26 tests / 26 pass / 0 fail
  - #44 A1–A4 全绿（A4 浏览器实测跳跃期间 `count ≥ 1`）
  - #49 A1/A2：placeholder baseline=maxCalls=count4=88，ready 111，`delta=0`
  - #49 A3：两阶段残影增量均为 0（≤4）
  - #49 A6：两阶段 `afterClear == baseline`、`takeoff == baseline`
- 验收清单（在各 acceptance 目录内执行，MANIFEST 内是相对路径）：

```
$ (cd specs/44/acceptance && shasum -a 256 -c MANIFEST.sha256)
./README.md: OK ... ./helpers.mjs: OK        (8/8 OK)
$ (cd specs/49/acceptance && shasum -a 256 -c MANIFEST.sha256)
./README.md: OK ... ./helpers.mjs: OK        (10/10 OK)
```

> 环境注记（沿用 #56）：默认 `python3`（/usr/local/bin）没有 Playwright，浏览器
> 用例需要把 `/opt/anaconda3/bin` 放到 PATH 前；这是环境问题，与本次改动无关。

## 4. 剩余风险

1. **#49 A5 / #44 A6 人工视觉判据失去对象**：这两条要求「残影可辨、不遮挡角色」，
   现在画面上已没有残影，按 owner 2026-11-29 决定它们在语义上被 #57 取代；
   但 `specs/49/**` 是冻结资产，本卡未改，需 owner 在 issue 里记录这一取代关系。
2. **`trail-view.js` 成为未接线模块（死代码）**：按本卡要求保留（模块与其单测仍在，
   只是 `scene.js` 不再 import）；后续若要清理，应另开卡同时删模块与单测。
3. **状态机仍每帧生成 ghost 快照**：`trail.update()` 仍按 tick 创建最多 4 个
   纯 JS 对象（无 three 资源），这是 #44 A4 读数与 #49 A3/A6 的判据依据，成本可忽略；
   若未来彻底取消残影，需要先解冻并改写 #44/#49 验收，不能在本卡内做。
4. **测量依赖 Playwright 可用的 python3**：CI 需确保 `python3` 带 Playwright，
   否则浏览器用例会在 baseline 即失败。
