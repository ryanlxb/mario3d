# 卡 #49 验收草案：拖尾残影 draw call 拉回预算

- 来源：issue #49 / `specs/49/spec.md`（状态 **frozen**，commit `ff6a65f`）
- 角色：`role:test-designer` 起草，**等人审 → promote 进 `specs/49/acceptance/` 并冻结**。
  本目录不是冻结资产；按约定**未生成 `MANIFEST.sha256`**。
- 依赖：#44（实现已合入 main，`fea4705` / #48）。

> **实现状态：#49 尚未交付。** `src/render/trail-view.js` 仍为每张残影克隆
> 整个 `Player` group（`source.clone(true)`），最后一次改动是 #44 的 `fea4705`。
> 因此 A2/A3 现在为红是**预期**的，不是缺陷。

---

## 1. 判据 → 文件 对照表

| 判据 | 文件 | 当前状态（#49 未修复基线） | 判定方式 |
|---|---|---|---|
| A1 placeholder 跳跃中任意帧 `drawCalls ≤ 120` | `a1_placeholder_draw_budget.test.js` | 🟢 绿（实测 116） | headless Chromium 逐帧 `metrics()` |
| A2 glTF ready 跳跃中任意帧 `drawCalls ≤ 120` | `a2_gltf_draw_budget.test.js` | 🔴 红（实测 231） | 同上 |
| A3 残影增量 ≤ 4 | `a3_trail_draw_delta.test.js` | 🔴 红（ready +120 / placeholder +28） | 同上，两阶段对比基线 |
| A4 #44 A1–A4 不回归；`make verify` exit 0 | `a4_no_regression_44.test.js` + 外层闸门 | 🟢 绿（#44 9/9 通过） | 重跑冻结 #44 测试 |
| A5 残影轮廓可辨、不遮挡角色 | `a5_visual_human_gate.md` | ⚪ 人工 | **`human_gate`** |
| A6 无残影时不新增 draw call；池上限/复用 | `a6_no_ghost_draw.test.js` | 🟢 绿（清零后回到基线；#44 A3 通过） | 浏览器 + 重跑 #44 A3 |

辅助文件：

- `browser_draw_check.py` —— 一个浏览器进程、两个阶段页面；逐帧读
  `__MARIO3D__.metrics().drawCalls`，**只测量并输出 JSON**，阈值留给各测试断言。
- `helpers.mjs` —— 测量结果进程内缓存、阈值常量、跑冻结 #44 测试（含防假绿）。
- `criteria.md` —— 判据总表 + 场景覆盖映射。

---

## 2. 红/绿证据（当前基线 = #49 未修复）

测量口径：level1 出生点**原地起跳**，固定视口 1280×720，逐帧采样；`baseline`
= 起跳前静止（`count=0`）的 drawCalls，`count4` = 4 张残影同时可见帧的最大值。

| 阶段 | baseline（无残影） | count4（4 张） | maxCalls | delta |
|---|---:|---:|---:|---:|
| glTF ready | 111 | 231 | 231 | **+120** |
| placeholder | 88 | 116 | 116 | **+28** |

这是**同一场景逐帧**采样，数值稳定（`baselineMin===baselineMax`），`count` 与
drawCalls 一一对应（ready：count 0→111、1→141、3→201、4→231；placeholder：
0→88、1→95、3→109、4→116）。

```text
$ node --test --test-concurrency=1 docs/reports/49-acceptance-draft/*.test.js
# [A1] placeholder baseline=88 maxCalls=116 count4=116 delta=28
ok 1 - A1 placeholder 跳跃中任意帧 drawCalls ≤ 120，并记录实测基线
not ok 2 - A2 glTF ready 跳跃中任意帧 drawCalls ≤ 120
   error: glTF ready 跳跃中最大 drawCalls=231 超过 ART-03 预算 120（基线=111，4 张帧=231）
not ok 3 - A3 残影增量 ≤ 4（placeholder 与 glTF ready 两阶段）
   error: 残影增量超出预算：
          ready: 残影增量=120（基线 111 → 4 张 231） 超过 #44 冻结口径 4
          placeholder: 残影增量=28（基线 88 → 4 张 116） 超过 #44 冻结口径 4
ok 4 - A4 #44 A1–A4 冻结验收不回归
ok 5 - A6 无残影时 drawCalls 回到基线（两阶段）
ok 6 - A6 池上限与复用：#44 A3 仍通过
# tests 6 / pass 4 / fail 2
```

红在**具体判据**上（231 > 120、增量 120/28 > 4），不是环境/加载偶发错误。

---

## 3. 断言不是空转：每条都能区分「做完了 / 没做完」

| 断言 | 若实现没做完 / 偷懒会怎样 | 当前证据 |
|---|---|---|
| A2 `maxCalls ≤ 120` | 残影克隆整组 → 231 | 🔴 直接在当前实现上红 |
| A3 `maxCallsAtCount4 − baseline ≤ 4` | 每张残影 30/7 draw call → +120/+28 | 🔴 直接在当前实现上红 |
| A1 `maxCalls ≤ 120`（placeholder） | —— | 🟢 **当前实现已满足 116**，见下 |
| A4 重跑 #44 A1–A4 | 改动破坏 #44 冻结行为 → 子进程非 0 | 🟢 回归闸门（见下） |
| A6 清零后 `drawCalls === baseline` | 隐藏残影/空池仍被绘制 → 高于基线 | 🟢 回归闸门（见下） |

**A1 是非区分判据（诚实说明）。** spec 静态估算 placeholder「4 张 → ≈121」，
但**实测只有 116 ≤ 120** —— 未修复的实现在 placeholder 阶段已经满足 A1。因此
A1 对 placeholder 不能区分修复前后，**真正区分 placeholder 的是 A3（增量 28 > 4）**。
保留 A1 是因为它是 ART-03 的绝对硬门禁，且其断言代码路径与 A2 完全相同 ——
A2 在真实数据上变红，已证明「浏览器测量 + `maxCalls ≤ budget` 断言」这条链路
不是空转。详见第 4 节 C1。

**A4 / A6 是回归闸门**（当前绿）。它们的变红条件分别是：#44 冻结测试失败、
隐藏残影在 `count=0` 时仍产生 draw call。已证明回归闸门**能传递失败**：

```text
$ node -e "... runNodeTests(['/tmp/redprobe/always_fail.test.mjs']) ..."
status= 1 (期望非 0)          # 子测试的失败被如实上传
not ok 1 - synthetic failure
# fail 1
```

> ⚠️ 设计期发现并修掉一个会造成**假绿**的坑：本测试自身运行在 `node --test`
> 子进程里，环境带 `NODE_TEST_CONTEXT=child-v8`。若原样透传给嵌套的
> `node --test`，Node 会以「递归调用 run()」为由**跳过全部文件并 exit 0**。
> `helpers.runNodeTests()` 已清掉该变量，并额外拒绝「exit 0 但输出无
> `# pass`」的结果。

A6 的测量确实会对残影敏感（跳跃中 drawCalls 从 111 涨到 231），所以「隐藏残影
仍被绘制」这类回归一定会体现在 `afterClearCalls > baseline` 上。

---

## 4. ⚠️ 待澄清的 spec 冲突（冻结前请人拍板，比测试本身更值钱）

### C1. 实测与 spec 静态估算不符；A1 在 placeholder 上是「已达标」

- spec：placeholder 基线 ≈89、4 张 → ≈121；glTF 基线 ≈95、4 张 → ≈151。
- 实测：placeholder 基线 **88**、4 张 **116**（未越线）；glTF 基线 **111**、
  4 张 **231**。
- 结论：placeholder 的 A1 **在未修复实现上就是绿的**，无法区分修复；glTF 的
  问题比 spec 估计（151）**更严重**（231）。基线也不是 95 而是 111 —— 只剩
  9 个 draw call 的余量。
- 请确认：接受「A1 在 placeholder 阶段是硬门禁但不具区分力，区分力由 A3 承担」；
  且按 Q5 的裁定，基线 111 未超 120，本卡不顺带压基线。

### C2. 「固定机位」无法通过公开 API 实现，A3 改用同场景原地起跳作基线

spec「冻结口径」要求固定机位以避免视锥剔除。但 `__MARIO3D__` 是只读的
（`view()`/`metrics()`/`snapshot()`），相机由 `src/render/camera.js` 跟随玩家，
验收侧无法锁死机位。草案的处理：**原地起跳**（不按方向键）时相机水平位置不变，
用「起跳前静止基线」对比「4 张帧」，实测 drawCalls 只随残影数量变化、逐帧稳定
（第 2 节数据）。请确认接受这个代理口径；若未来场景/相机改动导致剔除抖动，A3
会以「基线不稳定」失败（已内建该保护），需回到固定机位方案。

### C3. 「增量 ≤4」与 glTF 多材质存在张力，可能逼出单材质剪影

glTF 角色为多材质/多绘制组，每张残影实测 **+30** draw call（placeholder 每张
+7）。若 dev 用「合并/实例化但保留 6 个材质」，所有残影合起来仍会是 ≥6 个 draw
call，**超过 ≤4**。也就是说 ≤4 很可能要求把残影压成**单材质剪影**（冻结口径
允许）。请确认：这是可接受的设计方向；并提醒 A5（人工）必须确认单色剪影仍
「可辨、不遮挡」。若 owner 认为「多材质 ≥6」也可接受，需要把 A3 的 4 改成 6
（但那是改冻结口径，应走 RFC）。

### C4. A4 的「`make verify` exit 0」不能写成测试，必须是外层闸门

`verify.sh` 会自动发现 `specs/*/acceptance/*.test.js`；若在 A4 测试里再调
`make verify` 会递归。草案：A4 的 `.test.js` 只重跑 #44 A1–A4；`make verify
exit=0` 由 owner/CI 执行，`VERIFY.log` 首行须为 `exit=0`。与 #44 的 C7 同处理。

### C5. A6「无残影时不新增 draw call」的严格读法

草案按 S4「残影全部隐藏」严格执行：清零后（`count=0, active=false`）drawCalls
必须**精确等于**起跳前基线。这意味着：即便用常驻 `InstancedMesh`，`count=0` 时
也必须 `visible=false`（`instanceCount=0` 仍可能提交一次绘制）。若 owner 认为
「常驻空池 +1 draw call」可接受，需要放宽 A6。

### C6. issue `card-meta` 的 `status` 与 `spec.md` 不一致

issue #49 正文 `card-meta` 仍是 `"status": "draft"`，但 `specs/49/spec.md` 已是
`frozen`（`ff6a65f`）。建议把 `card-meta.status` 同步为 `frozen`，避免下游机器
读误判（同 #44 C6）。

### C7. 本草案位置与冻结位置

`specs/**/acceptance/**` 对实现者/验收者只读（guard hook），所以草案落在
`docs/reports/49-acceptance-draft/`。草案目录与 `specs/49/acceptance/` 深度相同
（`parents[3]` 都是仓库根），promote 后相对路径无需修改。**MANIFEST 由人冻结时
生成**，本目录未生成。

### C8. 每张残影的真实成本远高于 spec 所述（帮助 dev 估工）

- placeholder：每张 **+7**（spec 说 8 mesh）；glTF ready：每张 **+30**
  （spec 说 14 mesh / 6 材质）。ready 下约为 mesh 数的 2 倍，疑似多
  primitive / 多材质绘制组。
- 影响：dev 若只做「合并 14 个 mesh 为 1 个但保留多材质」，达不到 ≤4。建议直接
  朝「所有残影 1 个 draw call（单材质）」设计，并与 A5 一起验收。

---

## 5. 如何 promote 并冻结

人审完第 4 节、必要时改 spec 后：

```bash
# 1. 整目录移入冻结位置（草案与冻结位置深度相同，相对 import / ROOT 无需改）
mkdir -p specs/49/acceptance
cp -R docs/reports/49-acceptance-draft/. specs/49/acceptance/

# 2. 生成清单（在 acceptance 目录内执行，路径为 ./xxx）
cd specs/49/acceptance
find . -type f ! -name MANIFEST.sha256 -exec shasum -a 256 {} \; | sort -k2 > MANIFEST.sha256

# 3. 校验
shasum -a 256 -c MANIFEST.sha256
```

然后：

- 把 issue `card-meta.status` 改为 `frozen`（见 C6）。
- 打 `acceptance:frozen`（或流水线约定标签），去掉 `acceptance:draft` /
  `state:blocked`。
- Dev 接单后跑 `make verify`，`VERIFY.log` 首行必须是 `exit=0`。
- promote 后 `make verify` 会自动发现 `specs/49/acceptance/*.test.js`
  （A1/A2/A3/A6 各启动一次浏览器测量，A4 再重跑一遍 #44，整套约 45s；
  依赖 `python3` + `playwright`，当前环境已具备）。

---

## 6. 运行方式（草案阶段）

```bash
# 仅测量，打印 JSON（排查用）
python3 docs/reports/49-acceptance-draft/browser_draw_check.py

# 跑全部判据
node --test --test-concurrency=1 docs/reports/49-acceptance-draft/*.test.js
```
