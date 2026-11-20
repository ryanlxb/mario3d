#!/usr/bin/env python3
"""R1-A7 浏览器判据：短按不丢 / ≤ 2 rAF 反馈 / 无二段跳 / 无 console.error。

由 tests/unit/browser-feel.test.js 调用；成功打印 `FEEL OK <json>` 并 0 退出。
判据（specs/8/spec.md S7 / R1-A7）：
  ②同步派发 keydown('d') 后首个 player.x 变化 ≤ 2 个 rAF
  ③空中连续按跳 10 次不产生二段跳
  ④全程无 pageerror / console.error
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


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"

    errors: list[str] = []
    console_errors: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: console_errors.append(m.text)
                    if m.type == "error" else None)
            page.goto(base + "/index.html", wait_until="load")
            page.wait_for_function(
                "window.__MARIO3D__ && window.__MARIO3D__.snapshot().stepCount > 0",
                timeout=20000)

            # ② Synchronously dispatch keydown('d') and count rAFs until player.x
            #    changes. Must be <= 2 frames (TD1 IN-02 / spec Q3: rAF count, not ms).
            frames = page.evaluate(
                """() => new Promise((resolve) => {
                    const startX = window.__MARIO3D__.snapshot().player.x;
                    const ev = new KeyboardEvent('keydown', { key: 'd' });
                    window.dispatchEvent(ev);
                    let n = 0;
                    function tick() {
                        n += 1;
                        const x = window.__MARIO3D__.snapshot().player.x;
                        if (x !== startX || n >= 6) resolve(n);
                        else requestAnimationFrame(tick);
                    }
                    requestAnimationFrame(tick);
                })""")
            assert frames <= 2, f"first x change after {frames} rAF"
            page.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', {key: 'd'}))")

            # ③ Jump repeatedly in the air; vy must never exceed the natural
            #    takeoff speed (no double jump).
            max_vy = page.evaluate(
                """() => new Promise((resolve) => {
                    let peak = -Infinity;
                    let frames = 0;
                    // First leave the ground with one jump.
                    window.dispatchEvent(new KeyboardEvent('keydown', {key: ' '}));
                    function tick() {
                        frames += 1;
                        const s = window.__MARIO3D__.snapshot();
                        peak = Math.max(peak, s.player.vy);
                        // Hammer press/release while airborne.
                        if (!s.grounded && frames % 2 === 0) {
                            window.dispatchEvent(new KeyboardEvent('keyup', {key: ' '}));
                        } else if (frames % 2 === 1) {
                            window.dispatchEvent(new KeyboardEvent('keydown', {key: ' '}));
                        }
                        if (frames >= 30) resolve(peak);
                        else requestAnimationFrame(tick);
                    }
                    requestAnimationFrame(tick);
                })""")
            assert max_vy <= 9.0 + 0.05, f"air-mash vy={max_vy} (double jump?)"
            page.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', {key: ' '}))")

            assert not errors, f"pageerror: {errors}"
            assert not console_errors, f"console.error: {console_errors}"
            browser.close()
        print("FEEL OK " + json.dumps({"frames": frames, "max_vy": round(max_vy, 3)}))
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as e:
        print(f"FEEL FAIL: {e}", file=sys.stderr)
        raise SystemExit(1)
