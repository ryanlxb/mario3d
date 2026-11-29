#!/usr/bin/env python3
"""A4：placeholder 阶段残影可用且不产生 console.error。

由 a4_browser_placeholder.test.js 调用；打印 `TRAIL OK` 表示通过。

判据（specs/44/spec.md A4 / S4，以及目标 3、4）：
  1. view().effects.trail 可读，含布尔 active 与数字 count
  2. 跳跃期间残影数量 > 0（由真实页面 main.js/scene.js 接线，而非只在单测里）
  3. glTF 就绪（ready）与加载失败降级为 placeholder（error）两个阶段都可用
  4. 全程不产生 console.error / pageerror
"""
from __future__ import annotations

import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

# 草案目录 docs/reports/44-acceptance-draft/ 与本脚本冻结后的 specs/44/acceptance/
# 深度相同（parents[3] 都是仓库根），promote 后无需改这一行。
ROOT = Path(__file__).resolve().parents[3]


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def collect(page):
    console: list[tuple[str, str]] = []
    page_errors: list[str] = []
    page.on("console", lambda m: console.append((m.type, m.text)))
    page.on("pageerror", lambda e: page_errors.append(str(e)))
    return console, page_errors


def read_trail_shape(page, label):
    shape = page.evaluate(
        "() => { const v = window.__MARIO3D__ && window.__MARIO3D__.view();"
        " const t = v && v.effects && v.effects.trail;"
        " return t ? { hasActive: typeof t.active === 'boolean',"
        " hasCount: typeof t.count === 'number' } : null; }"
    )
    assert shape is not None, f"{label}: view().effects.trail 不存在或不可读"
    assert shape["hasActive"], f"{label}: effects.trail.active 不是布尔"
    assert shape["hasCount"], f"{label}: effects.trail.count 不是数字"


def observe_jump(page, label):
    """点按跳一次，采样 effects.trail，返回观察到的最多残影数。"""
    read_trail_shape(page, label)
    page.keyboard.press(" ")
    max_count = 0
    saw_active = False
    # 150 * 8ms = 1.2s：覆盖一次点按跳跃的上升、下落与落地后 300ms 清除。
    for _ in range(150):
        state = page.evaluate(
            "() => { const t = window.__MARIO3D__.view().effects.trail;"
            " return { active: !!t.active, count: Number(t.count) || 0 }; }"
        )
        saw_active = saw_active or state["active"]
        max_count = max(max_count, state["count"])
        page.wait_for_timeout(8)
    assert saw_active, f"{label}: 跳跃期间 effects.trail.active 从未为真"
    assert max_count >= 1, f"{label}: 跳跃期间残影数量从未 > 0"
    return max_count


def wait_status(page, status, timeout=20000):
    page.wait_for_function(
        "s => window.__MARIO3D__"
        " && window.__MARIO3D__.view().character.assets.character === s",
        arg=status,
        timeout=timeout,
    )


def run_ready(p, base):
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    console, page_errors = collect(page)
    page.goto(base + "/index.html", wait_until="load")
    wait_status(page, "ready")
    max_count = observe_jump(page, "ready")
    errors = [text for (kind, text) in console if kind == "error"]
    assert not errors, f"ready: console.error: {errors}"
    assert not page_errors, f"ready: pageerror: {page_errors}"
    browser.close()
    return max_count


def run_placeholder(p, base):
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    console, page_errors = collect(page)
    # 用 HTTP 200 + 垃圾体让失败发生在 loader 内部，避免浏览器把 404 打成
    # JS 无法抑制的资源 console.error（与 tests/unit/browser_character_check.py
    # 的 --fail-model 同法）。角色保持在 placeholder 形态。
    page.route(
        "**/assets/models/scout.glb",
        lambda route: route.fulfill(
            status=200,
            body=b"glTF-garbage-not-a-real-glb",
            content_type="model/gltf-binary",
        ),
    )
    page.goto(base + "/index.html", wait_until="load")
    wait_status(page, "error")
    assert page.evaluate("window.__MARIO3D__.view().character.visible") is True, \
        "placeholder 降级时角色应可见"
    max_count = observe_jump(page, "placeholder")
    warns = [text for (kind, text) in console if kind == "warning"]
    errors = [text for (kind, text) in console if kind == "error"]
    assert warns, "模型加载失败应留下一次 console.warn（不是静默失败）"
    assert not errors, f"placeholder: console.error: {errors}"
    assert not page_errors, f"placeholder: pageerror: {page_errors}"
    browser.close()
    return max_count


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            ready_max = run_ready(p, base)
            placeholder_max = run_placeholder(p, base)
        print(
            "TRAIL OK "
            + json.dumps(
                {"ready": ready_max, "placeholder": placeholder_max},
                ensure_ascii=False,
            )
        )
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as exc:
        print(f"TRAIL FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)
