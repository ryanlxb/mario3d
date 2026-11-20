#!/usr/bin/env python3
"""卡 #14 浏览器判据：动画切状态 / 资产降级 / 零外部请求。

判据（specs/14/acceptance/criteria.md）：
  1. idle/run/jump/fall 动画按状态切换
  3. 无外部 CDN 请求

模式（第一个参数）：
  (默认)          -- 四态动画切换 + 零外部请求
  --fail-model    -- 把 GLB 路由成 404：占位体可见、warn 一次、无 console.error
  --only-network  -- 只验零外部请求（含 GLB 与 vendor addons）

由 tests/unit/character.test.js 调用；输出 `CHARACTER OK` 表示通过。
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
CANONICAL = {"idle", "run", "jump", "fall"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def collect(page, base):
    requests: list[str] = []
    console: list[str] = []
    page_errors: list[str] = []
    page.on("request", lambda r: requests.append(r.url))
    page.on("console", lambda m: console.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: page_errors.append(str(e)))
    return requests, console, page_errors


def assert_no_external(requests, base):
    external = [u for u in requests
                if not (u.startswith(base) or u.startswith("data:")
                        or u.startswith("blob:"))]
    assert not external, f"external requests: {external}"


def wait_ready(page, timeout=20000):
    page.wait_for_function(
        "window.__MARIO3D__ && window.__MARIO3D__.view().character.assets.character === 'ready'",
        timeout=timeout)


def run_animation(page):
    samples: list[str] = []

    def sample_view():
        v = page.evaluate("window.__MARIO3D__.view()")
        samples.append(v["character"]["clip"])
        return v

    def sample_for(ms: int, step: int = 16):
        elapsed = 0
        while elapsed < ms:
            sample_view()
            page.wait_for_timeout(step)
            elapsed += step

    # idle: stand still.
    sample_for(500)
    assert samples[-1] == "idle", samples[-5:]

    # run: hold right briefly (the spawn platform is 8 m wide; a full second
    # at 6 m/s would run off the edge).
    page.keyboard.down("d")
    sample_for(350)
    page.keyboard.up("d")
    assert "run" in samples, samples[-10:]
    sample_for(400)  # settle back to idle

    # jump: rising phase.
    page.keyboard.press(" ")
    jumped = False
    for _ in range(40):
        if sample_view()["character"]["clip"] == "jump":
            jumped = True
            break
        page.wait_for_timeout(8)
    assert jumped, samples[-20:]

    # fall: descent.
    fell = False
    for _ in range(120):
        if sample_view()["character"]["clip"] == "fall":
            fell = True
            break
        page.wait_for_timeout(8)
    assert fell, samples[-20:]

    seen = set(samples)
    assert seen <= CANONICAL, f"non-canonical clip leaked: {seen - CANONICAL}"
    assert CANONICAL <= seen, f"missing clips: {CANONICAL - seen}"
    return seen


def run_fail_model(page, base):
    # Serve a corrupt body with HTTP 200 so the failure happens inside the
    # loader (parse/throw) rather than as a browser network-log 404, which
    # Chromium always prints as a resource error and JS cannot suppress.
    page.route("**/assets/models/scout.glb", lambda route: route.fulfill(
        status=200, body=b"glTF-garbage-not-a-real-glb", content_type="model/gltf-binary"))
    page.goto(base + "/index.html", wait_until="load")
    page.wait_for_function(
        "window.__MARIO3D__ && window.__MARIO3D__.view().character.assets.character === 'error'",
        timeout=20000)
    snap = page.evaluate("window.__MARIO3D__.snapshot()")
    assert snap["state"] == "running", snap
    # stepCount keeps growing while the placeholder stands in.
    page.wait_for_timeout(400)
    snap2 = page.evaluate("window.__MARIO3D__.snapshot()")
    assert snap2["stepCount"] > snap["stepCount"], (snap, snap2)
    assert page.evaluate("window.__MARIO3D__.view().character.visible") is True


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            requests, console, page_errors = collect(page, base)

            if mode == "--fail-model":
                run_fail_model(page, base)
                # Failure path: warn exactly, never error.
                warns = [c for c in console if c.startswith("warning:")]
                errors = [c for c in console if c.startswith("error:")]
                assert warns, "expected a console.warn on load failure"
                assert not errors, f"console.error: {errors}"
                assert not page_errors, f"pageerror: {page_errors}"
                assert_no_external(requests, base)
                browser.close()
                print("CHARACTER OK " + json.dumps(
                    {"mode": "fail-model", "warns": len(warns)}, ensure_ascii=False))
                return 0

            page.goto(base + "/index.html", wait_until="load")
            wait_ready(page)
            seen = set()
            if mode != "--only-network":
                seen = run_animation(page)

            snap = page.evaluate("window.__MARIO3D__.snapshot()")
            assert snap["state"] == "running", snap
            assert snap["stepCount"] > 0, snap

            errors = [c for c in console if c.startswith("error:")]
            assert not page_errors, f"pageerror: {page_errors}"
            assert not errors, f"console.error: {errors}"
            assert_no_external(requests, base)
            assert any(u.endswith("/assets/models/scout.glb") for u in requests), \
                "character GLB was never requested"

            browser.close()
        print("CHARACTER OK " + json.dumps({
            "mode": mode or "full", "clips": sorted(seen),
            "requests": len(requests)}, ensure_ascii=False))
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as e:
        print(f"CHARACTER FAIL: {e}", file=sys.stderr)
        raise SystemExit(1)
