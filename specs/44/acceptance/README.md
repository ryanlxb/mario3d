# 卡 #44 验收草案：角色跳跃拖尾残影

- 来源：issue #44 / `specs/44/spec.md`（状态 frozen，commit `f4ca6c4`）
- 角色：`role:test-designer` 起草，**等人审 → 冻结**。本目录不是冻结资产。
- 实现状态：**尚未交付**（仓库里没有 `src/render/trail.js`，`view()` 也没有
  `effects`）。因此 A1–A4 现在全部为红——这是预期的，不是缺陷。

> 结论先说：**实现未先于验收合并**，本卡缺的是验收而不是实现。下面的断言按
> spec 定义“做完了长什么样”，而不是描述现有代码。

---

## 1. 判据 → 文件 对照表

| 判据 | 文件 | 当前状态（无实现基线） | 判定方式 |
|---|---|---|---|
| A1 每 5 tick 一张、count 0→4 | `a1_trail_spawn_cadence.test.js` | 🔴 红（4 个子测试） | 纯状态机 `src/render/trail.js` |
| A2 透明度递减、落地 ≤300ms 清零 | `a2_trail_opacity_clear.test.js` | 🔴 红（2 个子测试） | 纯状态机 |
| A3 池上限 8、20 次跳跃不增长 | `a3_trail_pool.test.js` | 🔴 红（1 个测试） | 纯状态机 |
| A4 placeholder 可用、无 console.error | `a4_browser_placeholder.test.js` + `browser_trail_check.py` | 🔴 红（`view().effects.trail` 不存在） | headless Chromium |
| A5 `make verify` exit=0、不回归 | `a5_verify_gate.md` | ⚪ 由 G3 执行（非 `.test.js`） | `make verify CARD=44` |
| A6 截图残影可辨、不遮挡 | `a6_visual_human_gate.md` | ⚪ 人工 `human_gate` | 人判 |

辅助文件：`helpers.mjs`（加载器 + 形状断言 + API 契约注释）、`criteria.md`（判据总表）。

---

## 2. 红/绿证据（当前基线 = 无实现）

```text
$ node --test docs/reports/44-acceptance-draft/a1_*.test.js \
             docs/reports/44-acceptance-draft/a2_*.test.js \
             docs/reports/44-acceptance-draft/a3_*.test.js \
             docs/reports/44-acceptance-draft/a4_*.test.js
# tests 9 / pass 0 / fail 9

A1–A3 的失败信息：
  缺少 src/render/trail.js —— 卡 #44 的实现尚未交付（本验收应在此变红）。

$ python3 docs/reports/44-acceptance-draft/browser_trail_check.py
TRAIL FAIL: ready: view().effects.trail 不存在或不可读
exit=1
```

红在**具体断言**上，而不是加载/环境偶发错误：A1–A3 指向缺失的
`src/render/trail.js`，A4 指向缺失的 `view().effects.trail`。

### 为什么不需要“旧实现基线”

任务要求“若新测试现在是绿的，就用旧实现跑一遍证明它能变红”。本套件现在**已经是
红的**（没有实现），已证明它能区分“做完了 / 没做完”。无需再构造旧实现。

### 断言不是空转：每条都有明确的失败模式

| 断言 | 若实现“偷懒/写错”会怎样 |
|---|---|
| 起跳 tick `count===0` | 起跳即生成一张 → 红 |
| `spawnTicks === [5,10,15,20]` | 每帧生成 / 每 tick 生成 → 红 |
| 跨 20 tick 一次 `update` 补齐 4 张 | 按渲染帧生成 → 红 |
| 无 `jump` 事件不生成 | 把“离地”当“跳跃” → 红 |
| `ghosts()[i].opacity` 严格递减 | 恒定透明度 / 递增 → 红 |
| 落地前 tick 21–29 仍为 4 张 | 按生成后计时淡出、不等落地 → 红 |
| 落地后 36 tick 归零 | 永不清理 → 红 |
| `stats().allocated` 首次后不再增长 | 每次跳跃都 `new Mesh` → 红（20 次后 ~80） |
| A4 两个阶段跳跃 `count>0` | 只写单测、不接线到 `scene`/`main` → 红 |

---

## 3. ⚠️ 待澄清的 spec 冲突（比测试本身更值钱，冻结前必须拍板）

### C1. `src/render/trail.js` 的 API 没有冻结
spec 只写“纯状态机与 three 适配可分离，便于 Node 单测”，没有逐字段规定接口。
验收侧在 `helpers.mjs` 顶部钉死了最小接口（`createTrail / update(snap, events) /
ghosts() / stats()`，见文件注释）。**Dev 若想换签名，必须在冻结前改 spec，否则
验收按本草案判。** 请人确认这套 API。

### C2. A2 “断言材质 opacity” 与 “纯状态机” 自相矛盾
A2 同一行既写“自动化：纯状态机模块”，又写“并断言材质 opacity”。纯状态机不持有
three 材质，二者不可能同时成立。草案按“状态机暴露 `ghost.opacity`，适配层把它写进
材质”处理；**若要求直接断言 three 材质，必须把 A2 改成浏览器测试**。请人确认口径。

### C3. 同时可见上限到底是 4 还是 8？（draw call 预算冲突）
- spec 目标 1 / issue 风险：“默认 4 张”“最多 4 张同时可见，draw call +4”。
- spec 目标 5：“实例池上限 8”。
- 若允许两次跳跃的残影**重叠**显示，可能同时 8 张、draw call +8，与“+4”预算打架；
  若“残影不跨跳跃串位”（S3）意味着新跳跃清掉旧残影，则同时恒 ≤4、池 8 永远占不满。
- 草案 A3 回避重叠场景，只断言“单次 ≤4、`allocated` ≤8、20 次不增长”。
  **请人明确：是否允许跨跳跃重叠显示？draw call 预算是 +4 还是 +8？**

### C4. 第一张残影的生成时刻
A1 写“`count` 从 0 单调增到 4”，但没说第一张是起跳 tick 生成还是 +5 tick。
草案取字面读法：**起跳 tick `count=0`，+5 tick 第一张**。若你的意图是起跳即生成，
A1 的首条断言需要改。请人确认。

### C5. `active` 的语义未定义
spec 只给字段名 `{ active, count }`。草案定义 `active = 跳跃进行中 或 count>0`。
请人确认。

### C6. issue 的 `card-meta.status` 与 `spec.md` 不一致
issue 正文 `card-meta` 仍是 `"status": "draft"`，但 `specs/44/spec.md` 已是
`frozen`（#46）。G1 按 spec.md 文件判，但 card-meta 是机器读的，**建议同步改成
`frozen`**，避免下游误判。

### C7. A5 不能做成 `.test.js`
把它写成会被 `verify.sh` 自动发现的测试，会在 `make verify` 里再次调用
`make verify`（递归）。因此 A5 用 `a5_verify_gate.md` 交给 G3。请人确认接受。

### C8. 小提示（非冲突）
- S5 只在「场景」里，不在 A1–A6 表；草案把“tick 驱动、帧率无关”并入 A1。
- `40ms` 与 120Hz 不对齐已由 spec Q4 拍板取整为每 5 tick（≈41.7ms），一致。
- A6 依赖人工；A4 依赖本地 `playwright`（当前环境已装）。

---

## 4. 如何 promote 并冻结

人审完第 3 节、必要时改 spec 后：

```bash
# 1. 整目录移入冻结位置（草案与冻结位置深度相同，相对 import 无需改）
mkdir -p specs/44/acceptance
cp -R docs/reports/44-acceptance-draft/. specs/44/acceptance/

# 2. 生成清单（在 acceptance 目录内执行，路径为 ./xxx）
cd specs/44/acceptance
find . -type f ! -name MANIFEST.sha256 -exec shasum -a 256 {} \; | sort -k2 > MANIFEST.sha256

# 3. 校验
shasum -a 256 -c MANIFEST.sha256
```

然后：

- 把 issue `card-meta` 的 `status` 改成 `frozen`，并把 acceptance 判据同步到 A1–A6。
- 打 `acceptance:frozen`（或按流水线约定），去掉 `acceptance:draft` / `state:blocked`。
- Dev 侧接单后跑 `make verify CARD=44`，`VERIFY.log` 首行必须是 `exit=0`。

> 本草案**没有**生成 `MANIFEST.sha256`（按约定由人冻结时生成）。

---

## 5. 一个实现上的提醒（不是判据）

`scene.sync(snap, dt, events)` 每**渲染帧**调用一次，而生成要按**模拟 tick**
（`snap.stepCount`）计数。`update()` 必须处理“一帧跨多个固定步”的补齐，否则 30fps
下会漏张。A1 的跨 20 tick 用例专门锁这一点。
