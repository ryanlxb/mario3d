# 卡 #58：删除跳跃残影，整体退役 #44 / #49

- 日期：2026-11-29
- 分支：`ryanlxb/trail-ground-fix`（基线 `c758bfb`）
- 决定：owner 2026-11-29 要求删除跳跃残影的**全部代码**，不留"看不见但还在跑"的状态机。

## 1. 删了什么

| 文件 / 位置 | 处理 |
|---|---|
| `src/render/trail.js` | 删除（纯 tick 驱动的残影状态机） |
| `src/render/trail-view.js` | 删除（three.js 残影投影 / draw-call 池） |
| `tests/unit/trail-view.test.js` | 删除 |
| `tests/unit/trail-land-clear.test.js` | 删除（导入 `createTrail`，随模块一起退役） |
| `src/render/scene.js` | 去掉 `createTrail` import、`trail`、`trailState`、`sync()` 的 `trail.update(...)`、`restoreVisuals()` 的 `trail.reset()/trailState`、`trailState()` 取值器及相关注释 |
| `src/main.js` | 去掉 `const trail = view.trailState();` 与 `view()` 的 `effects` 字段 |
| `src/render/character-constants.js` | 只改注释（不再提 trail-view）；`PLAYER_HALF_HEIGHT` / `PLAYER_COLORS` 仍被 `character.js` 使用，保留 |

删除后 `view()` 的字段为 `camera / character / ui / hud / audio`，不再有 `effects`；
线上一局内的残影状态机已不存在。

## 2. 改了哪些文件

- 修改：`src/render/scene.js`、`src/main.js`、`src/render/character-constants.js`
- 删除：`src/render/trail.js`、`src/render/trail-view.js`、
  `tests/unit/trail-view.test.js`、`tests/unit/trail-land-clear.test.js`
- 归档（纯 `git mv`，文件内容一字未改，`git diff --summary` 全部 100%）：
  `specs/44/**` → `specs/_archive/44/**`，
  `specs/49/**` → `specs/_archive/49/**`
- 新增：`specs/_archive/README.md`（退役原因、日期、取回方式）、本报告

`scripts/verify.sh` 的 glob 是 `specs/*/acceptance/*.test.js`，归档后路径多一层
（`specs/_archive/<id>/acceptance/`），实测默认清单只剩 `specs/1/acceptance/*.test.js`。

## 3. verify 结果

### `make verify`

- `VERIFY.log` 首行：`exit=0`
- 单测：`# tests 162 / # pass 162 / # fail 0`（单测文件由 25 个降为 23 个）
- 验收：`# tests 11 / # pass 11 / # fail 0`（只剩 `specs/1`；#44/#49 归档后
  验收总数从 28 降为 11，属预期）

### MANIFEST（criterion 4）

对 `specs/*/acceptance/MANIFEST.sha256` 逐个 `shasum -a 256 -c`（排除 `_archive`）：
`specs/1`、`specs/10`、`specs/12`、`specs/14`、`specs/16`、`specs/18`、`specs/20`、
`specs/37` 全部 `OK`。

### 浏览器实跑（criterion 2）

Playwright headless Chromium，1280×720：

```
LIVE OK {"effects": null,
 "viewKeys": ["camera","character","ui","hud","audio"],
 "beforeY": 0.8, "airborneY": 1.5646, "midY": 2.3583,
 "landedY": 0.8, "groundedAfterLand": true,
 "stepBeforeRestart": 205, "restartElapsedMs": 100.0, "restartX": 0,
 "pageErrors": [], "consoleErrors": []}
```

页面正常加载、能跳（y 0.8 → 2.36 → 0.8）、按 R 重开（elapsed 归零、x 回 0），
`pageerror` 与 `console.error` 均为空。截图 `58-mid-jump.png` / `58-after-land.png`
里只有单个角色，无残影拖尾。

### 已知波动

首次 `make verify` 有一次 `camera-browser` 用例失败
（`browser: view() camera tracks the player...`，按 W 后 player.x 未变化），
单独重跑该脚本通过（`CAMERA OK`），随后完整 `make verify` 复跑
`exit=0`、162+11 全绿。判定为浏览器首跑冷启动/时序抖动，与本次改动无关。

## 4. 剩余风险

- **`grep -rn "trail\|Trail\|残影\|拖尾" src/ tests/` 仍有 2 行命中**，位于
  `src/render/camera.js:207-208`，是描述相机指数平滑"会落后目标"的英文注释
  （`trails` / `trailing`），与跳跃残影无关。硬约束要求"不动相机"，故未改；
  排除该无关注释后 grep 无命中（`exit=1`）。
- 归档的 `specs/_archive/49/acceptance/a4_no_regression_44.test.js` 内部硬编码
  `specs/44/acceptance/...` 路径；归档目录不会被默认验收清单执行，若有人手动在
  原位置重跑需先取回 #44（取回方式见 `specs/_archive/README.md`）。
- `view().effects` 已被移除。仓库内已无读取方（grep 确认），但仓库外若有脚本读取
  该字段会得到 `undefined`。
- 无新增第三方依赖；未改物理 / 输入 / 音频 / 相机；未改 `docs/reports/**` 历史报告；
  未 push、未建 PR。
