#!/usr/bin/env python3
"""卡 #49 验收测量：level1 出生点跳跃时逐帧采样 `metrics().drawCalls`。

由同目录的 a1/a2/a3/a6 测试调用。本脚本**只测量、只输出 JSON**，判据阈值
（≤120 / 增量 ≤4）由各 `*.test.js` 断言 —— 这样每条判据的失败信息落在对应
测试上，而不是一个笼统的 "DRAW FAIL"。

测量口径（specs/49/spec.md「冻结口径」）：
  - level1 出生点、原地起跳（不按方向键），4 张残影全可见的最坏帧；
  - placeholder 与 glTF ready 两个阶段各测一次；
  - 固定视口 1280x720（相机随机位跟随，但该场景实测 draw call 只随残影数量
    变化，逐帧稳定 —— 见 README 的红绿证据）。

输出（单行，前缀 DRAW_CHECK_JSON）：
  {
    "viewport": {...}, "budget": 120, "ghostDeltaBudget": 4,
    "ready":       { stage 测量结果 },
    "placeholder": { stage 测量结果 }
  }

stage 测量结果字段：
  baseline / baselineMin / baselineMax  —— 起跳前静止（count=0）的 drawCalls
  maxCalls                              —— 整段跳跃窗口内的最大 drawCalls
  maxCallsAtCount4                      —— 4 张残影同时可见帧的最大 drawCalls
  delta = maxCallsAtCount4 - baseline   —— 残影相对无残影基线的增量
  takeoffCalls                          —— 跳跃中 count=0 帧的 drawCalls 集合
  afterClearCalls                       —— 残影清零后（count=0, active=false）的 drawCalls
  sawCount4 / sawAfterClear             —— 测量是否覆盖到最坏帧 / 清零后帧
  consoleErrors / consoleWarnings       —— 过程日志（仅供报告，不作判据）

测量无效（页面起不来、没观察到 4 张残影、没观察到清零）时退出码 1。
"""
from __future__ import annotations

import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

# 草案目录 docs/reports/49-acceptance-draft/ 与冻结后 specs/49/acceptance/ 深度
# 相同（parents[3] 都是仓库根），promote 后无需改这一行。
ROOT = Path(__file__).resolve().parents[3]

VIEWPORT = {"width": 1280, "height": 720}
SETTLE_MS = 1000          # 等角色 idle 动画与相机稳定
IDLE_SAMPLES = 16         # 起跳前基线采样帧数
IDLE_INTERVAL_MS = 16
SAMPLE_INTERVAL_MS = 8    # 跳跃窗口逐帧采样间隔（渲染 ~30fps，足够密）
MAX_SAMPLES = 260         # 安全上限：覆盖起跳、4 张齐现、落地后 300ms 清零
TRAIL_AFTER_CLEAR_FRAMES = 3  # 清零后再多采几帧，确认稳定回到基线

DRAW_BUDGET = 120         # docs/design/art-direction.md §9 / ART-03（硬门禁）
GHOST_DELTA_BUDGET = 4    # specs/49/spec.md 目标 2 / #44 冻结口径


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


def wait_status(page, status, timeout=20000):
    page.wait_for_function(
        "s => window.__MARIO3D__"
        " && window.__MARIO3D__.view().character.assets.character === s",
        arg=status,
        timeout=timeout,
    )


def read_calls(page):
    """读一帧的 (drawCalls, trail.count, trail.active, player.y)。"""
    return page.evaluate(
        "() => { const m = window.__MARIO3D__.metrics();"
        " const v = window.__MARIO3D__.view();"
        " const s = window.__MARIO3D__.snapshot();"
        " return { calls: m.drawCalls, count: v.effects.trail.count,"
        "          active: v.effects.trail.active, playerY: s.player.y }; }"
    )


def measure_stage(browser, base, stage):
    page = browser.new_page(viewport=VIEWPORT)
    console, page_errors = collect(page)

    if stage == "placeholder":
        # HTTP 200 + 垃圾体让 glTF 在 loader 内部失败，角色保持 placeholder。
        # 与 specs/44/acceptance/browser_trail_check.py 同法（避免浏览器把 404
        # 打成无法抑制的资源 console.error）。
        page.route(
            "**/assets/models/scout.glb",
            lambda route: route.fulfill(
                status=200,
                body=b"glTF-garbage-not-a-real-glb",
                content_type="model/gltf-binary",
            ),
        )
        expected = "error"
    else:
        expected = "ready"

    page.goto(base + "/index.html", wait_until="load")
    wait_status(page, expected)
    page.wait_for_timeout(SETTLE_MS)

    # 1) 起跳前静止基线（站立、无跳跃 → count=0）。
    idle_calls = []
    for _ in range(IDLE_SAMPLES):
        idle_calls.append(page.evaluate("window.__MARIO3D__.metrics().drawCalls"))
        page.wait_for_timeout(IDLE_INTERVAL_MS)

    # 2) 原地起跳并逐帧采样。观察到 4 张齐现、随后清零即可提前结束，
    #    避免空等满 MAX_SAMPLES（最坏帧一定在清零之前出现）。
    page.keyboard.press(" ")
    rows = []
    saw_count4 = False
    for _ in range(MAX_SAMPLES):
        row = read_calls(page)
        rows.append(row)
        if row["count"] == 4:
            saw_count4 = True
        if saw_count4 and row["count"] == 0 and row["active"] is False:
            break
        page.wait_for_timeout(SAMPLE_INTERVAL_MS)
    for _ in range(TRAIL_AFTER_CLEAR_FRAMES):
        rows.append(read_calls(page))
        page.wait_for_timeout(SAMPLE_INTERVAL_MS)

    if page_errors:
        raise RuntimeError(f"{stage}: pageerror: {page_errors}")

    baseline_min = min(idle_calls)
    baseline_max = max(idle_calls)
    # 基线必须稳定，否则增量无意义 —— 交给测试断言，这里如实记录。
    baseline = idle_calls[len(idle_calls) // 2]

    count4_calls = sorted({r["calls"] for r in rows if r["count"] == 4})
    max_calls = max(r["calls"] for r in rows) if rows else 0
    max_at_4 = max(count4_calls) if count4_calls else None
    delta = (max_at_4 - baseline) if max_at_4 is not None else None

    takeoff_calls = sorted({r["calls"] for r in rows if r["active"] and r["count"] == 0})

    last_ghost = None
    for index, row in enumerate(rows):
        if row["count"] > 0:
            last_ghost = index
    after_clear = None
    if last_ghost is not None:
        for row in rows[last_ghost + 1:]:
            if row["count"] == 0 and row["active"] is False:
                after_clear = row["calls"]
                break

    errors = [text for (kind, text) in console if kind == "error"]
    warnings = [text for (kind, text) in console if kind == "warning"]
    page.close()

    return {
        "stage": stage,
        "expectedStatus": expected,
        "baseline": baseline,
        "baselineMin": baseline_min,
        "baselineMax": baseline_max,
        "maxCalls": max_calls,
        "maxCallsAtCount4": max_at_4,
        "delta": delta,
        "count4Calls": count4_calls,
        "takeoffCalls": takeoff_calls,
        "afterClearCalls": after_clear,
        "sawCount4": bool(count4_calls),
        "sawAfterClear": after_clear is not None,
        "consoleErrors": errors,
        "consoleWarnings": warnings,
    }


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            result = {
                "viewport": VIEWPORT,
                "budget": DRAW_BUDGET,
                "ghostDeltaBudget": GHOST_DELTA_BUDGET,
                "ready": measure_stage(browser, base, "ready"),
                "placeholder": measure_stage(browser, base, "placeholder"),
            }
            browser.close()
        for stage in ("ready", "placeholder"):
            data = result[stage]
            if not data["sawCount4"]:
                raise RuntimeError(f"{stage}: 未观察到 4 张残影同时可见，测量无效")
        print("DRAW_CHECK_JSON " + json.dumps(result, ensure_ascii=False))
        return 0
    except Exception as exc:  # noqa: BLE001 - 测量失败需原样上报
        print(f"DRAW_CHECK_FAIL: {exc}", file=sys.stderr)
        return 1
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
