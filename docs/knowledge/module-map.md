# v2 模块地图（epic 6 末）

> 只登记**跨模块**依赖。模块内的文件关系看代码。
> 本图与 `docs/contracts/v2-sim-contract.md` §1 一致，由
> `tests/unit/retro-v2.test.js`「honours the contract §1 module dependency direction」执行校验；
> 改了边就必须同步这张图和 §1，否则测试会红。

## 分层

```
                    ┌──────────────────────────────┐
                    │            main              │  src/main.js
                    │  帧循环 / 装配 / 只读桥接    │
                    └───┬──────┬──────┬──────┬─────┘
                        │      │      │      │
          ┌─────────────┘      │      │      └──────────────┐
          ▼                    ▼      ▼                     ▼
      ┌────────┐          ┌────────┐ ┌──────┐         ┌──────────┐
      │  sim   │◄─────────│ render │ │  ui  │         │  audio   │
      │ 纯逻辑 │  仅常量  │ three  │ │ 纯投影│         │ WebAudio │
      └────────┘          └────────┘ └──────┘         └──────────┘
          ▲                    │
          │                    ▼
      ┌────────┐          ┌────────┐
      │ input  │          │ assets │ (vendor three / GLB)
      └────────┘          └────────┘
```

## 边（全部有向、向下）

| 从 | 到 | 用途 | 说明 |
|---|---|---|---|
| `main` | `sim` | `createWorld / step / snapshot / drainEvents` | 唯一驱动模拟的地方 |
| `main` | `input` | `createInputLatch` | 每渲染帧 `consume()` 一次 |
| `main` | `render` | `createWorldView / createFollowCamera / applyViewport` | 表现层装配 |
| `main` | `ui` | `formatHud / nextPhase / renderOverlay` | 纯投影，无状态 |
| `main` | `audio` | `createAudio` | 消费事件，不读世界 |
| **`render`** | **`sim`** | **仅 `src/sim/physics.js` 的 `FIXED_DT`、`MOVE_SPEED`** | **v2 新增的唯一跨层边，见下** |
| `render` | `assets` | `GLTFLoader`、`scout.glb` | 同源本地文件（I2） |
| `render` | `three` | 渲染 | vendor r160 |

禁止的边（由测试强制）：`sim → 任何上层`、`input → 任何层`、`ui → sim/render`、
`audio → sim`、`任意层 → main`。

## v2 新增的那一条边

`src/render/camera.js` 需要 `FIXED_DT`（做帧率无关的阻尼）与 `MOVE_SPEED`（算前瞻量）。
它导入的是 `src/sim/physics.js` 的**常量再导出**，不是模拟状态：

- 这是「render 依赖契约参数」而非「render 依赖模拟」；测试把目标文件钉死为
  `src/sim/physics.js`，任何 render → 其它 sim 文件的导入都会失败。
- 反面案例：若有人从 `src/sim/index.js` 导入 `createWorld` 到 render，就是真的反向依赖，
  测试会红。

## 两条运行时流程不共享状态

1. **模拟流程**：`input.latch → step() → snapshot()/drainEvents()`
2. **表现流程**：`snapshot → render/ui`；`drainEvents → audio`

表现层只读快照与事件，不回写世界。这也是「同一 snapshot 可复现」与「渲染不影响模拟」
（I5）能成立的原因。
