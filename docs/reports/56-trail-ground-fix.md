# 56 跑步拖影修复报告

- 卡：#56（仓库 ryanlxb/mario3d）
- 分支：`ryanlxb/trail-ground-fix`
- 结论：根因是 #44 的「落地后残影保留 300ms」，不是跑动状态生成残影。已改为**落地当 tick 立即清空**，空中段行为不变。

## 1. 复现数据

headless Playwright（Chromium）驱动真实页面：地面跑动 → 起跳 → 落地 → 继续跑动，逐帧采样
`__MARIO3D__.view().effects.trail.count` 与 `snapshot().stepCount`。

### 修复前（main @ 3370567）

| 窗口 | 观测 |
|---|---|
| 起跳前地面跑动（19 帧） | `max count = 0` —— 跑动本身不生成残影 |
| 空中段（31 帧） | `max count = 4` —— 符合 #44 |
| 落地帧 | frame 55 / tick 174，`count = 4` |
| 落地后 40 个渲染帧中 | 14 帧 `count = 4`（全部为 grounded 地面帧） |
| 最后一次可见 | land + 34 tick（≈283ms），期间又在地面跑出 1.43m |

即：落地后约 0.28 秒里，4 张空中快照一直留在正在跑动的角色身后。

证据图：`docs/reports/56-before-land-residue.png`（落地约 80ms 后截图，可见角色身后 4 层半透明残影）。

### 修复后

| 窗口 | 观测 |
|---|---|
| 起跳前地面跑动（19 帧） | `max count = 0` |
| 空中段（31 帧） | `max count = 4`（不变） |
| 落地帧 | frame 51 / tick 175，`count = 0` |
| 落地后 40 个渲染帧中 | `count > 0` 的帧数 = **0** |

证据图：`docs/reports/56-after-land-residue.png`（与修复前同一时刻，只有角色本体，无残影）。

## 2. 改了哪些文件

| 文件 | 改动 |
|---|---|
| `src/render/trail.js` | `land()` 落地即 `clearGhosts()`；删除 `landedTick` / `clearTicks` / `DEFAULT_CLEAR_WITHIN_MS` / `MS_PER_TICK` 及 `clearWithinMs` 选项（无调用方使用）。空中生成逻辑（每 5 tick、≤4 张、透明度递减）未改。 |
| `tests/unit/trail-land-clear.test.js`（新增） | 6 个测试：落地当 tick 清零、落地后跑动恒 0、最短跳跃清零、空中节奏不变、非跳跃落地不生成、清空后可再次生成。修复前其中 3 个为 RED。 |
| `docs/reports/56-*.md/png`（新增） | 本报告与修复前/后截图。 |

未改：`specs/44/**`、`specs/49/**`、`src/sim/**`、音频、验收脚本、`src/render/trail-view.js`（无需改：`ghosts()` 变空后视图自动隐藏槽位）。

TDD 证据（先 RED 后 GREEN）：

```
# 修复前
not ok 1 - #56 跳跃落地当 tick 起 count 立即归零（不再保留 300ms）
not ok 2 - #56 落地后继续跑动：所有地面帧 count 恒为 0
not ok 3 - #56 最短跳跃（点按）落地当 tick 也清零
ok 4/5/6（空中节奏、非跳跃落地、清空后再起跳）
```

## 3. verify 结果

- `node --test tests/unit/trail-land-clear.test.js` → 6/6 pass
- `node --test specs/44/acceptance/a1_trail_spawn_cadence.test.js a2_trail_opacity_clear.test.js a3_trail_pool.test.js` → 8/8 pass（A1–A3 仍绿）
- `PATH=/opt/anaconda3/bin:$PATH make verify` → 退出码 0；`VERIFY.log` 首行：

```
exit=0
```

  - `tests/unit/*.test.js`：175 tests / 175 pass / 0 fail
  - `specs/*/acceptance/*.test.js`：26 tests / 26 pass / 0 fail

- 验收清单：

```
$ (cd specs/44/acceptance && shasum -a 256 -c MANIFEST.sha256)
./README.md: OK ... ./helpers.mjs: OK        (8/8 OK)
$ (cd specs/49/acceptance && shasum -a 256 -c MANIFEST.sha256)
./README.md: OK ... ./helpers.mjs: OK        (10/10 OK)
```

> 注：任务里 `shasum -a 256 -c specs/44/acceptance/MANIFEST.sha256` 从仓库根执行会失败，
> 因为 MANIFEST 内是相对路径（`./README.md` 等），必须在对应 acceptance 目录内执行。
> 这是 manifest 的既有性质，非次改动引入。

> 环境注记：本机默认 `python3`（/usr/local/bin, 3.9）未安装 Playwright，浏览器用例在
> 修复前 baseline 即失败；改用 `/opt/anaconda3/bin/python3`（已装 Playwright + 缓存浏览器）
> 置于 PATH 后全绿。这是环境问题，与本次代码改动无关。

## 4. 剩余风险

1. **无淡出过渡**：残影在落地那一 tick 直接消失（符合本卡“落地即清空”的可观测要求），与 #44「≤300ms 内消失」兼容，但没有渐隐动画；若产品后续要淡出，需要新的 spec。
2. **`clearWithinMs` 选项被移除**：仓库内无调用方（仅 `specs/44/acceptance/helpers.mjs` 注释提及其默认值）。若仓库外有调用者传该选项，现在会被静默忽略。
3. **浏览器复现用了空中制动**：为落在 10×10 出生平台内，跳跃中松开方向键；这只影响水平位移，不影响 trail 的生成/清空逻辑（后者由 sim tick 与 jump/land 事件驱动）。
4. **A6 人工视觉判据未重新执行**：空中段数值上仍为 4 张且节奏不变；建议在合并前由人按 #44 A6 再看一眼空中截图。
5. **make verify 依赖 Playwright 可用的 python3**：默认 PATH 下 14 个浏览器用例会失败（baseline 已如此）；CI 需确保 `python3` 具备 Playwright。
