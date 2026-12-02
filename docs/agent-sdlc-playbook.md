# Agent SDLC 操作手册

> 这份是**给你（owner）看的**操作手册：你只跟 Orca 打交道，所有事情都从这里开始。
> 设计原理、状态机、闸门定义在 [pipeline.md](pipeline.md)，那份是给维护流水线的人看的，日常不用读。

---

## 0. 记住三件事就够了

1. **一张卡 = 一个 GitHub issue。** 卡上的标签决定它现在在流水线的哪一格。
2. **你只做四个判断**：提需求 · 冻结 spec · 冻结验收 · 合并分支。其余全是自动的。
3. **只有两个 bot 会跟你说话**：
   - `mario3d-spec` —— 需求入口 / 协调者。你提需求、问进度都找它。
   - `mario3d-verify` —— 验收者。它只在要关单或打回时出现。

---

## 1. 五个日常动作

### 动作 1 · 提新需求

**入口只有两个，选一个：**

| 方式 | 操作 | 适合 |
|---|---|---|
| 异步（推荐） | GitHub → New issue → 选「**需求 / 想法**」模板 → 写完在 issue 里评论：`@orca-bots mario3d-spec 帮我锤炼这个需求` | 想法还模糊 |
| 同步 | Orca 里打开 `mario3d-spec` 的 chat，直接说「我想做 X」 | 边聊边想清楚 |

模板只强制两栏：**现在哪里疼**、**完成后什么会不一样**。其余留空没关系 —— 空白正是要锤炼的。

### 动作 2 · 回答它的澄清

它会问 **最多 3 个问题**，发在 issue 评论里。直接回复即可；拿不准就说「按默认」，它会用自己给的默认值。

它交付时一定是三样：`specs/<n>/spec.md` 草案 + 待澄清清单 + 拆卡建议（哪几张子卡、各带什么 role）。

### 动作 3 · 冻结 spec（一条命令，顺便触发下游）

看一遍 `specs/<n>/spec.md` 的「目标 / 非目标 / 验收草案」，**改掉你不认同的地方**，然后：

```bash
scripts/freeze-spec.sh <卡号>                 # 默认交给 role:test-designer（先起草验收）
scripts/freeze-spec.sh <卡号> role:game-designer   # 或直接进 UI 设计
scripts/freeze-spec.sh <卡号> role:dev             # 或跳过验收直接开发
```

它会做三件事：把 spec 状态改成 `frozen`、给卡打上 `下一道工序 + agent:ready`、在 issue 留痕。
**这一步就是“人授权”** —— 打完标签，下一个整半点门卫就会自动接手。

手工等价写法（不想用脚本时）：

```bash
# 状态行： - 状态：draft  →  - 状态：frozen
sed -i '' 's/^- 状态：draft.*$/- 状态：frozen（人已确认：YYYY-MM-DD）/' specs/<n>/spec.md  # Linux 去掉 -i 后面的 ''
git checkout -b spec/<n>-freeze && git add specs/<n>/spec.md \
  && git commit -m "spec(<n>): freeze" && git push -u origin spec/<n>-freeze
gh pr create --fill && gh pr merge --squash --delete-branch
```

**为什么必须你冻**：spec 是后面所有自动化的判据来源。判据由出题人自己盖章，等于没有判据。

### 动作 4 · 审验收草案 → promote → 冻结

test-designer 干完会把标签设成 `acceptance:draft` + `state:blocked`，草案在 `docs/reports/<n>-acceptance-draft/`。

1. 打开那个目录的 `README.md`：里面有**判据 → 文件对照表**、每条测试的红/绿证据、以及它挑出的 spec 冲突
2. 冲突你拍板 → 改 `specs/<n>/spec.md`（补一节「冻结口径」）
3. 同意就把草案搬进冻结位置并生成清单：

```bash
mkdir -p specs/<n>/acceptance
cp docs/reports/<n>-acceptance-draft/* specs/<n>/acceptance/
cd specs/<n>/acceptance && find . -type f ! -name MANIFEST.sha256 \
  -exec shasum -a 256 {} \; | sort -k2 > MANIFEST.sha256
```

4. 提交+PR（同动作 3 的写法），然后把卡交回 dev 流水线：

```bash
gh issue edit <n> --remove-label acceptance:draft --add-label acceptance:frozen \
  --add-label role:dev --add-label agent:ready
```

> 草案留在 `docs/reports/` 里的原因：验收测试在实现落地前是红的，直接放进 `specs/` 会让 `make verify` 全局变红。

### 动作 5 · 合并

每张卡一个 PR。**合并 = 交付**（验收通过只代表“判据满足”，不代表代码进了主干）。

```bash
gh pr list                          # 看有哪些待合并
gh pr merge <num> --squash --delete-branch
```

合并后验收 bot 会在下一轮关掉 issue（`state:done`）。

---

## 2. 状态速查：看到什么标签，你该做什么

| 标签组合 | 含义 | 你该做什么 | 谁在等 |
|---|---|---|---|
| `state:proposed` | 需求刚进来 / 锤炼中 | 回答它的问题 | 你 |
| `role:test-designer` + `agent:ready` | 等 test-designer 起草验收 | 不用管（30 分钟内会自动接） | 流水线 |
| `acceptance:draft` + `state:blocked` | 验收草案出来了 | **审 + promote + 冻结** | 你 |
| `adr:proposed` + `state:blocked` | ADR 草案出来了 | **读「决策」与「可验证约束」→ 改状态为 accepted** | 你 |
| `design:draft` + `state:blocked` | UX 方案出来了（2 个 mock + 截图） | **看图选一个 → `design:frozen`** | 你 |
| `role:dev` + `agent:ready` | 等实现 | 不用管 | 流水线 |
| `agent:in-progress` | 正在干 | 不用管 | worker |
| `state:review` + `acceptance:frozen` | 等验收 bot 复验 | 不用管（30 分钟内） | 验收 bot |
| `state:done` + issue 未关 | 已验收未关单 | 一般不用管；异常时手工 `gh issue close <n>` | 验收 bot |
| `state:done` + issue 已关但 PR 没合 | **交付真空** | **合并 PR** | 你 |
| `agent:blocked` | 卡住了 / 要人裁决 | 看最后一条评论 | 你 |
| 打了 `agent:ready` 但 6 小时没人接 | 门卫不满足（没冻结验收）或该 role 没有流水线 | 看巡检报告 | 你 |
| 卡被 `agent:in-progress` 锁住但没人在跑 | 租约僵死（dispatch 失败） | 3 小时后门卫会自动释放；急用就手动 `gh issue edit <n> --remove-label agent:in-progress --add-label agent:ready` | 门卫/你 |

**一句话**：`state:proposed` / `acceptance:draft` / `agent:blocked` / 待合并 PR —— 这四种出现时才是你的事。

---

## 3. 谁在替你干活

| 组件 | 触发 | 干什么 | 你不该做的事 |
|---|---|---|---|
| `mario3d-spec` bot | 你 @ 它 / 在它 chat 里说 | 锤炼需求、产 spec 草案、拆卡建议 | 别让它直接写代码（它也不会） |
| `mario3d-verify` bot | 每 30 分钟扫 `state:review` | 独立复验 verify + MANIFEST，通过关单、失败打回 | 别手工关 `state:review` 的卡 |
| 接单流水线 | 每 30 分钟 | 接 `role:dev` + `agent:ready`（且验收已冻结）→ 起 worker | 别用「立即执行」按钮当触发器 |
| 测试设计流水线 | 每 30 分钟 | 接 `role:test-designer` → 产验收草案 | 别让它自己冻结（它不会） |
| 架构流水线 | 每 30 分钟 | 接 `role:architect` → 产 ADR（状态 `proposed`） | 别让它自己改成 `accepted` |
| 体验设计流水线 | 每 30 分钟 | 接 `role:game-designer` → 产 tokens + 2 个 mock + 截图 | 别让它直接改 `src/` |
| 每日巡检 | 每天 09:00 | 孤儿 / 积压 / 未合并 / 超期 blocked + **今日待办** | 别忽略它的待办清单 |

---

## 4. 出问题怎么查（四条命令）

```bash
# 1) 卡在哪一格
gh issue list --state open --json number,title,labels -q '.[] | "#\(.number) [\([.labels[].name]|join(","))]"'

# 2) 流水线最近跑成什么样（status: dispatched / skipped_precheck / completed）
orca automations runs --id <automation-id> --json | head -40

# 3) 有没有活着的 worker / 残留 worktree
orca worktree list --json
orca agent list --json

# 4) 验收到底过没过（这条最权威）
head -1 VERIFY.log          # 必须是 exit=0
```

四个 automation 的 id：

```
接单      d9212c1b-2263-46bb-891f-f6e3b52ab5b9
验收      5d7b1f13-4cd1-4161-8512-8918dc1f7606
测试设计  9a1c9c26-b259-4b7c-a6cb-714b1014c818
巡检      18d554de-febb-441d-ad7c-ba5bc0eae55e
```

---

## 5. 常见故障

| 症状 | 原因 | 处置 |
|---|---|---|
| 打了 `agent:ready` 但一直没人接 | G1 不满足（dev 缺冻结验收 / 设计类缺 frozen spec）；或该 role 没有流水线（pm/ba/release-manager/human） | 补对应产物再打；或人工执行该工序 |
| 验收 bot 打回 | 判据没过 | 看它的评论（写了哪条失败、真实报错）；修完重打 `agent:ready` |
| 验收 bot 报“找不到交棒信息” | worker 没留 `worktree/branch/verify` 三行 | 让它重跑；或手工补评论 |
| `make verify` 时红时绿 | 浏览器测试对并行负载敏感 | 已用 `--test-concurrency=1` 固定；若仍抖动，重跑一次确认 |
| worker 说通过但 main 上没有代码 | 验收 ≠ 交付 | 合并 PR；巡检会提醒“已验收未合并” |
| 本地 `make verify` 突然红很多 | 本地 checkout 落后 `origin/main`，门卫查的是旧 `specs/` | `git pull --ff-only` 后重跑 |
| 加了 ADR 后 `make verify` 红 | 仓库有契约测试：每份 ADR 必须同时写 `supersedes` 与 `被取代`/`superseded-by` | 补表头字段（照 ADR 0003 的格式） |
| 自动化产物里有未提交的东西 | 保护规则会挡住清理，避免丢件 | 先 `git status` 看一眼，该提交的提交，再删工作区 |
| 自动化全部静默不跑 | **Orca 一个窗口都没有**（全部关掉）→ 运行时报 `No Orca window was available` | 打开 Orca 窗口（留一个即可，可最小化）；这是硬前提 |
| Orca 升级后会话断了 | 自动更新会重启进程 | 等升级完再派活；升级不丢 bot/automation |

---

## 6. 十条反模式

1. ❌ 用「立即执行 / Run now」当日常触发器 —— 它**跳过 precheck**，没卡也会空跑烧 token
2. ❌ 让 agent 自己写 acceptance 又自己实现 —— 自己出题自己答题
3. ❌ 采信 worker 自报的“验收通过” —— 必须重跑 + 校验 MANIFEST
4. ❌ 手工关 `state:review` 的卡 —— 绕过验收，等于没验
5. ❌ 把 spec 冻结和代码实现交给同一个 agent
6. ❌ 一张卡塞多个角色 —— 应该拆成多张卡
7. ❌ 给 pm/ba/architect 打 `agent:ready` 等它自动干活 —— 没有这条流水线
8. ❌ 在 `specs/**/acceptance/**` 里改断言让测试通过（guard hook 也会拦）
9. ❌ 验收完不合并，指望“它会自己进主干”
10. ❌ 一个 bot 管多个项目 —— MEMORY 会串味
11. ❌ **退役一张卡时不问「它守卫的约束现在由谁守」** —— #58 退役残影，顺手带走了仓库里唯一一条
    `drawCalls` 断言，渲染预算从此无自动保护（ADR 0004 §5.5 记着）。退役清单必须多问一句：
    这张卡的验收在保护什么？删掉后那条约束去哪了？

---

## 7. 一页流程

```
你说需求（issue 模板 / bot chat）
        │
        ▼
mario3d-spec 锤炼 → specs/<n>/spec.md 草案 + 3 个问题 + 拆卡建议
        │
   ★ 你：回答 + 冻结 spec
        │
        ├──▶ role:test-designer ──▶ 验收草案 + 分歧清单
        │                              │
        │                         ★ 你：拍板 + promote + 冻结
        ▼                              ▼
   role:dev + agent:ready（G1 满足才会被接）
        │
        ▼
   worker 在独立 worktree 实现 → make verify → state:review + 交棒三行
        │
        ▼
   mario3d-verify 独立复验 → 通过关单 / 失败打回
        │
   ★ 你：合并 PR（= 交付）
```

`★` 是全部需要你动手的地方，一共四处。
