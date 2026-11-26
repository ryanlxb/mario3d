# 卡 #39 验收测试草案（DRAFT — 未冻结）

> **这不是冻结验收。** 这些文件放在 `docs/reports/` 下，不是 `specs/39/acceptance/`，
> 因为本工作区的 `.claude/settings.json` 与 `.claude/hooks/guard-paths.sh` 把
> `specs/**/acceptance/**` 设为只读（连 `mkdir specs/39/acceptance` 都被拒绝）。
> guard 的提示是「If a criterion is wrong, mark the card needs-human instead」。
> 我没有绕过它。请人审查本草案，再决定是否复制进 `specs/39/acceptance/` 并冻结。

## 为什么需要人先拍板

1. **实现已经先于验收合并了。** 本分支 HEAD 已含 `0b9a8c3`（#40）与 `0c3d7b6`（#41）：
   `assets/models/scout.glb` 已是 36 节点 / 30 个绘制网格 / 6 材质 / 2512 三角面 /
   高 1.60 m 的马里奥风模型。所以按 spec 写出的 A1–A5 在 HEAD 上是 **绿** 的，
   不符合角色流程假设的「新测试应当是红的」。为避免「验收只是描述已经做出来的东西」
   （`specs/1/acceptance/README.md` 明确警告过这一点），请人先确认判据，再冻结。
2. **断言本身是有效的（不是空转）。** 同一套 GLB 断言对 #39 之前的六方块基线
   （`0b9a8c3^:assets/models/scout.glb`）运行会失败，见下方证据。
3. **卡片 meta 与 spec 有冲突/歧义**，见「待澄清」。冲突项没有擅自写成测试。

## 判据 → 文件

| 判据 | 文件 | HEAD | #39 前基线 |
|---|---|---|---|
| spec A1：命名部件、不是 6 方块 | `a1_named_parts.test.js` | 绿 | **红**：缺 `Nose*`（以及 Mustache/Cap/Brim/Eye/Overalls/Button/Glove/Shoe） |
| spec A2：三角面/材质/来源 | `a2_budget_provenance.test.js` | 绿 | **红**：仅 36 面、3 材质、无 `extras` |
| spec A3：脚底/身高/宽度/朝向 | `a3_size_contract.test.js` | 绿 | **红**：脚底 y=0.030、高 1.53 m、无 `Brim` |
| spec A4：单 GLB 自包含 ≤2.5 MiB | `a4_self_contained.test.js` | 绿 | 绿（非回归判据，设计如此） |
| spec A5：四态动画/损坏降级/零外联 | `a5_browser_behavior.test.js` | 绿 | （浏览器判据，见下） |
| spec A6：既有单测 + 冻结验收全过 | **不建文件** | `make verify` | — |
| 卡 meta：两张截图人工确认 | **人工 gate** | — | — |

`glb_helpers.mjs` 是共享的 GLB 解析器（Node-only，不 import 任何 `src/` 模块）。

### A6 为什么不写成 acceptance 文件

`make verify` 会发现并执行 `specs/*/acceptance/*.test.js`；若在其中再调用
`make verify`，会无限递归。A6 只能由 verify/CI 自身执行，属于交付门禁，不是可嵌套的测试。
卡片 meta 的「`make verify CARD=39` 退出码 0」同样由人/CI 执行。

### 人工截图 gate

`docs/reports/39-character-model.png`（1000×800）与
`docs/reports/39-character-ingame.png`（1280×720）已存在，但「看起来像角色」
只能由人判断，未写成自动断言。

## 证据

在 HEAD 上（实现已合并）：

```bash
node --test docs/reports/39-acceptance-draft/*.test.js
# tests 6 / pass 6 / fail 0
```

对 #39 之前的基线 GLB：

```bash
git show 0b9a8c3^:assets/models/scout.glb > /tmp/scout-baseline.glb
SCOUT_GLB=/tmp/scout-baseline.glb node --test \
  docs/reports/39-acceptance-draft/a1_named_parts.test.js \
  docs/reports/39-acceptance-draft/a2_budget_provenance.test.js \
  docs/reports/39-acceptance-draft/a3_size_contract.test.js \
  docs/reports/39-acceptance-draft/a4_self_contained.test.js
# tests 4 / pass 1 / fail 3  （A1/A2/A3 红，A4 绿）
```

## 安装与冻结（人来做）

```bash
mkdir -p specs/39/acceptance
cp docs/reports/39-acceptance-draft/glb_helpers.mjs \
   docs/reports/39-acceptance-draft/a1_named_parts.test.js \
   docs/reports/39-acceptance-draft/a2_budget_provenance.test.js \
   docs/reports/39-acceptance-draft/a3_size_contract.test.js \
   docs/reports/39-acceptance-draft/a4_self_contained.test.js \
   docs/reports/39-acceptance-draft/a5_browser_behavior.test.js \
   specs/39/acceptance/

cd specs/39/acceptance && find . -type f ! -name MANIFEST.sha256 -exec shasum -a 256 {} \; | sort -k2 > MANIFEST.sha256
```

冻结前请确认判据合理；若不同意其中某条，改 spec 或删该文件，不要冻结后在实现里绕。

## 待澄清（冲突/歧义，未擅自写成测试）

1. **卡 meta「新模型包围盒与碰撞盒尺寸误差 ≤ 5%」与 spec A3「宽 ≤ 0.90 m」冲突。**
   碰撞盒为 0.8 × 1.6 × 0.8。当前模型包围盒 0.73 × 1.60 × 0.58：
   - 高误差 0%；宽误差 8.8%；深误差 27.5%。
   - 若口径是「三轴都在 5% 内」→ 当前实现不达标，且与 spec 允许 0.90 m 外接矛盾。
   - 若口径是「模型不得超出碰撞盒」→ 达标（0.73 < 0.8，0.58 < 0.8，1.60 = 1.60）。
   请人给口径。按 Tier 1 优先级，草案采用 spec 的 0.90 m 口径，未写 5% 断言。
2. **卡 meta「资源缺失时报错且不静默回退到方块」与 spec S3「回退占位体、只发一次
   `console.warn`、不 `console.error`」措辞冲突。** 草案按 spec S3 写。
   若「报错」指 `console.error`，则与现有 A13/A14（禁止 `console.error`）冲突。
3. **「132 单元」已过期。** 卡 meta 与 `specs/37` 都写 132；当前 HEAD 实际是
   **162 个单测**（另有 11 个冻结验收）。该数字是从旧卡复制来的。
4. **`make verify` 当前偶发不稳定。** 首次 `make verify CARD=39` 因浏览器
   `jump` 动画采样 miss 而 `exit=1`；随后单独重跑 `tests/unit/character.test.js`
   连续 3 次全绿，再跑 `make verify CARD=39` 得到 `exit=0`（162/162 + 11/11）。
   属于间歇性 flaky，不是稳定失败。A6 若要求「退出码 0」，建议先消除这个 flaky
   （属实现/测试稳定性问题，测试设计者不改）。
5. **A5 依赖 `tests/unit/browser_character_check.py`。** spec 的「怎么验」直接指向
   浏览器检查，故草案复用该脚本。若希望冻结后完全自包含，可像
   `specs/1/acceptance/browser_check.py` 那样把脚本复制进 acceptance 目录再冻结。
