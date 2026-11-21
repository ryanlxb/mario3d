#!/usr/bin/env python3
"""A7：真实浏览器启动、WebGL、键盘输入与网络隔离。由 a7 测试调用。"""
from __future__ import annotations

import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    errors: list[str] = []
    console: list[str] = []
    requests: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
            page.on("request", lambda r: requests.append(r.url))
            page.goto(base + "/index.html", wait_until="load")
            page.wait_for_function(
                "window.__MARIO3D__ && window.__MARIO3D__.snapshot().stepCount > 0",
                timeout=20000)
            snap = page.evaluate("window.__MARIO3D__.snapshot()")
            assert snap["state"] == "running", snap
            assert snap["stepCount"] > 0, snap

            canvas = page.locator("canvas").first
            box = canvas.bounding_box()
            assert box and box["width"] > 0 and box["height"] > 0, box
            webgl = page.evaluate(
                "() => { const c=document.querySelector('canvas');"
                " return !!(c && c.getContext('webgl2')); }")
            assert webgl, "WebGL2 上下文不可用"

            # 规格原文只要求“按键后位置改变”，不绑定轴；世界轴与
            # 相机相对输入都应满足（ADR 0003）。
            p0 = (snap["player"]["x"], snap["player"]["z"])
            page.keyboard.down("d")
            page.wait_for_timeout(600)
            page.keyboard.up("d")
            snap2 = page.evaluate("window.__MARIO3D__.snapshot()")
            moved = ((snap2["player"]["x"] - p0[0]) ** 2
                     + (snap2["player"]["z"] - p0[1]) ** 2) ** 0.5
            assert moved > 0.05, (p0, snap2["player"])

            assert not errors, f"pageerror: {errors}"
            assert not console, f"console.error: {console}"
            bad = [u for u in requests
                   if not (u.startswith(base) or u.startswith("data:")
                           or u.startswith("blob:"))]
            assert not bad, f"external requests: {bad}"

            (ROOT / "artifacts").mkdir(exist_ok=True)
            page.screenshot(path=str(ROOT / "artifacts" / "screenshot.png"),
                            full_page=True)
            browser.close()
        print("A7 OK " + json.dumps({
            "state": snap2["state"], "x": round(snap2["player"]["x"], 3),
            "steps": snap2["stepCount"]}, ensure_ascii=False))
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as e:
        print(f"A7 FAIL: {e}", file=sys.stderr)
        raise SystemExit(1)
