#!/usr/bin/env python3
"""Card #20 browser evidence: UI flow + audio, served once, one Chromium.

  UI-01  load -> phase title, overlay visible, simulation already running
  UI-02  keydown 'w' closes the title and moves the player within <= 2 rAF
         ('w' is screen-forward = world +x at the π/2 boot yaw; ADR 0003)
  UI-03  reaching the goal -> phase won, overlay visible, elapsed frozen
  UI-04  R after a win -> running / playing / elapsed reset / R never returns
         to the title layer
  UI-05  hud.coins / hud.health / hud.time track the snapshot exactly
  UI-06  health reaching zero -> phase gameover, overlay visible; R recovers
  A15    after the overlay is hidden, d / Space still reach the simulation

  AUD-01 jump / coin / hurt / won each start an audio source; no event, no sound
  AUD-02 the first keypress unlocks audio -> available && unlocked
  AUD-03 `m` mutes, survives a reload via sessionStorage, `m` unmutes
  AUD-04 an AudioContext that throws -> available=false, one console.warn,
         zero console.error / pageerror, and the game stays fully playable
  A8     no sound while the won / gameover clock is frozen
  A12    `m` still toggles (and does not throw) when audio is unavailable

A tiny level is injected so each branch is deterministic; every assertion reads
only the public `snapshot()` / `view()` surface. Kept as ONE browser launch so
the total number of concurrent headless Chromium processes is unchanged from the
pre-existing suite (the character test asserts on real frame latency).

Prints `CARD20 OK <json>` and exits 0 on success.
"""
from __future__ import annotations

import http.server
import json
import os
import socketserver
import sys
import threading
from pathlib import Path

# node --test runs this wrapper concurrently with the pre-existing browser
# checks. Several of those (character, and A13's failure path) assert on real
# animation-frame behaviour and are sensitive to CPU contention; launching yet
# another headless Chromium at the same moment starves them and turns them
# flaky. Wait for the other browser checks to finish, then run at low priority.
# This adds wall-clock only if the machine is saturated; on an idle machine it
# is a no-op. The 120 s cap keeps a stuck sibling from deadlocking this check.
OTHER_BROWSER_MARKERS = (
    'browser_camera_check.py',
    'browser_character_check.py',
    'browser-feel-check.py',
    'browser_check.py',
)


def _other_browser_running() -> bool:
    try:
        import subprocess
        out = subprocess.run(['ps', '-axo', 'command'], capture_output=True,
                             text=True, timeout=5).stdout
    except Exception:
        return False
    for line in out.splitlines():
        if 'browser_card20_check' in line:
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

# --- levels -----------------------------------------------------------------
# Goal next to spawn (win path); a stationary enemy between spawn and the goal
# (hurt path); one coin en route so a single walk triggers coin, hurt and won.
GOAL_LEVEL = {
    "id": "ui-goal",
    "spawn": {"x": 0, "y": 0.8, "z": 0},
    "goal": {"x": 4.2, "y": 0, "z": 0, "r": 1.2},
    "platforms": [{"x": 6, "y": -0.5, "z": 0, "w": 60, "h": 1, "d": 10}],
    "coins": [{"x": 1.5, "y": 1.3, "z": 0, "r": 0.8}],
    "enemies": [],
    "checkpoints": [],
}
DANGER_LEVEL = {
    "id": "ui-danger",
    "spawn": {"x": 0, "y": 0.8, "z": 0},
    "goal": {"x": 999, "y": 0, "z": 0, "r": 1},
    "platforms": [{"x": 0, "y": -0.5, "z": 0, "w": 40, "h": 1, "d": 10}],
    "coins": [],
    "checkpoints": [],
    "enemies": [
        {"id": "e", "from": {"x": 0, "y": 0.8, "z": 0}, "to": {"x": 0, "y": 0.8, "z": 0},
         "speed": 0, "half": {"x": 0.45, "y": 0.5, "z": 0.45}},
    ],
}
HURT_LEVEL = {
    "id": "audio-level",
    "spawn": {"x": 0, "y": 0.8, "z": 0},
    "goal": {"x": 6, "y": 0, "z": 0, "r": 1.2},
    "platforms": [{"x": 3, "y": -0.5, "z": 0, "w": 30, "h": 1, "d": 10}],
    "coins": [{"x": 1.5, "y": 1.3, "z": 0, "r": 0.8}],
    "enemies": [
        {"id": "e", "from": {"x": 4.0, "y": 0.8, "z": 0}, "to": {"x": 4.0, "y": 0.8, "z": 0},
         "speed": 0, "half": {"x": 0.45, "y": 0.5, "z": 0.45}},
    ],
    "checkpoints": [],
}

# The card-#20 UI/audio assertions never inspect pixels, so render as few of
# them as possible: a small viewport keeps this check cheap while the other
# browser tests (which assert on real frame latency) run alongside it.
VIEWPORT = {"width": 640, "height": 360}

COUNT_SCRIPT = """
window.__audioStarts = 0;
const _start = AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start = function (...args) {
  window.__audioStarts += 1;
  return _start.apply(this, args);
};
"""


# --- helpers ----------------------------------------------------------------
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, *args):
        pass


def inject_level(page, level: dict) -> None:
    page.add_init_script(
        "window.__CARD20_LEVEL__ = " + json.dumps(level) + ";\n"
        "const _f = window.fetch;\n"
        "window.fetch = (url, ...rest) => String(url).includes('level1.json')\n"
        "  ? Promise.resolve(new Response(JSON.stringify(window.__CARD20_LEVEL__),\n"
        "      {status: 200, headers: {'Content-Type': 'application/json'}}))\n"
        "  : _f(url, ...rest);\n"
    )


def boot(page, base):
    page.goto(base + "/index.html", wait_until="load")
    page.wait_for_function(
        "window.__MARIO3D__ && window.__MARIO3D__.snapshot().stepCount > 0",
        timeout=20000)


def collect_errors(page):
    errors, warns = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else
            warns.append(m.text) if m.type == "warning" else None)
    return errors, warns


def audio_state(page):
    return page.evaluate("window.__MARIO3D__.view().audio")


def starts(page):
    return page.evaluate("window.__audioStarts")


# --- UI flow ----------------------------------------------------------------
def check_flow(browser, base) -> dict:
    page = browser.new_page(viewport=VIEWPORT)
    errors, _ = collect_errors(page)
    inject_level(page, GOAL_LEVEL)
    boot(page, base)

    # UI-01: title overlay, but the simulation is already advancing.
    view = page.evaluate("window.__MARIO3D__.view()")
    assert view["ui"]["phase"] == "title", view["ui"]
    assert view["ui"]["overlayVisible"] is True, view["ui"]
    assert page.evaluate("window.__MARIO3D__.snapshot().state") == "running"
    s0 = page.evaluate("window.__MARIO3D__.snapshot()")
    page.wait_for_timeout(250)
    s1 = page.evaluate("window.__MARIO3D__.snapshot()")
    assert s1["stepCount"] > s0["stepCount"], (s0["stepCount"], s1["stepCount"])
    assert s1["elapsedMs"] > s0["elapsedMs"]
    assert page.evaluate("document.getElementById('overlay').hidden") is False

    # UI-02: the same input dismisses the title AND moves the player <= 2 rAF.
    frames = page.evaluate(
        """() => new Promise((resolve) => {
            const x0 = window.__MARIO3D__.snapshot().player.x;
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
            let n = 0;
            function tick() {
                n += 1;
                const x = window.__MARIO3D__.snapshot().player.x;
                if (x !== x0 || n >= 6) resolve(n);
                else requestAnimationFrame(tick);
            }
            requestAnimationFrame(tick);
        })""")
    assert frames <= 2, f"first x change after {frames} rAF"
    view = page.evaluate("window.__MARIO3D__.view()")
    assert view["ui"]["phase"] == "playing", view["ui"]
    assert view["ui"]["overlayVisible"] is False, view["ui"]
    assert page.evaluate("document.getElementById('overlay').hidden") is True

    # UI-05: hud values track the snapshot at every sample. Read view() and
    # snapshot() in one evaluate() so they describe the same rendered frame.
    def assert_hud_matches():
        pair = page.evaluate(
            "({view: window.__MARIO3D__.view(), snap: window.__MARIO3D__.snapshot()})")
        hud, snap = pair["view"]["hud"], pair["snap"]
        assert float(hud["coins"]) == snap["coins"], (hud, snap["coins"])
        assert float(hud["health"]) == snap["health"], (hud, snap["health"])
        assert abs(float(hud["time"][0:-1]) - snap["elapsedMs"] / 1000) <= 0.02, hud["time"]

    assert_hud_matches()

    # Keep walking right (no enemy on this level) into the coin and the goal.
    page.keyboard.down("w")
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().coins >= 1", timeout=10000)
    assert_hud_matches()

    # UI-03: reaching the goal shows the won overlay and freezes the clock.
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().state === 'won'", timeout=20000)
    view = page.evaluate("window.__MARIO3D__.view()")
    assert view["ui"]["phase"] == "won", view["ui"]
    assert view["ui"]["overlayVisible"] is True, view["ui"]
    assert_hud_matches()
    frozen = page.evaluate("window.__MARIO3D__.snapshot().elapsedMs")
    page.wait_for_timeout(300)
    assert page.evaluate("window.__MARIO3D__.snapshot().elapsedMs") == frozen
    page.wait_for_timeout(150)
    assert_hud_matches()

    # UI-04: R restarts into playing, NOT back to the title layer.
    page.keyboard.up("w")
    page.keyboard.press("r")
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().state === 'running'", timeout=5000)
    view = page.evaluate("window.__MARIO3D__.view()")
    assert view["ui"]["phase"] == "playing", view["ui"]
    assert view["ui"]["overlayVisible"] is False, view["ui"]
    snap = page.evaluate("window.__MARIO3D__.snapshot()")
    assert snap["elapsedMs"] < 500, snap["elapsedMs"]  # reset, not the old run
    assert snap["coins"] == 0
    assert snap["health"] == 3

    # A15: after the overlay is hidden, input still reaches the simulation.
    page.wait_for_timeout(150)
    start = page.evaluate("window.__MARIO3D__.snapshot().player.x")
    page.keyboard.down("w")
    page.wait_for_timeout(200)
    page.keyboard.up("w")
    assert page.evaluate("window.__MARIO3D__.snapshot().player.x") != start

    assert not errors, f"pageerror / console.error: {errors}"
    page.close()
    return {"frames": frames, "flow": snap["state"]}


def check_gameover(browser, base) -> dict:
    page = browser.new_page(viewport=VIEWPORT)
    errors, _ = collect_errors(page)
    inject_level(page, DANGER_LEVEL)
    boot(page, base)
    page.keyboard.press("p")  # any game input dismisses the title
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().state === 'gameover'", timeout=20000)
    view = page.evaluate("window.__MARIO3D__.view()")
    assert view["ui"]["phase"] == "gameover", view["ui"]
    assert view["ui"]["overlayVisible"] is True, view["ui"]
    assert page.evaluate("window.__MARIO3D__.snapshot().health") == 0
    page.keyboard.press("r")
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().state === 'running'", timeout=5000)
    assert page.evaluate("window.__MARIO3D__.view().ui.phase") == "playing"
    assert not errors, f"pageerror / console.error: {errors}"
    page.close()
    return {"gameover": "recovered"}


# --- audio ------------------------------------------------------------------
def check_audio(browser, base) -> dict:
    page = browser.new_page(viewport=VIEWPORT)
    errors, warns = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else
            warns.append(m.text) if m.type == "warning" else None)
    page.add_init_script(COUNT_SCRIPT)
    inject_level(page, HURT_LEVEL)
    boot(page, base)
    page.wait_for_timeout(300)

    # AUD-02: before any input nothing is unlocked and nothing has played. `m`
    # is audio-only and must not unlock.
    assert audio_state(page)["unlocked"] is False, audio_state(page)
    assert starts(page) == 0, starts(page)

    page.keyboard.down("w")
    page.wait_for_timeout(150)
    state = audio_state(page)
    assert state["available"] is True, state
    assert state["unlocked"] is True, state
    page.keyboard.up("w")

    # AUD-01: jump starts a source.
    before = starts(page)
    page.keyboard.down(" ")
    page.wait_for_timeout(120)
    page.keyboard.up(" ")
    page.wait_for_timeout(200)
    after_jump = starts(page)
    assert after_jump > before, ("jump", before, after_jump)

    # AUD-01: coin, then won (walk right into the coin and then the goal). The
    # enemy at x=4 is between them but the first pass only needs coin + won.
    page.keyboard.down("w")
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().coins >= 1", timeout=10000)
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().state === 'won'", timeout=20000)
    page.keyboard.up("w")
    page.wait_for_timeout(200)
    after_win = starts(page)
    assert after_win >= after_jump + 2, ("coin+won", after_jump, after_win)

    # A8: nothing fires while the sim is frozen.
    frozen = starts(page)
    page.keyboard.press(" ")
    page.keyboard.press("w")
    page.wait_for_timeout(200)
    assert starts(page) == frozen, ("frozen", frozen, starts(page))

    # AUD-01: hurt. Restart, walk into the enemy placed at x=4.
    page.keyboard.press("r")
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().state === 'running'", timeout=5000)
    page.wait_for_timeout(100)
    before_hurt = starts(page)
    page.keyboard.down("w")
    page.wait_for_function(
        "window.__MARIO3D__.snapshot().health < 3", timeout=10000)
    page.keyboard.up("w")
    page.wait_for_timeout(200)
    assert starts(page) > before_hurt, ("hurt", before_hurt, starts(page))

    # AUD-03: mute -> no new sources; survives reload; unmute again.
    page.keyboard.press("m")
    assert audio_state(page)["muted"] is True
    muted_at = starts(page)
    page.keyboard.press(" ")
    page.keyboard.down("w")
    page.wait_for_timeout(200)
    page.keyboard.up("w")
    assert starts(page) == muted_at, ("muted", muted_at, starts(page))

    page.wait_for_timeout(150)
    page.reload(wait_until="load")
    boot(page, base)
    page.wait_for_timeout(200)
    assert audio_state(page)["muted"] is True, "mute did not survive reload"
    page.keyboard.press("m")
    assert audio_state(page)["muted"] is False

    # IN-04 / A10: storage holds exactly one boolean key; `m` never entered it.
    keys = page.evaluate(
        "Object.keys(sessionStorage).filter((k) => k.includes('mario3d'))")
    assert len(keys) == 1, keys
    value = page.evaluate("sessionStorage.getItem(%s)" % json.dumps(keys[0]))
    assert value in ("true", "false"), value

    assert not errors, f"pageerror / console.error: {errors}"
    page.close()
    return {"after_jump": after_jump, "after_win": after_win}


def check_unavailable(browser, base) -> dict:
    page = browser.new_page(viewport=VIEWPORT)
    errors, warns = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else
            warns.append(m.text) if m.type == "warning" else None)
    page.add_init_script(
        "window.AudioContext = function () { throw new Error('no audio device'); };\n"
        "window.webkitAudioContext = window.AudioContext;\n")
    inject_level(page, HURT_LEVEL)
    boot(page, base)
    page.wait_for_timeout(200)

    # AUD-04: available=false, a warning was printed, no error.
    state = audio_state(page)
    assert state["available"] is False, state
    assert any("[audio]" in w for w in warns), warns
    assert not errors, f"pageerror / console.error: {errors}"

    # A11: the game keeps running and input still drives the player.
    s0 = page.evaluate("window.__MARIO3D__.snapshot()")
    page.keyboard.down("w")
    page.wait_for_timeout(400)
    page.keyboard.up("w")
    s1 = page.evaluate("window.__MARIO3D__.snapshot()")
    assert s1["stepCount"] > s0["stepCount"]
    assert s1["player"]["x"] != s0["player"]["x"]

    # A12: `m` toggles and does not throw; the UI flow is unaffected.
    page.keyboard.press("m")
    assert audio_state(page)["muted"] is True
    page.keyboard.press("m")
    page.keyboard.press("w")
    assert page.evaluate("window.__MARIO3D__.view().ui.phase") == "playing"
    assert not errors, f"pageerror / console.error: {errors}"
    page.close()
    return {"unavailable": state["available"]}


def main() -> int:
    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            result = check_flow(browser, base)
            result.update(check_gameover(browser, base))
            result.update(check_audio(browser, base))
            result.update(check_unavailable(browser, base))
            browser.close()
        print("CARD20 OK " + json.dumps(result, ensure_ascii=False))
        return 0
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as exc:
        print(f"CARD20 FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)
