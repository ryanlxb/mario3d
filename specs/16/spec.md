# 16 金币、敌人、受伤与重生

> 上游 story #15：`specs/15/spec.md`

# 15 金币、敌人与受伤（R3）

- 状态：draft
- 规格版本：1
- 负责人：BA

> **权威顺序（本文不自造契约）**：`docs/contracts/v2-sim-contract.md` + 两个 JSON Schema（冻结）
> > `docs/adr/0001-render-physics-assets.md` > 本文。
> 本文只把冻结契约里与 R3 有关的语义**翻译成可验收的行为**；与契约冲突以契约为准，
> 发现契约自相矛盾时走 ADR 修订，不在这里改口径。
> 上游卡体：`specs/6/graph.json` → card `R3`（epic 6）。
> 相关设计：`docs/design/level1.md` §7（敌人/金币数据）、`docs/design/game-feel.md` §9（反馈）、
> `docs/design/art-direction.md` §7（道具尺寸）。
> 测试矩阵：`docs/test_cases/v2-acceptance.md` §3.5（ENT-*、CP-*）。

## 问题

- 当前 `src/sim/index.js` 的 `fixedTick` 只有移动、跳跃、平台碰撞与胜利判定：没有金币、
  没有敌人、没有生命值与无敌时间。`snapshot()` 只返回 v1 的 5 个字段
  （`state/player/respawns/elapsedMs/stepCount`）。
- `assets/levels/level1.json` 只有 `spawn/goal/platforms`，没有 `coins/enemies/checkpoints`。
- 因此卡体要求的「金币计数正确、受伤后 1.5 s 无敌、敌人巡逻不穿墙、踩踏可击杀」
  今天**没有任何可读的状态出口或事件出口**能证明；写任何测试都只能测到"没实现"。
- 契约已经冻结了字段与语义（§2.3 快照字段、§5.2 金币、§5.3 敌人、§5.4 受伤、§6.3 事件），
  但没有写到的边界（无检查点时受伤回哪里、`restart` 是否复活敌人、敌人存活状态是否公开）
  需要本规格给出默认口径，否则实现与测试会各按各的理解走。

## 目标

完成后可观测到的变化：

- `snapshot()` 可读到 `health`、`coins`、`invulnerableMs`（以及既有的 `checkpointIndex`），
  且这些值随玩法单调变化（`coins` 只增、`health` 只减，直到 `restart`）。
- `drainEvents()` 可读到 `coin`、`stomp`、`hurt`、`gameover` 四类事件（契约 §6.3），
  载荷字段足以定位"哪枚金币 / 哪个敌人 / 还剩几血"。
- 踩踏、侧向受伤、无敌窗口、生命归零、重生、`restart` 的完整链路可在 Node 中
  用固定输入确定性复现，不需要浏览器。
- 敌人巡逻是确定的：同一关卡 + 同一输入序列，逐 tick 的敌人位置完全一致；
  敌人不会越出关卡给定的巡逻段，也不会追玩家。

## 非目标

- **敌人 AI**：不实现追击、寻路、跳跃/飞行敌人、敌人生成波次、敌人互相碰撞。
  敌人只有"沿 `from`↔`to` 往返"一种行为。
- **金币经济**：不实现分数、连击、磁吸、掉率、商店；金币只有"已拾取计数"。
- **伤害来源扩展**：除敌人接触外，不引入尖刺、落石、环境伤害；坠落仍按契约走
  `respawning`，不算受伤。
- **生命系统扩展**：不做额外生命、生命上限成长、受伤后的短暂减速/失控。
  `MAX_HEALTH` 固定为契约值 3（允许范围内可调，但本卡不验收调参）。
- **表现细节**：受伤闪烁频率、粒子数量、震屏幅度、音效波形不在本规格内
  （分别由 `game-feel.md` §9 与 R5/DEV6 定义）；本卡只要求事件与状态可读，
  不要求"看起来好看"。音效播放归 R5。
- **关卡内容量**：金币/敌人/检查点的数量与摆位归 R4/DEV5 与 DSN1-B；本卡只定机制，
  不以"关卡里有几枚金币"作为本卡验收项。
- **渲染**：不规定金币/敌人的网格、材质、动画；渲染层只允许消费快照与事件
  （契约 §1、§9.3）。

## 场景

### S1 正常路径：金币拾取与计数

- Given 关卡含 1 枚金币 `{x:2, y:1.3, z:0, r:0.6}`，玩家出生在 `(0, 0.8, 0)`，平台顶面为 0
- When 玩家向右走到金币处（约 1 s），随后走回出生点
- Then `snapshot().coins` 从 0 变 1，且只变一次；`drainEvents()` 恰好包含一条
  `{type:'coin', index:0}`；`health` 保持 3、`checkpointIndex` 保持 -1

### S2 正常路径：踩踏击杀

- Given 玩家位于敌人正上方约 3 m，敌人 `half.y = 0.5` 且站在顶面 0 的平台上，`health = 3`
- When 玩家下落接触敌人，接触 tick 满足"`vy < 0` 且玩家底部 ≥ 敌人中心高度"
- Then 敌人存活状态变为死亡；发出 `{type:'stomp', enemyId:'e'}`；`health` 不变；
  `player.vy ≈ STOMP_BOUNCE（7 m/s）`；此后再次接触该敌人不再扣血

### S3 边界：侧向接触受伤、1.5 s 无敌与回检查点

- Given 玩家已激活检查点 CP1，`health = 3`，`invulnerableMs = 0`
- When 玩家在地面水平走进敌人（不满足踩踏条件）
- Then `health` 3→2；`invulnerableMs ≈ 1500`；位置立即变成 CP1 的重生点
  `{x, y+0.8, z}`、速度全 0；`state` 仍为 `running`；发出 `{type:'hurt', health:2}`。
  随后约 1.25 s 内再次接触同一敌人：`health` 不变、`invulnerableMs > 0`；
  约 1.58 s 后再次接触：`health` 再 −1

### S4 边界：生命归零、gameover 与 restart

- Given `health = 1`，`invulnerableMs = 0`
- When 侧向接触敌人
- Then `state` 变为 `gameover` 并发出 `{type:'gameover'}`；`elapsedMs`、`stepCount`
  停止增长；按 `restart` 后 `state === 'running'`、`health === MAX_HEALTH`、
  `coins === 0`、`checkpointIndex === -1`、`elapsedMs === 0`，
  且快照与 `createWorld(level)` 的快照逐字段相等

### S5 边界：重生不恢复金币与敌人，restart 恢复

- Given 已拾取 1 枚金币（`coins = 1`）且已踩死 1 个敌人
- When 玩家坠落到 `y < FALL_KILL_Y` 并完成 0.5 s 重生
- Then `coins` 仍为 1；死敌仍为死亡；期间不产生新的 `coin` 或 `stomp` 事件。
  随后按 `restart`：`coins === 0`，且敌人恢复为存活并回到 `from`（见 Q1 默认）

### S6 边界：巡逻的确定性与"不越界"

- Given 敌人 `{from:(5,0.5,0), to:(9,0.5,0), speed:1.5, half:(0.5,0.5,0.5)}`，
  所在平台 `x ∈ [0,12]`，玩家远离且不接触敌人
- When 以固定 `1/120 s` 推进 10 s，同一场景重复两次
- Then 敌人中心全程位于 `from`→`to` 线段内（到端点掉头，不越出端点）；
  两次运行逐 tick 的敌人位置相等（不依赖随机数或渲染帧时间）；
  敌人不因玩家靠近而改变方向；敌人 AABB 不越出所在平台（关卡数据门禁，见 Q7）

## 验收草案

读取面只用 `snapshot()` / `drainEvents()`；敌人存活状态如需读取见 Q4（默认只允许 Node 读
文档化内部形状，浏览器侧用行为断言）。命令按 TD1 §0 的约定使用 `TESTS=`（`CARD=` 不生效）。

| # | 场景 | 判据 | 怎么验 |
|---|---|---|---|
| A1 | S1 | 金币拾取后 `coins === 1` 且事件恰含一条 `{type:'coin', index:0}`；走回原点后 `coins` 仍为 1、无第二条 `coin` 事件 | `make verify TESTS=tests/unit/entities.test.js`（对应 TD1 ENT-01/ENT-02） |
| A2 | S1 | 拾取判定用**三维中心距离**：玩家中心与金币中心水平重合、竖直差 0.7（> r=0.6）→ 不拾取；竖直差 0.5（≤ r）→ 拾取 | 同上（TD1 未覆盖的竖直分量口径，本规格新增） |
| A3 | S2 | 踩踏 tick：发出 `stomp` 且 `enemyId` 等于关卡里的敌人 `id`；`health` 不变；`player.vy` 落在 `7 ± 0.3`；死敌再次接触 `health` 不变 | 同上（ENT-04/ENT-09/ENT-10） |
| A4 | S3 | 侧向接触：`health` 3→2；`invulnerableMs` 落在 `1500 ± 20`；位置等于 CP1 重生点（±0.01）；速度全 0；`state === 'running'`；事件 `{type:'hurt', health:2}` | 同上（ENT-05/ENT-10） |
| A5 | S3 | 受伤后第 150 tick 接触：`health` 不变且 `invulnerableMs > 0`；第 190 tick 接触：`health` 再 −1（tick 容差 ±5） | 同上（ENT-06） |
| A6 | S4 | `health === 1` 受伤 → `state === 'gameover'` 且发出 `gameover`；`elapsedMs`/`stepCount` 不再增长；`restart` 后快照与新建世界 `deepEqual` | 同上（ENT-07 + TIM-03 + IN-03） |
| A7 | S5 | 拾币+踩敌后坠落重生：`coins` 不变、敌人仍死亡、无新 `coin`/`stomp` 事件；`restart` 后 `coins === 0`、敌人恢复存活并位于 `from` | 同上（ENT-03/ENT-09；敌人恢复按 Q1 默认） |
| A8 | S6 | 10 s 巡逻采样：敌人中心始终在 `from`→`to` 线段内（端点 ±0.02）、到端点掉头；两次运行逐 tick 敌人位置相等；敌人不追玩家；敌人 AABB 不越出平台（辅助读关卡数据，对应 LVL-08） | 同上（ENT-08 + CON-06；越界为关卡数据门禁，测试读 `assets/levels/level1.json`） |
| A9 | S1/S3 | `snapshot()` 恒含 `health`/`coins`/`invulnerableMs` 且均为有限数；`coins` 只增（直到 `restart`）、`invulnerableMs ≥ 0`；`drainEvents()` 返回的 `coin.index`、`stomp.enemyId`、`hurt.health` 字段存在且类型正确 | 同上（CON-03/ENT-10） |

**验收与场景对应**：S1→A1/A2/A9；S2→A3；S3→A4/A5/A9；S4→A6；S5→A7；S6→A8。
**负控**（TD1 §5，由 TR1 复现）：A1 对应 NC-28；A3 对应 NC-79/NC-30；A4 对应 NC-31；
A5 对应 NC-32；A6 对应 NC-33；A7 对应 NC-29/NC-30；A8 对应 NC-34；A9 对应 NC-35。

## 开放问题

| # | 问题 | 默认处理 |
|---|---|---|
| Q1 | 契约未写敌人**初始位置**，也未写 `restart` 是否复活已死亡的敌人（§3.4 只列了金币/血量/检查点） | 初始位置 = `from`；`restart` 恢复所有敌人为存活并回到 `from`（与"重开 = 回到全新世界"及金币恢复一致）。若裁决为"restart 不复活敌人"，A7 相应改为断言死敌保持死亡 |
| Q2 | 未激活任何检查点时受伤，应回到哪里？契约 §5.4 只说"回最近检查点"，未定义无检查点 | 回到出生点（与契约 §5.1"无检查点 → 出生点"一致）。A4 在有检查点的 fixture 上验收，不覆盖此分支 |
| Q3 | 受伤后回检查点是否计入 `respawns`、是否发 `respawn` 事件？契约状态表只给受伤行写了 `hurt` | 不计入 `respawns`，不发 `respawn`、不发 `fell`；只发 `hurt`（转 gameover 时再发 `gameover`） |
| Q4 | 卡体写"所有状态可在 `snapshot()` 读到"，但契约 §2.3 的快照 schema 是 `additionalProperties:false`，没有敌人存活字段；金币也只暴露总数 | 敌人存活状态**不**进 `snapshot()`；Node 测试读文档化的 `world.enemies[i].alive`（TD1 S5），浏览器侧只用行为断言（死敌再接触不扣血、不再发 `stomp`）。若裁决要公开，需先改契约 schema（新 ADR），本规格不擅自加字段 |
| Q5 | 无敌期间踩踏敌人：是否仍然击杀？契约把踩踏判定放在受伤判定之前，但未明说无敌与踩踏的交互 | 仍然击杀（踩踏分支不检查 `invulnerableMs`）。A3 用普通状态验收，不依赖此默认 |
| Q6 | 卡体写"一个巡逻敌人"，而 `level1.md` §7 有 3 个敌人（E1/E2/E3） | 机制按"任意数量敌人"定义；本卡不验收关卡里的敌人数量，数量由 R4/DEV5 与 LVL-05 门禁负责。A3/A8 用单敌人 fixture |
| Q7 | "敌人巡逻不穿墙"没有物理碰撞语义（敌人不是刚体），验收口径需钉死 | 拆成两层：行为层——敌人中心始终在 `from`→`to` 线段内、端点掉头；数据层——巡逻 AABB（含 `half`）在所在平台内且四边余量 ≥ 0.5 m（LVL-08）。不要求敌人参与平台碰撞求解 |
| Q8 | 金币拾取的"中心距离 ≤ r"是三维距离还是水平距离？契约 §5.2 未写明，但 DSN1-B §7.1 的金币高度规则（站立中心 +0.5 < r）只在计入竖直差时才成立 | 按三维中心距离（`hypot(dx,dy,dz) ≤ r`），A2 以此验收；若裁决改为水平距离，A2 的"竖直差 0.7 不拾取"改为可拾取 |

## 爆炸半径

- `src/sim/**`：实体状态（金币/敌人）、受伤与无敌计时、事件入队与 `drainEvents`、
  新增快照字段。契约 §1 的依赖禁令保持不变（不得导入 three / DOM / 时间 / 随机源）。
- `src/render/**`：金币/敌人的视觉只允许读快照与事件，不得写模拟状态（契约 §9.3）。
- `assets/levels/level1.json`：`coins`/`enemies`/`checkpoints` 数据（DSN1-B §7 提供，DEV5 落地；
  本卡只依赖其结构合法性）。
- `tests/unit/**`：新增实体/事件测试文件（路径与 TD1 §1.4/§2 对齐）。
- `docs/test_cases/v2-acceptance.md`：若本规格的 A2（三维中心距离）等新增口径被采纳，
  TD1 需要同步矩阵；在此之前以本规格为准。

## 变更记录

| 版本 | 日期 | 改了什么 | 谁 |
|---|---|---|---|
| 1 | 2026-11-20 | 初稿：6 个场景（金币/踩踏/受伤无敌/生命归零/重生持久性/巡逻确定性）、9 条可执行验收、8 条带默认值的开放问题、非目标与爆炸半径 | BA |

## 本卡验收判据

- 金币计数/拾取音效/特效
- 踩踏击杀，接触受伤 + 1.5s 无敌
- 受伤/重生状态可从 snapshot 读取
