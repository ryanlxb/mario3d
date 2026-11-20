# 14 接入 glTF 角色与动画

> 上游 story #11：`specs/11/spec.md`

# 11 R2 第三人称相机与真实角色

- 状态：draft（待冻结；冻结后验收写入 `specs/11/acceptance/**`，只读）
- 规格版本：1
- 负责人：BA
- 卡片：`specs/6/graph.json` → `R2`（epic 6「3D 平台跳跃 v2：可玩的垂直切片」）
- 子卡：DSN2（#9，手感与相机规格）、DSN1（#13，美术与角色规格）、DEV2（#12）、DEV3（#14）
- 上游权威（冲突时以冻结契约为准）：
  - `docs/contracts/v2-sim-contract.md` §8.1（`view()`）、§9.1–9.2、NFR-3/5/6/8
  - `docs/adr/0001-render-physics-assets.md`（I1–I10、D3 资产管线、D4 测试分层）
  - `specs/1/acceptance/**`（v1 冻结基线，**一字不改，必须继续全绿**）
- 设计输入（本文不重复其数值，只引用）：
  - `docs/design/game-feel.md` §8（相机参数与更新规则）
  - `docs/design/art-direction.md` §6、§8（角色比例、clip 别名、资产许可）
  - `docs/test_cases/v2-acceptance.md`（TD1 的判据 ID：CAM-01..09、CAM-TUNE、ART-01..08）

## 问题

- 当前相机是 v1 实现：`src/render/camera.js` 只有「跟随 + 线性插值」，无前瞻、无遮挡回退，且用
  `min(1, λ·dt)` 逼近——同一输入在 30 Hz 与 144 Hz 下转向量不同，画面手感随帧率漂移。
- 当前角色是图元拼装（`src/render/scene.js:102` 起，含「鼻子」凸块），没有 `idle/run/jump/fall`
  动画；R2 要求的「真实 glTF 角色」尚不存在。
- `src/main.js` 只暴露 `snapshot()`；`view()`（相机、clip、资产状态）尚不存在，因此相机与角色
  行为**现在没有任何稳定读取面可断言**。
- 角色换模若改动碰撞体外接尺寸，会破坏 v1 A3 的几何断言；资产若走 CDN，会破坏 v1 A7 的
  「零外部请求」。

## 目标

- 打开页面即可看到第三人称相机跟随角色：静止时相机位于角色后方、画面稳定；转向与加速时相机
  平滑跟上；角色被地形遮挡时相机收近，离开后平顺恢复，任何时刻相机不进入平台内部。
- 角色是仓库内同源加载的 glTF 模型，按跑动/静止/上升/下落自动切换 `idle/run/jump/fall` 四个
  规范动画；模型加载完成前或加载失败时有可玩的占位表现，页面不报错。
- 相机与角色的全部可观测行为通过 `window.__MARIO3D__.view()` 对外暴露，且可在 Node（无 WebGL）
  与浏览器中确定性复现。
- v1 基线不回归：A1–A7 保持全绿；新增相机/角色不引入外部请求、不改变碰撞体。

## 非目标

- 手动鼠标/键盘视角控制、相机环绕、锁定敌人、镜头切换与过场动画（卡体已列）。
- 骨骼 IK、面部表情、程序化动画、二次动作（呼吸/头发物理）。
- 角色换装、多角色选择、皮肤系统。
- 斜坡、移动平台、可破坏物（ADR D2 已排除），以及依赖它们的相机行为。
- 像素级 golden 截图门禁（ADR D4 明确排除）；本卡只要求可读性冒烟。
- 引入 DRACO/KTX2/meshopt 解码器或任何新的运行时第三方依赖（ADR D3/I6）。
- 音效、HUD、开始/胜利界面（R5 / DEV6 负责）。

## 场景

### S1 正常路径：跟随、距离与转身

- Given 平坦关卡，玩家静止站在平台上，页面已完成首帧渲染
- When 玩家按住向右 0.5 s，随后按住向前 0.5 s
- Then `view().camera.fov` 为 55°；静止时相机到注视点距离 ≈ 6.9 m 且位于角色后上方；
  朝向角 yaw 先收敛到 π/2、再收敛到 0（误差 ≤ 0.15 rad）；相机单帧位移连续，无跳变

### S2 正常路径：前瞻

- Given 玩家静止，相机已稳定
- When 玩家满速奔跑 1 s
- Then 相机相对玩家的后移量比静止时少约 1.2 m（即相机随速度前移），而相机到注视点的距离基本
  不变（不表现为「拉远」）；把前瞻参数置 0 时该差值随之消失（可配置）

### S3 边界：遮挡回退

- Given 玩家背后 3 m 处有一面高墙（阻挡相机期望机位）
- When 玩家面向 +x 静止
- Then 相机到注视点距离比无遮挡期望值至少缩短 1.0 m，且相机不位于任何平台盒内部，仍朝向角色
- When 玩家移动到不再被遮挡的位置
- Then 经过 0.25 s 去抖后，2 s 内距离恢复到 6.9 ± 0.2 m；恢复过程中相机始终不穿墙

### S4 边界：重生/重开时的瞬移吸附与角色可见性

- Given 玩家在远处坠落进入 `respawning`，或按下重开后位置突变
- When 角色位置瞬移回检查点/出生点
- Then 瞬移后的下一帧内相机已位于期望机位附近（偏差 ≤ 0.5 m），不做穿越地形的长距离飞行；
  `respawning` 期间 `view().character.visible === false`，回到 `running` 后恢复可见

### S5 边界：帧率无关与静止死区

- Given 同一输入序列（前进 + 两次跳跃 + 转向）
- When 分别以 30 Hz 与 144 Hz 的帧间隔驱动同一世界 2 s
- Then 两次运行的相机位置差 ≤ 0.15 m、yaw 差 ≤ 1.5°；玩家静止 1 s 期间 yaw 漂移 ≤ 0.01 rad

### S6 正常路径：真实角色与动画状态

- Given 页面加载完成且角色资产已就绪
- When 角色依次经历：静止 0.5 s → 按向右 1 s → 起跳 → 下落
- Then `view().character.assets.character === 'ready'`；`view().character.clip` 依次覆盖
  `idle`、`run`、`jump`、`fall`，任何时刻只取这四个规范名（不得出现源模型别名）；
  角色朝向与快照 `facing` 一致，跑动时面向运动方向

### S7 边界：资产失败降级与同源约束

- Given 角色模型加载失败（404 或加载器抛错），或正常加载
- When 页面继续运行
- Then 失败时：有 `console.warn`、占位体可见、`assets.character === 'error'`、**无 `console.error`**、
  `snapshot().state` 仍为 `running` 且 `stepCount` 继续增长；
  正常时：全程零外部域名请求，`assets/credits.json` 覆盖全部模型/贴图/音频文件，
  单个 GLB ≤ 2.5 MiB、运行时资产总量 ≤ 8 MiB

## 验收草案

> 每条读取面只用契约 §8 的 `snapshot()` / `view()` / `metrics()` 与仓库文件；测试由 DEV 卡写进
> `tests/unit/**`、v2 验收由冻结方写进 `specs/11/acceptance/**`。`CARD=` 在 `scripts/verify.sh`
> 中无作用，证据命令一律用 `TESTS=`。

| # | 判据 | 怎么验 | 场景 | 上游 |
|---|---|---|---|---|
| A1 | 相机垂直 FOV == 55°（±0.01） | `make verify TESTS=tests/unit/camera.test.js`，读 `view().camera.fov` | S1 | CAM-01 |
| A2 | 静止 1 s：相机到注视点距离 6.9 ± 0.2 m，相机相对玩家 x 偏移 ≈ −6.5 m（±0.3） | 同上，读 `view().camera` 与 `snapshot().player` | S1 | CAM-02 |
| A3 | 按住右 0.5 s 后 yaw ≈ π/2，再按前 0.5 s 后 yaw ≈ 0（±0.15 rad） | 同上，读 `view().camera.yaw` | S1 | CAM-04 |
| A4 | 静止 1 s 内 yaw 变化 ≤ 0.01 rad | 同上 | S5 | CAM-05 |
| A5 | 满速奔跑 1 s 时的「相机−玩家」后移量比静止时少 1.2 m（±0.5）；把前瞻参数置 0 后该差 ≈ 0 | 同上 | S2 | CAM-03 / CAM-TUNE |
| A6 | 遮挡场景：距离比无遮挡期望值小 ≥ 1.0 m，相机不在任何平台盒内；脱离遮挡 0.25 s 后 2 s 内恢复 6.9 ± 0.2 | 同上，用「玩家背后有墙」的关卡 fixture | S3 | CAM-06 |
| A7 | 任意 10 s 运行逐帧采样，相机从不位于任何平台盒内部（含回退期间） | 同上 | S1/S3/S4 | CAM-09 |
| A8 | 坠落重生/重开后 1 帧内相机偏离期望机位 ≤ 0.5 m | 同上 | S4 | CAM-07 |
| A9 | 重生期间 `view().character.visible === false`，回到 `running` 后为 `true` | 同上（或浏览器集成测试） | S4 | 新增（v1 行为不回退） |
| A10 | 30 Hz 与 144 Hz 同输入驱动 2 s：相机位置差 ≤ 0.15 m、yaw 差 ≤ 1.5° | 同上 | S5 | CAM-08 |
| A11 | 4 态动画：脚本运行中采样 `view().character.clip`，集合包含 `{idle, run, jump, fall}`，且取值恒在这四个内 | `make verify TESTS=specs/11/acceptance/e2e_a5_character.test.js` | S6 | ART-02 / ART-07 |
| A12 | 页面加载 10 s 后 `view().character.assets.character === 'ready'`（发布态）；加载中为 `placeholder` 时页面仍可玩 | 同上 | S6 | ART-01 |
| A13 | 注入加载失败：`assets.character === 'error'`、占位体可见、有 `console.warn`、零 `console.error`、`state === 'running'`、`stepCount` 增长 | 同上 | S7 | ART-08 |
| A14 | 浏览器加载全程零非本机请求（含 GLB 与 vendor addons） | `specs/11/acceptance/e2e_a1_boot.test.js`（Playwright 请求监听） | S7 | ART-06 / NFR-6 |
| A15 | `assets/credits.json` 覆盖 `assets/**` 全部 `.glb/.gltf/.ogg/.png`，每条含 `path/kind/license/author/source`；单 GLB ≤ 2.5 MiB，资产总量 ≤ 8 MiB | `make verify TESTS=tests/unit/contract.test.js` | S7 | ART-05 / NFR-5/8 |
| A16 | v1 基线不回归：`specs/1/acceptance/**` 全部通过（含 A3 碰撞与 A7 零 error），`MANIFEST.sha256` 校验无 FAILED | `make verify`；`cd specs/1/acceptance && shasum -a 256 -c MANIFEST.sha256` | 全部 | I3 |

**每条 gating 判据必须配负控**（去掉能力后该条变红），负控由 TD1 在测试矩阵中登记；负控不红的
判据即使绿也判无效。已登记的相关负控：NC-17（yaw 不跟随）、NC-18（lead=0）、NC-19（线性插值）、
NC-20（去遮挡射线）、NC-21（去瞬移吸附）、NC-73/74/75/76（FOV/死区/距离/可配置）、
NC-23/24/25/26（资产状态、clip、console.error、credits）。

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 是否要玩家手动控制视角（鼠标环绕/肩后切换）？ | 不做（卡体非目标）。若要求，需新 ADR 修订契约 §8.1，本规格版本 +1 |
| Q2 | 角色模型具体用哪个 CC0 资产？ | 按 `art-direction.md` §8.2 优先级（原创 > CC0 > CC-BY）；DEV3 开工首日核实下载页许可并登记 `credits.json`；核实失败改用备选，仍失败保持占位体并在 `report.json` 记录 |
| Q3 | 发布态是否允许 `assets.character === 'placeholder'`？ | 不允许。卡体要求「真实 glTF 角色」，A12 以 `ready` 为准；placeholder 只允许出现在加载中与失败注入场景 |
| Q4 | 源模型缺 `jump`/`fall` clip 时怎么办？ | 走别名映射与替代顺序（`jump→fall→idle`、`fall→jump→idle`），并在 `credits.json` 记录 `clipFallbacks`；不得用 `run` 静默顶替，导致 A11 判据失真 |
| Q5 | 遮挡回退在真实 `level1.json` 里能否原生复现？ | 优先用「玩家背后有墙」的测试 fixture 在 Node 验证（A6/A7）；浏览器 E2E 若无 fixture 则降级为 Node-only 并记录，不因此把 A6 判红 |
| Q6 | 相机参数允许在实现中偏离 DSN2 §8.1 吗？ | 默认以 DSN2 §8.1 为发布值；超出其允许范围需 ADR。A5 的「可配置」要求参数可被测试覆盖，不是要求运行时暴露设置项 |
| Q7 | 角色模型原始朝向不是 +Z 时怎么办？ | 实现侧用固定朝向偏移校正（`art-direction.md` §6.1 允许 `π` 偏移）；验收只断言「画面朝向与 `facing` 一致」，不断言资产原始朝向 |
| Q8 | 前后/左右输入是相机相对还是世界轴？ | 世界轴（契约 §3.1；sim 不得读相机）。本卡不改输入语义；「W 不是屏幕前」的困惑交 UAT 观察，若要改需 ADR |
| Q9 | 性能（drawCalls/triangles）是否本卡门禁？ | 本卡只要求不因新增角色/相机引入明显回归；`drawCalls ≤ 120`、`triangles ≤ 60000` 由 ART-03 / R5 视觉预算与 UAT1 记录，不在本卡重复设门禁 |
| Q10 | 相机是否必须有 `distance`/`yaw` 之外的读取面？ | 不需要。只以契约 §8.1 的 `{x,y,z,yaw,fov,distance}` 为验收面；新增字段需修订契约 |

## 爆炸半径

- `src/render/camera.js`：相机重写（参数、前瞻、遮挡回退、指数阻尼、瞬移吸附）
- `src/render/character.js`（新增）：glTF 加载、占位体回退、clip 别名映射与切换
- `src/render/scene.js`：移除图元角色/鼻子，接入角色模块与占位体
- `src/main.js`：装配 `view()`，逐帧驱动相机与角色，消费 `facing`/`grounded`/速度
- `assets/models/**`（新增 GLB）、`assets/vendor/three-addons/**`（GLTFLoader 等 vendor）
- `assets/credits.json`（新增/补全许可登记）
- `tests/unit/camera.test.js`、`tests/unit/contract.test.js`、`specs/11/acceptance/**`（冻结方写）
- **不改**：`src/sim/**`（模拟不读相机）、`specs/1/acceptance/**`（只读）、`.github/**`、`.claude/**`

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初稿：7 个场景（跟随/前瞻/遮挡/瞬移/帧率/动画/资产降级）、16 条验收、10 条开放问题、非目标与爆炸半径 | BA（R2 / card 11） |

## 本卡验收判据

- idle/run/jump/fall 动画按状态切换
- 模型/贴图许可记录在 docs/design
- 无外部 CDN 请求
