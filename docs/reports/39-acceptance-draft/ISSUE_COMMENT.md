## 测试设计结果：草案已出，但**不能**写进 `specs/39/acceptance/`，请人接手

### 1. 为什么草案在 `docs/reports/39-acceptance-draft/` 而不是 acceptance

本工作区的 `.claude/settings.json` + `.claude/hooks/guard-paths.sh` 把
`specs/**/acceptance/**` 设为只读（`mkdir` 也被拒绝）。guard 的提示是
「If a criterion is wrong, mark the card needs-human instead」。我没有绕过它。

### 2. 关键事实：实现已经先于验收合并

本分支 HEAD 已含 `0b9a8c3`（#40）与 `0c3d7b6`（#41），`assets/models/scout.glb`
已是 36 节点 / 30 个绘制网格 / 6 材质 / 2512 面 / 高 1.60 m 的马里奥风模型。
因此按 spec 写出的 A1–A5 在 HEAD 上**全部是绿的**，不符合本角色「新测试应当是红的」
的前提。我没有为了「变红」而改写断言。为证明断言不是空转，对 #39 之前的六方块基线
跑了同一套断言：A1/A2/A3 红。

### 3. 判据 → 文件

| 判据 | 文件 | HEAD 现状 | 基线失败原因 |
|---|---|---|---|
| spec A1 命名部件、非 6 方块 | `a1_named_parts.test.js` | 绿 | `spec A1 requires a "Nose*" node`（基线节点：Scout/Torso/Head/ArmL/ArmR/LegL/LegR/Pack/...） |
| spec A2 三角面/材质/来源 | `a2_budget_provenance.test.js` | 绿 | `spec A2 requires >= 800 triangles, got 36`（且 3 材质、无 extras） |
| spec A3 脚底/身高/宽度/朝向 | `a3_size_contract.test.js` | 绿 | `feet must rest at y=0, got min.y=0.030`（且高 1.53 m、无 Brim） |
| spec A4 自包含 ≤2.5 MiB | `a4_self_contained.test.js` | 绿 | 绿（非回归判据） |
| spec A5 四态/降级/零外联 | `a5_browser_behavior.test.js` | 绿 | 浏览器判据，驱动真实 Chromium |
| spec A6 既有套件全过 | **不建文件**（嵌套会递归） | `make verify` | — |
| 卡 meta 截图人工 gate | **人工** | 文件已存在 | — |

HEAD 上：`node --test docs/reports/39-acceptance-draft/*.test.js` → 6/6 pass。
基线上：`SCOUT_GLB=/tmp/scout-baseline.glb node --test` 结构三条 → 1 pass / 3 fail。

### 4. 待澄清（冲突/歧义，未擅自写成测试）

1. 卡 meta「包围盒与碰撞盒尺寸误差 ≤ 5%」与 spec A3「宽 ≤ 0.90 m」冲突。
   碰撞盒 0.8×1.6×0.8，当前模型 0.73×1.60×0.58 → 宽差 8.8%、深差 27.5%、高差 0%。
   若口径是「三轴都在 5% 内」，当前实现不达标，且与 spec 允许 0.90 m 外接矛盾；
   若口径是「模型不得超出碰撞盒」，则达标。请给口径。
2. 卡 meta「资源缺失时报错且不静默回退到方块」与 spec S3「回退占位体、只发一次
   `console.warn`、不 `console.error`」措辞冲突。草案按 spec S3 写。
3. 「132 单元」已过期：当前 HEAD 实际 162 个单测（+ 11 冻结验收），该数字是从旧卡复制的。
4. `make verify` 偶发不稳定：首次 `exit=1`（浏览器 `jump` 采样 miss），再跑 `exit=0`
   （162/162 + 11/11），单独重跑 3/3 绿。间歇性 flaky，建议消除后再作为 A6 门禁。
5. A5 复用 `tests/unit/browser_character_check.py`（spec 的「怎么验」如此指向）。
   若要求冻结后完全自包含，可把脚本复制进 acceptance 再冻结。

### 5. 冻结命令（人来做，复制文件后执行）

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

我没有生成 `MANIFEST.sha256`。

**请人检查判据是否合理（尤其第 4 节的两处冲突），再决定是否冻结。**
