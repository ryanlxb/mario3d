// Card #20 browser evidence: title/win/gameover overlay flow, HUD <-> snapshot
// parity, and event-driven audio (unlock / mute persistence / no-audio
// degradation), all in a single Chromium.
//
// One wrapper (not two) keeps the number of concurrently-launched headless
// Chromium processes unchanged from the pre-existing suite; the character
// browser test asserts on frame latency and is sensitive to extra CPU load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('卡 #20 浏览器：覆盖层流程、HUD 快照一致、事件驱动音效与降级', () => {
  const out = execFileSync('python3', [path.join(here, 'browser_card20_check.py')], {
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.match(out, /CARD20 OK/);
});
