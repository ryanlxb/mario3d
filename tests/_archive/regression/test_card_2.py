"""卡片 2 的回归检查：确定性模拟核心必须保持帧率无关、只按固定 tick 推进。

失败包原文：``make: *** [verify] Error 1``（reject:scope）。
当时被违反的性质（契约 §2.2 / ADR 0001 I5）：渲染 dt 不得进入物理公式，只决定本次
推进多少个固定 tick。本检查把它固化为断言，并自带一条负控，证明阈值足够紧。

运行：``python3 -m pytest -q tests/regression/test_card_2.py``
"""

import os
import shutil
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

DRIFT_LIMIT = 0.05  # m，来自 specs/1/acceptance/a4_frame_independence.test.js

# 用真实模拟核心跑一段 2 s 的输入，返回 30 Hz 与 144 Hz 的终点位置差（米）。
REAL_SIM = r"""
import { createWorld, step, snapshot } from './src/sim/index.js';
const LEVEL = {
  spawn: { x: 0, y: 0.8, z: 0 },
  goal: { x: 20, y: 0, z: 0, r: 1.5 },
  platforms: [{ x: 0, y: -0.5, z: 0, w: 40, h: 1, d: 10 }],
};
function run(hz) {
  const w = createWorld(structuredClone(LEVEL));
  const dt = 1 / hz;
  for (let t = 0; t < 2; t += dt) step(w, { right: true }, dt);
  return snapshot(w).player;
}
const a = run(30), b = run(144);
console.log(JSON.stringify({ drift: Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) }));
"""

# 负控：把「一个渲染帧」当作「一个固定 tick」（即历史缺陷），同一测量必须超过阈值。
# 这样推进的距离与帧率成正比：30 Hz 走 60 步，144 Hz 走 288 步。
FRAME_DEPENDENT = r"""
const SPEED = 6, FIXED_DT = 1 / 120;
function run(hz) {
  let x = 0;
  const frames = Math.round(2 * hz);
  for (let i = 0; i < frames; i++) x += SPEED * FIXED_DT; // 每帧恰好一个 tick
  return x;
}
console.log(JSON.stringify({ drift: Math.abs(run(30) - run(144)) }));
"""


def _drift(script: str) -> float:
    node = shutil.which("node")
    assert node, "node is required to exercise the sim"
    out = subprocess.run(
        [node, "--input-type=module", "-e", script],
        cwd=ROOT, capture_output=True, text=True, timeout=120,
    )
    assert out.returncode == 0, out.stderr
    import json
    return float(json.loads(out.stdout)["drift"])


def test_card_2_frame_rate_independence():
    drift = _drift(REAL_SIM)
    assert drift <= DRIFT_LIMIT, f"30 vs 144 Hz drift {drift:.4f} m > {DRIFT_LIMIT} m"


def test_card_2_negative_control_frame_dependence_is_caught():
    drift = _drift(FRAME_DEPENDENT)
    assert drift > DRIFT_LIMIT, (
        f"negative control only drifted {drift:.4f} m; the threshold is too loose "
        "to catch the historical frame-rate bug"
    )
