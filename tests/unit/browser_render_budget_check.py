#!/usr/bin/env python3
"""ISS-04 / #66 browser gate for the spawn-scene render budget (ADR 0004).

Serves the repo over a local static HTTP server, opens index.html in headless
Chromium (1280x720, the ADR 0004 §5.2 measurement口径), waits for the glTF
character to reach `ready`, then drives one full jump + landing while sampling
`window.__MARIO3D__.metrics()` every animation frame. The gate is the window
peak, not a single frame:

    drawCalls <= 120
    triangles <= 60000

Measurement validity is part of the gate (ADR 0004 §5.2): the sampled window
must actually leave the ground and land again, otherwise the result is a
failure, not a silent pass.

Prints `RENDER BUDGET OK <json>` and exits 0 on success.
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

# ADR 0004 §5.1 V1 / V3 thresholds (spawn scene).
DRAW_BUDGET = 120
TRIANGLE_BUDGET = 60_000

# ~3 s of animation frames at 60 fps: enough to cover one complete jump and
# landing from the spawn point.
SAMPLE_FRAMES = 180
# Minimum vertical travel (world units) that proves the character left the
# ground; the spawn jump apex is ~1.5 units above the rest height.
MIN_JUMP_RISE = 0.1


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

    page_errors: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.goto(base + "/index.html", wait_until="load")
            page.wait_for_function(
                "window.__MARIO3D__ && window.__MARIO3D__.snapshot().stepCount > 0",
                timeout=20000)
            page.wait_for_function(
                "window.__MARIO3D__.view().character.assets.character === 'ready'",
                timeout=20000)

            # One full jump + landing, sampling the per-frame peak each rAF.
            sample = page.evaluate(
                """(frames) => new Promise((resolve) => {
                    const startSteps = window.__MARIO3D__.snapshot().stepCount;
                    const peak = { drawCalls: 0, triangles: 0 };
                    let n = 0;
                    let maxY = -Infinity;
                    let minY = Infinity;
                    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
                    function tick() {
                        const m = window.__MARIO3D__.metrics();
                        const s = window.__MARIO3D__.snapshot();
                        peak.drawCalls = Math.max(peak.drawCalls, m.drawCalls);
                        peak.triangles = Math.max(peak.triangles, m.triangles);
                        maxY = Math.max(maxY, s.player.y);
                        minY = Math.min(minY, s.player.y);
                        n += 1;
                        if (n === 5) {
                            window.dispatchEvent(
                                new KeyboardEvent('keyup', { key: ' ' }));
                        }
                        if (n >= frames) {
                            resolve({
                                peak, frames: n,
                                rose: maxY - minY,
                                grounded: s.grounded,
                                simulatedSteps: s.stepCount - startSteps,
                            });
                        } else {
                            requestAnimationFrame(tick);
                        }
                    }
                    requestAnimationFrame(tick);
                })""", SAMPLE_FRAMES)

            assert not page_errors, f"pageerror: {page_errors}"
            browser.close()
    finally:
        httpd.shutdown()

    peak_draw = sample["peak"]["drawCalls"]
    peak_tri = sample["peak"]["triangles"]

    # Measurement validity first: a window that never left the ground (or never
    # came back down) measures nothing, so it is a failure, not a pass.
    assert sample["rose"] >= MIN_JUMP_RISE, (
        f"jump window never left the ground (rise={sample['rose']})")
    assert sample["grounded"], "jump window did not land within the sample"

    assert peak_draw <= DRAW_BUDGET, (
        f"drawCalls peak {peak_draw} > {DRAW_BUDGET}")
    assert peak_tri <= TRIANGLE_BUDGET, (
        f"triangles peak {peak_tri} > {TRIANGLE_BUDGET}")

    print("RENDER BUDGET OK " + json.dumps({
        "drawCalls": peak_draw,
        "triangles": peak_tri,
        "drawBudget": DRAW_BUDGET,
        "triangleBudget": TRIANGLE_BUDGET,
        "frames": sample["frames"],
        "jumpRise": round(sample["rose"], 3),
        "grounded": sample["grounded"],
        "simulatedSteps": sample["simulatedSteps"],
        "character": "ready",
    }))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as e:
        print(f"RENDER BUDGET FAIL: {e}", file=sys.stderr)
        raise SystemExit(1)
