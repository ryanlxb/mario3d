# 流水线：卡的状态机与闸门

这份文档定义 **mario3d 的卡怎么从想法走到合并**。它说明每一步谁来做、什么条件才能进下一步、谁能改标签。
写它是因为：标签有 60 个，但没有任何地方说清楚它们之间的顺序和权限 —— 半年后没人读得懂，新 agent 更读不懂。

---

## 0. 入口：需求从哪里进来

**只有一个正式入口：GitHub issue，用「需求 / 想法」模板**（`.github/ISSUE_TEMPLATE/requirement.yml`，会自动打上 `state:proposed`）。

模板只强制两件事：**现在哪里疼**、**完成后什么会不一样**。其余（非目标、验收草案、角色猜测）可以留空 —— 空白正是要锤炼的地方。

两种推进方式，选一种即可：

| 方式 | 怎么做 | 适合 |
|---|---|---|
| **异步**（可追踪，推荐） | 在 issue 里评论：`@orca-bots mario3d-spec 帮我锤炼这个需求` | 想法还模糊、需要几轮往返 |
| **同步**（快） | 打开 Orca 里 `mario3d-spec` 的 chat，直接说「我想做 X」 | 边聊边想清楚 |

协调者（`mario3d-spec`）在这一步的产出固定是三样，缺一不可：

1. `specs/<n>/spec.md` 草案（问题 / 目标 / **非目标** / 场景 / 验收草案）
2. **待澄清问题清单**（它自己想不清楚、必须你回答的）
3. 建议拆成哪几张子卡、各带什么 `role:`

**然后由人把 spec 从 `draft` 改成 `frozen`。** 这是唯一一处不需要 agent 参与的判断 —— 没冻结的 spec 不许拆卡、不许进 G1。

> 为什么不让 bot 自己冻结：spec 是后续所有自动化的判据来源。判据由出题人自己盖章，等于没有判据。

---

## 1. 对象模型

| 对象 | 是什么 | 谁维护 | 生命周期 |
|---|---|---|---|
| **卡（issue）** | 一个工作单位，一个契约 | 人 / BA | 到合并为止 |
| **spec** | `specs/<id>/spec.md`，需求的真相 | BA（人冻结） | 长期 |
| **acceptance** | `specs/<id>/acceptance/*.test.js` + `MANIFEST.sha256` | test-designer 起草，**人冻结** | 长期，只读 |
| **worker** | 一次性执行体：claude + 一个 worktree + 一套技能 | automation 按卡生成 | 用完即弃 |
| **worktree** | 隔离目录，一个 worker 一个 | Orca | 验收后删除 |
| **bot** | 常驻角色，有记忆、授权、否决权 | 人 | 长期 |

**关键**：分发的是**卡**，卡变成 **worker**；不是 bot 派给 bot。bot 只有两个：`mario3d-coordinator`（调度）与 `mario3d-verify`（否决）。

---

## 2. 五道工序

| # | 工序 | role 标签 | 产出 | 人做什么 |
|---|---|---|---|---|
| ① | 立项 / 锤炼 | `role:pm` / `role:ba` | `specs/<id>/spec.md` + 子卡 + `card-meta` | 与 AI 锤炼；**冻结 spec** |
| ② | 设计 | `role:architect` / `role:game-designer` | ADR：`docs/adr/NNNN-<slug>.md`（背景/选项/决策/后果/**可验证约束**）；UX：`docs/design/<n>-<slug>/`（`tokens.json` + `mocks/*.html` ×2 + `shots/*.png` + README 对比） | **接受 ADR（`adr:accepted`）/ 冻结设计（`design:frozen`）** |
| ③ | 测试设计 | `role:test-designer` | `specs/<id>/acceptance/*` + `MANIFEST.sha256` | **冻结验收资产** |
| ④ | 实现 | `role:dev` | 代码 + `VERIFY.log`（首行 `exit=`） | 不介入 |
| ⑤ | 验收 | （由 bot 执行） | 复验证据 + 关单 | 只看例外与视觉类 |

之后还有 **交付**：`role:release-manager` + `pactkit gate pr` → push / PR / merge。交付不自动，由人触发。

---

## 3. 状态机

```
        ┌──────────┐
        │ proposed │  想法，可以只有一句话
        └────┬─────┘
             │ 锤炼：补 spec + card-meta + 验收草案
        ┌────▼─────┐
        │ triaged  │  拆成子卡，各自有 role 标签
        └────┬─────┘
             │ 闸门 G1：spec 冻结 + acceptance 冻结 + card-meta 存在
        ┌────▼─────┐
        │  ready   │  agent:ready（= 可以派活）
        └────┬─────┘
             │ automation 接单（并立刻锁住）
        ┌────▼────────┐
        │ in_progress │  agent:in-progress（= 有人在干，别人别碰）
        └────┬────────┘
             │ 闸门 G2：worker 自己跑通 make verify，留下交棒三行
        ┌────▼─────┐
        │  review  │  state:review（= 待独立复验）
        └────┬─────┘
             │ 闸门 G3：验收 bot 重跑 verify + MANIFEST 校验
        ┌────▼─────┐        ┌──────────┐
        │   done   │        │ blocked  │  无法判定 / 连败两次 / 越界 → 人
        └────┬─────┘        └──────────┘
             │ 人合并分支
        ┌────▼─────┐
        │  merged  │  分支已进主干，卡关闭
        └──────────┘
```

### 每一步谁能改标签

| 状态转换 | 谁能做 | 备注 |
|---|---|---|
| proposed → triaged | 人 / BA worker | 拆卡 |
| triaged → ready | **只能人** | 打 `agent:ready` 是人的授权动作 |
| ready → in_progress | **接单的 worker** | 唯一允许 agent 自己改的标签之一 |
| in_progress → review | **该 worker** | 第二个、也是最后一个允许 agent 改的标签 |
| review → done | **只能验收 bot** | 关单是不可逆动作 |
| review → ready | 验收 bot（打回） | 必须写清失败判据 |
| any → blocked | 验收 bot / worker | 必须写明原因，交人 |
| done → merged | 人（合并后） | 或者由巡检关闭 |

**一句话原则：agent 只能向前推一步，且只能在它自己那一格里推。**

---

## 4. 闸门定义

**G1 进 ready** —— 三个条件缺一不可：

1. `specs/<id>/spec.md` 存在且状态 `frozen`
2. `specs/<id>/acceptance/` 有测试 + `MANIFEST.sha256`
3. issue 正文有 `card-meta`（机器可读的验收判据）

**dev 流水线的门卫已经把第 2 条写成硬检查**：它只会接「`specs/<id>/acceptance/MANIFEST.sha256` 存在」的卡。没有冻结验收的卡，打 `agent:ready` 也不会有人接。

**验收资产谁写**：`specs/**/acceptance/**` 被 `.claude/hooks/guard-paths.sh` 设为只读，**agent 写不进去**（这是刻意的）。test-designer 只能把草案写到 `docs/reports/<id>-acceptance-draft/`，由人把它移进 `specs/` 并生成 `MANIFEST.sha256` 冻结。

**G2 进 review** —— worker 必须在 issue 里留固定三行：

```
worktree: <绝对路径>
branch: <分支名>
verify: <VERIFY.log 首行的完整内容>
```

**G3 关单** —— 验收方**独立重跑**，不采信自报：

```bash
make verify CARD=<n>
cd specs/<n>/acceptance && shasum -a 256 -c MANIFEST.sha256
```

两个都过才算过。任一失败 → 打回 `agent:ready` 并写明哪条判据失败。

`CARD=<n>` 的作用域（见 `scripts/verify.sh`）：

- 只跑 `specs/<n>/acceptance/*.test.js`，外加与全量时相同的 `tests/unit` 基线；不再跑其它卡的验收。
- `specs/<n>/acceptance/` 不存在或 `CARD` 不是数字 → 明确报错并非零退出（防止「跑了个空」被误判为通过）。
- `CARD` 为空 → 保持全量行为（`tests/unit` + 所有 `specs/*/acceptance`）。
- 作用域行为由 `tests/unit/verify-harness.test.js` 自动锁定。

浏览器验收用例依赖 `python3` + Playwright。开发机首次执行 `bash scripts/setup-dev.sh` 安装（`requirements-dev.txt` 声明版本并安装 Chromium）。工具链缺失时 runner 统一跳过浏览器用例，打印一行 `SKIP (playwright missing): <文件列表>`，其余用例通过则 `exit=0`。

**不可自动化的部分**：纯视觉/体验判断（例如「看起来像不像角色」）。这类卡必须在 spec 里显式标 `human_gate`，验收时改成 `agent:blocked` 交人，不许猜。

---

## 5. 现在的 automation 清单

| 名称 | 触发 | 门卫（precheck） | 状态 |
|---|---|---|---|
| 接单：mario3d dev 任务 | 每 30 分钟 | open + `role:dev` + `agent:ready` − `agent:in-progress` | 启用 |
| 验收：mario3d state:review | 每 30 分钟 | open + `state:review` | 启用 |
| 巡检：孤儿与积压 | 每天 09:00 | 无（每天一次，便宜） | 启用 |
| 测试设计：acceptance 起草 | 每 30 分钟 | open + `role:test-designer` + `agent:ready` | 启用 |
| 架构设计：ADR 起草 | 每 30 分钟 | open + `role:architect` + `agent:ready` + spec 已 frozen | 启用 |
| 体验设计：tokens + mocks + 截图 | 每 30 分钟 | open + `role:game-designer` + `agent:ready` + spec 已 frozen | 启用 |

**没有流水线接的角色**：`role:pm` / `role:ba` / `role:release-manager` / `role:human`。
这些是**人驱动的工序**，不是漏配。给它们打 `agent:ready` **不会有人接** —— 巡检会提醒你。

设计类工序的产出**不是代码**，所以它们都以「草案 + 人拍板」收尾：ADR 停在 `adr:proposed`，UX 停在 `design:draft`，等你改成 `adr:accepted` / `design:frozen`。

---

## 6. 反模式（都是踩过的）

- ❌ 用「立即执行 / Run now」当日常触发器 —— 它**跳过 precheck**，会在没有卡的时候空跑烧 token
- ❌ 在门卫（precheck）里做**除抢租约以外**的写操作 —— 门卫只回答「有没有活」，外加把 `agent:ready` 换成 `agent:in-progress`（见 `scripts/lease.sh`）。建 worktree、改代码一律不许
- ❌ 让 agent 自己写 acceptance 又自己实现 —— 自己出题自己答题
- ❌ 采信 worker 自报的「验收通过」 —— 必须重跑 + 校验 manifest
- ❌ 把全局 `~/.claude/CLAUDE.md` 宪法抄进 bot 的 SOUL —— 重复注入、两套真相
- ❌ 一张卡塞多个角色 —— 应该拆成多张卡，用依赖连接
- ❌ 一个 bot 管多个项目 —— MEMORY 会串味

---

## 7. 关闭约定（只有一套）

**验收通过 = 关单。没有「打 state:done 但保持 open」这种中间态。**

- `state:done` 是标签，`closed` 是 GitHub 的硬状态，两者同时发生
- open 列表只保留「还需要推进的工作」—— 阶段完成的卡一律关闭
- 后续动作新开卡，在 spec 里引用旧卡号，不要在已关闭的卡上继续聊
- 历史遗留已批量清理（17 张 `state:done` 的卡于 2026-11-25 全部关闭，评论注明原因）

## 8. 交付的真空（当前已知缺口）

验收通过 → 关单，但**分支还在 worktree 里，没人合并**。这是「验收 ≠ 交付」。

约定：`state:done` 的卡，分支在 2 天内必须合并（或明确放弃）。巡检每天提醒一次。
合并由人触发（`pactkit gate pr` 是闸门），不由 agent 自动 push。

---

## 8. 这张表怎么用

- 要判断一张卡卡在哪：看它的标签落在状态机的哪一格
- 要加新工序：先加 role 标签语义 → 再补 G1 的产物 → 最后才写 automation
- 要改权限：先改这份文档，再改 SOUL / settings，最后改 automation

> 这份文档是新的事实来源。它和实际行为不一致时，以这份文档为准 —— 然后把实现改成一致。
