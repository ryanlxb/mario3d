// Spec #39 A5 — runtime behaviour in a real browser: the four canonical clips
// still switch, a corrupt GLB degrades to the visible placeholder with a warn
// (never console.error) and the sim keeps advancing, and the page makes zero
// external requests.
//
// The spec's own "怎么验" points this criterion at the browser check, so this
// file drives the real Chromium check instead of mocking the loader. It needs
// `python3` + Playwright, matching the rest of the repo's browser tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT } from './glb_helpers.mjs';

const CHECK = path.join(ROOT, 'tests/unit/browser_character_check.py');
const TIMEOUT_MS = 180_000;

function runCheck(args = []) {
  return execFileSync('python3', [CHECK, ...args], { encoding: 'utf8', timeout: TIMEOUT_MS });
}

test('#39 A5: idle/run/jump/fall switch and the page makes zero external requests', () => {
  const out = runCheck();
  assert.match(out, /CHARACTER OK/, out);
});

test('#39 A5: corrupt GLB degrades without console.error and the sim keeps running', () => {
  const out = runCheck(['--fail-model']);
  assert.match(out, /CHARACTER OK/, out);
});
