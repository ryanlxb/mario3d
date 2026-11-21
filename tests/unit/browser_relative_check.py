#!/usr/bin/env python3
"""Card #37 — camera-relative input, exercised through the REAL factory path.

Unlike the Node adapter tests, this drives a real Chromium against index.html:
keydown -> createInputLatch() -> createInputFrame() (reference yaw = last
rendered frame's camera yaw) -> step(). That is the shipping wiring in
src/main.js, so a regression in *wiring* (wrong yaw source, missing reset,
latch bypassed) shows up here and nowhere else.

Criteria (specs/37/acceptance/criteria.md):
  1. W: straight line along the camera's horizontal forward at press time; the
     world heading is frozen while held (no circling / screen spin).
  2. A/D: heading turns ±90° relative to the press-time camera yaw; while held
     the world direction is constant and the camera converges behind the
     player in ~0.6 s; release + re-press re-samples a new reference frame.
  3. S: turn-around run (180° relative to camera), camera catches up, straight
     line (no back-pedal / side-slip).
  5. New regression: holding A for 1 s walks a straight line (heading variance
     ~0) and the camera yaw converges monotonically without oscillation.

Prints `RELATIVE OK <json>` and exits 0 on success.
"""
from __future__ import annotations

import http.server
import json
import math
import os
import socketserver
import sys
import threading
from pathlib import Path

# Keep concurrency with the other browser checks down (same reason/pattern as
# browser_card20_check.py): they assert on real frame timing.
OTHER_BROWSER_MARKERS = (
    'browser_camera_check.py',
    'browser_character_check.py',
    'browser-feel-check.py',
    'browser_check.py',
    'browser_card20_check.py',
)


def _other_browser_running() -> bool:
    try:
        import subprocess
        out = subprocess.run(['ps', '-axo', 'command'], capture_output=True,
                             text=True, timeout=5).stdout
    except Exception:
        return False
    for line in out.splitlines():
        if 'browser_relative_check' in line:
            continue
        if any(marker in line for marker in OTHER_BROWSER_MARKERS):
            return True
    return False


def _wait_for_siblings(timeout_s: float = 120.0) -> None:
    import time
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        if not _other_browser_running():
            return
        time.sleep(0.5)


_wait_for_siblings()
try:
    os.nice(10)
except (AttributeError, OSError):
    pass

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


# A large flat platform so every scripted run stays grounded and cannot fall
# off an edge (which would teleport the player and reset the camera).
WIDE_LEVEL = {
    "id": "relative-wide",
    "spawn": {"x": 0, "y": 0.8, "z": 0},
    "goal": {"x": 9999, "y": 0, "z": 0, "r": 1},
    "platforms": [{"x": 0, "y": -0.5, "z": 0, "w": 400, "h": 1, "d": 400}],
    "coins": [],
    "enemies": [],
    "checkpoints": [],
}

INJECT = (
    "window.__REL_LEVEL__ = " + json.dumps(WIDE_LEVEL) + ";\n"
    "const _f = window.fetch;\n"
    "window.fetch = (url, ...rest) => String(url).includes('level1.json')\n"
    "  ? Promise.resolve(new Response(JSON.stringify(window.__REL_LEVEL__),\n"
    "      {status: 200, headers: {'Content-Type': 'application/json'}}))\n"
    "  : _f(url, ...rest);\n"
)

HALF_PI = math.pi / 2


def boot(page, base):
    page.goto(base + "/index.html", wait_until="load")
    page.wait_for_function(
        "window.__MARIO3D__ && window.__MARIO3D__.snapshot().stepCount > 0",
        timeout=20000)


def snap(page):
    return page.evaluate("({s: window.__MARIO3D__.snapshot(), v: window.__MARIO3D__.view()})")


def settler(page, ms=450):
    """Let the rig settle / re-sample a clean reference yaw while idle."""
    page.wait_for_timeout(ms)


def heading(vx, vz):
    return math.atan2(vx, vz)


def angle_diff(a, b):
    d = (a - b) % (2 * math.pi)
    if d > math.pi:
        d -= 2 * math.pi
    return d


def run_straight(page, key, ms, label):
    """Press `key` once, hold `ms`, and measure the world trajectory.

    Returns per-sample player positions and the camera yaw samples so callers
    can assert straightness and monotone convergence.
    """
    ref = snap(page)
    cam_yaw0 = ref["v"]["camera"]["yaw"]
    p0 = ref["s"]["player"]
    page.keyboard.down(key)
    positions = []
    yaws = []
    t = 0
    while t < ms:
        page.wait_for_timeout(25)
        t += 25
        s = snap(page)
        positions.append(s["s"]["player"])
        yaws.append(s["v"]["camera"]["yaw"])
    page.keyboard.up(key)
    return {
        "cam_yaw0": cam_yaw0,
        "p0": p0,
        "positions": positions,
        "yaws": yaws,
    }


def straightness(p0, positions):
    """Max cross-track (m) from the p0 -> final displacement line."""
    p_end = positions[-1]
    dx, dz = p_end["x"] - p0["x"], p_end["z"] - p0["z"]
    length = math.hypot(dx, dz)
    if length < 1e-6:
        return 0.0, 0.0
    ux, uz = dx / length, dz / length
    worst = 0.0
    for p in positions:
        rx, rz = p["x"] - p0["x"], p["z"] - p0["z"]
        worst = max(worst, abs(rx * uz - rz * ux))
    return worst, length


def check_W_straight(page):
    settler(page)
    r = run_straight(page, "w", 1000, "W")
    cam0 = r["cam_yaw0"]
    p0 = r["p0"]
    p_end = r["positions"][-1]
    dx, dz = p_end["x"] - p0["x"], p_end["z"] - p0["z"]
    dist = math.hypot(dx, dz)
    assert dist > 2.0, f"W did not advance (moved {dist:.3f} m)"
    # Direction must be the camera's horizontal forward at press time.
    want = heading(math.sin(cam0), math.cos(cam0))
    got = heading(dx, dz)
    assert abs(angle_diff(got, want)) <= 0.15, (want, got, "W not camera-forward")
    cross, _ = straightness(p0, r["positions"])
    assert cross <= 0.1, f"W path curved by {cross:.3f} m (circling)"
    return {"dist": round(dist, 3), "camera_forward_err": round(abs(angle_diff(got, want)), 4)}


def check_A_turn(page):
    settler(page)
    r = run_straight(page, "a", 1000, "A")
    cam0 = r["cam_yaw0"]
    p0 = r["p0"]
    p_end = r["positions"][-1]
    dx, dz = p_end["x"] - p0["x"], p_end["z"] - p0["z"]
    dist = math.hypot(dx, dz)
    assert dist > 2.0, f"A did not advance (moved {dist:.3f} m)"

    # (2) heading is a 90° turn from the press-time camera forward. `A` maps to
    # screen-left; in atan2(x,z) heading space that is +90° from forward
    # (contract T4: A@π/2 -> world (0,-1) -> heading π = π/2 + π/2).
    fwd = heading(math.sin(cam0), math.cos(cam0))
    want = fwd + HALF_PI
    got = heading(dx, dz)
    assert abs(angle_diff(got, want)) <= 0.15, (want, got, "A not a 90° turn")

    # (5a) straight line: heading variance ~0 (no circling).
    cross, _ = straightness(p0, r["positions"])
    assert cross <= 0.1, f"A path curved by {cross:.3f} m (circling)"

    # (5b) camera yaw converges monotonically to that heading, no oscillation.
    target = want
    errs = [abs(angle_diff(y, target)) for y in r["yaws"]]
    # Monotone: the remaining error never grows (allow a tiny epsilon for the
    # tail trimming once settled: min(1, λ·dt) makes it asymptote).
    worst_growth = 0.0
    for i in range(1, len(errs)):
        worst_growth = max(worst_growth, errs[i] - errs[i - 1])
    assert worst_growth <= 0.02, f"camera yaw oscillated (grew {worst_growth:.4f} rad)"
    # Converged to the new heading within the 1 s hold (90° @ 300°/s ≈ 0.3 s).
    assert errs[-1] <= 0.15, f"camera did not catch up behind A (err {errs[-1]:.3f} rad)"

    # (2) release + re-press re-samples the *new* camera yaw: after settle the
    # camera faces `want`, so a fresh A turns another 90° left of that.
    settler(page, 350)
    r2 = run_straight(page, "a", 500, "A2")
    cam1 = r2["cam_yaw0"]
    p0b = r2["p0"]
    p1b = r2["positions"][-1]
    gx, gz = p1b["x"] - p0b["x"], p1b["z"] - p0b["z"]
    got2 = heading(gx, gz)
    # Second press at a different reference yaw must NOT reuse the first
    # direction (proves re-sampling rather than a frozen stale refYaw).
    assert abs(angle_diff(got2, got)) >= 0.3, (
        got, got2, "second A press reused the stale reference frame")
    want2 = heading(math.sin(cam1), math.cos(cam1)) + HALF_PI
    assert abs(angle_diff(got2, want2)) <= 0.2, (want2, got2, "re-press not ref-sampled")

    return {
        "turn_deg": round(math.degrees(angle_diff(got, fwd)), 2),
        "straightness": round(cross, 4),
        "yaw_final_err": round(errs[-1], 4),
        "yaw_growth": round(worst_growth, 4),
    }


def check_S_uturn(page):
    settler(page)
    r = run_straight(page, "s", 1400, "S")
    cam0 = r["cam_yaw0"]
    p0 = r["p0"]
    p_end = r["positions"][-1]
    dx, dz = p_end["x"] - p0["x"], p_end["z"] - p0["z"]
    dist = math.hypot(dx, dz)
    assert dist > 2.0, f"S did not advance (moved {dist:.3f} m)"

    # (3) 180° from the press-time camera forward (turn-around run, not a
    # backward walk: the player moves *forward* along a new heading).
    fwd = heading(math.sin(cam0), math.cos(cam0))
    want = fwd + math.pi
    got = heading(dx, dz)
    assert abs(angle_diff(got, want)) <= 0.2, (want, got, "S not a 180° turn")

    # Straight line the whole way: no side-slip / arc.
    cross, _ = straightness(p0, r["positions"])
    assert cross <= 0.12, f"S path curved by {cross:.3f} m (side-slip)"

    # Camera ends up roughly behind the new heading within the 1.4 s hold.
    err_end = abs(angle_diff(r["yaws"][-1], want))
    assert err_end <= 0.2, f"camera did not catch up behind S (err {err_end:.3f} rad)"
    return {
        "turn_deg": round(math.degrees(angle_diff(got, fwd)), 2),
        "straightness": round(cross, 4),
        "yaw_final_err": round(err_end, 4),
    }


def check_no_circling_W(page):
    """Criterion 1: the world heading is frozen while W is held."""
    settler(page)
    page.keyboard.down("w")
    hs = []
    for _ in range(20):
        page.wait_for_timeout(30)
        s = page.evaluate("window.__MARIO3D__.snapshot().player")
        hs.append(heading(s["vx"], s["vz"]))
    page.keyboard.up("w")
    # Skip the first few ramp ticks; the settled velocity heading must be stable.
    tail = hs[6:]
    mean = sum(tail) / len(tail)
    spread = max(abs(angle_diff(h, mean)) for h in tail)
    assert spread <= 0.05, f"velocity heading drifted {spread:.3f} rad while W held"
    return {"heading_spread": round(spread, 4)}


def check_latch_reset_on_restart(page):
    """Criterion 2/4: a restart clears the latch (no stuck auto-walk)."""
    settler(page)
    page.keyboard.down("a")
    page.wait_for_timeout(400)
    page.keyboard.up("a")
    page.keyboard.press("r")
    page.wait_for_timeout(250)
    s0 = page.evaluate("window.__MARIO3D__.snapshot()")
    assert s0["state"] == "running", s0
    page.wait_for_timeout(400)
    s1 = page.evaluate("window.__MARIO3D__.snapshot()")
    # No keys held: the player must be at rest (no latched direction walking on).
    assert abs(s1["player"]["vx"]) < 1e-6, s1["player"]
    assert abs(s1["player"]["vz"]) < 1e-6, s1["player"]
    return {"resting": True}


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.add_init_script(INJECT)
            errors: list[str] = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text)
                    if m.type == "error" else None)
            boot(page, base)

            report = {}
            report["no_circling_W"] = check_no_circling_W(page)
            report["W"] = check_W_straight(page)
            report["A"] = check_A_turn(page)
            report["S"] = check_S_uturn(page)
            report["restart_reset"] = check_latch_reset_on_restart(page)

            assert not errors, f"pageerror / console.error: {errors}"
            browser.close()
        print("RELATIVE OK " + json.dumps(report, ensure_ascii=False))
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as e:
        print(f"RELATIVE FAIL: {e}", file=sys.stderr)
        raise SystemExit(1)
