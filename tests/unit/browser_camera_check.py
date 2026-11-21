#!/usr/bin/env python3
"""卡 #12 浏览器判据：view() 读取面、相机随玩家变化、窗口缩放投影、重生可见性。

判据（specs/12/acceptance/criteria.md）：
  1. 相机跟随阻尼/前瞻可配置
  2. 遮挡时回退且不穿墙（Node 侧 tests/unit/camera.test.js 覆盖）
  3. Playwright 断言相机位置随玩家变化

本脚本额外守两道回归：
  - 窗口缩放后 renderCamera.aspect 与 projectionMatrix 必须同步更新（缺陷 3）；
  - 重生期间 character.visible === false，回到 running 后为 true（A9）。

由 tests/unit/camera-browser.test.js 调用；输出 `CAMERA OK` 表示通过。
"""
from __future__ import annotations

import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def wait_ready(page, timeout=20000):
    page.wait_for_function(
        "window.__MARIO3D__ && window.__MARIO3D__.snapshot().stepCount > 0",
        timeout=timeout)


def read_view(page):
    return page.evaluate("window.__MARIO3D__.view()")


def assert_view_shape(view):
    cam = view["camera"]
    for key in ("x", "y", "z", "yaw", "fov", "distance"):
        assert key in cam, f"camera.{key} missing from view(): {cam}"
        assert isinstance(cam[key], (int, float)), f"camera.{key} not numeric: {cam[key]}"
    assert abs(cam["fov"] - 55) <= 0.01, cam
    assert view["character"]["clip"] in {"idle", "run", "jump", "fall"}, view["character"]


def run_follow(page):
    """Criterion 3: camera position tracks the player in the browser.

    Camera-relative input (ADR 0003) is the shipping default and the boot yaw
    is π/2 (facing +x), so `W` is screen-forward = world +x. Driving with `W`
    keeps the original intent (camera follows a +x run and comes to rest behind
    the player) without hardcoding the old "D = world +x" mapping.
    """
    wait_ready(page)
    v0 = read_view(page)
    assert_view_shape(v0)
    p0 = page.evaluate("window.__MARIO3D__.snapshot().player")
    # Let the rig settle behind the resting player.
    page.wait_for_timeout(400)
    settled = read_view(page)["camera"]
    assert abs(settled["distance"] - 6.9) <= 0.3, settled

    page.keyboard.down("w")  # screen-forward at boot yaw = world +x
    page.wait_for_timeout(700)
    page.keyboard.up("w")
    page.wait_for_timeout(300)
    v1 = read_view(page)
    p1 = page.evaluate("window.__MARIO3D__.snapshot().player")

    assert p1["x"] - p0["x"] > 1.0, (p0, p1)
    assert abs(p1["z"] - p0["z"]) < 0.1, ("drifted off the screen-forward line", p0, p1)
    # Camera must have moved with the player (criterion 3).
    assert v1["camera"]["x"] - v0["camera"]["x"] > 1.0, (v0["camera"], v1["camera"])
    # The eye stays behind on x and above the player.
    assert v1["camera"]["x"] < p1["x"], (v1["camera"], p1)
    assert v1["camera"]["y"] > p1["y"], (v1["camera"], p1)
    # Yaw has turned to face +x.
    assert abs(v1["camera"]["yaw"] - 3.141592653589793 / 2) <= 0.2, v1["camera"]
    return {"x0": p0["x"], "x1": p1["x"]}


def run_resize(page):
    """Defect 3: a window resize must update the render camera's projection."""
    wait_ready(page)
    page.set_viewport_size({"width": 1280, "height": 720})
    page.wait_for_timeout(200)
    w0, h0 = 1280, 720
    a0 = w0 / h0


    page.set_viewport_size({"width": 900, "height": 600})
    page.wait_for_timeout(300)
    w1, h1 = 900, 600
    a1 = w1 / h1
    assert abs(a0 - a1) > 0.2, "test did not actually change the aspect"

    v = read_view(page)
    # view().camera carries the aspect the renderer is using (additive field;
    # see src/main.js comment) so the assertion does not depend on internals.
    assert "aspect" in v["camera"], v["camera"]
    assert abs(v["camera"]["aspect"] - a1) <= 0.01, (v["camera"]["aspect"], a1)
    return {"aspect0": round(a0, 4), "aspect1": round(a1, 4)}


def run_respawn_visibility(page):
    """A9: character hidden while respawning, visible again once running."""
    wait_ready(page)
    # Walk left off the spawn platform to fall.
    page.keyboard.down("a")
    page.wait_for_function(
        "() => window.__MARIO3D__.snapshot().state === 'respawning'",
        timeout=15000)
    page.keyboard.up("a")
    v = read_view(page)
    assert v["character"]["visible"] is False, v["character"]
    page.wait_for_function(
        "() => window.__MARIO3D__.snapshot().state === 'running' &&"
        "      window.__MARIO3D__.snapshot().respawns > 0",
        timeout=15000)
    page.wait_for_timeout(120)
    v2 = read_view(page)
    assert v2["character"]["visible"] is True, v2["character"]
    return {"respawns": page.evaluate("window.__MARIO3D__.snapshot().respawns")}


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            console_errors: list[str] = []
            page.on("console", lambda m: console_errors.append(m.text)
                    if m.type == "error" else None)
            page.goto(base + "/index.html", wait_until="load")

            report = {}
            report["follow"] = run_follow(page)
            report["respawn"] = run_respawn_visibility(page)
            report["resize"] = run_resize(page)

            assert not console_errors, f"console.error: {console_errors}"
            browser.close()
        print("CAMERA OK " + json.dumps(report, ensure_ascii=False))
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as e:
        print(f"CAMERA FAIL: {e}", file=sys.stderr)
        raise SystemExit(1)
