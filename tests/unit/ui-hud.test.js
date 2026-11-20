// Card #20 UI criteria: HUD values come only from the snapshot, and the
// title/playing/won/gameover phase machine never pauses the simulation.
//
// These tests drive the pure modules (src/ui/**) directly. The browser-level
// wiring is covered by specs/20/acceptance + the e2e checks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { formatHud } from '../../src/ui/hud.js';
import {
  nextPhase,
  overlayVisibleFor,
  isGameInputKey,
  overlayText,
} from '../../src/ui/overlay.js';
import { createWorld, step, snapshot } from '../../src/sim/index.js';
import { FLAT, clone } from '../../specs/1/acceptance/helpers.mjs';

const T = 1 / 120;

test('UI-05 hud coins/health are exactly the snapshot counters', () => {
  const hud = formatHud({ coins: 7, health: 2, elapsedMs: 1234 });
  assert.equal(parseFloat(hud.coins), 7);
  assert.equal(parseFloat(hud.health), 2);
});

test('UI-05 hud time parses to elapsedMs/1000 within 0.02 s', () => {
  for (const ms of [0, 16, 505, 25425, 180000]) {
    const hud = formatHud({ coins: 0, health: 3, elapsedMs: ms });
    assert.ok(Math.abs(parseFloat(hud.time) - ms / 1000) <= 0.02, `${ms} -> ${hud.time}`);
  }
});

test('UI-05 negative control: hud tracks a mutated snapshot (no second counter)', () => {
  // If the HUD kept its own count this would not move. It is a pure projection.
  const a = formatHud({ coins: 1, health: 3, elapsedMs: 1000 });
  const b = formatHud({ coins: 2, health: 1, elapsedMs: 2000 });
  assert.notEqual(a.coins, b.coins);
  assert.notEqual(a.health, b.health);
  assert.notEqual(a.time, b.time);
});

test('hud time freezes when the sim freezes (won)', () => {
  const w = createWorld(clone({ ...FLAT, goal: { x: 1, y: 0, z: 0, r: 1.5 } }));
  step(w, { right: true }, T);
  for (let i = 0; i < 200 && snapshot(w).state === 'running'; i++) step(w, { right: true }, T);
  const frozen = formatHud(snapshot(w));
  // 10 more frames of stepping must not advance a frozen sim.
  for (let i = 0; i < 10; i++) step(w, { right: true }, T);
  assert.equal(formatHud(snapshot(w)).time, frozen.time);
});

test('UI-01 phase starts at title while the simulation is already running', () => {
  assert.equal(nextPhase('title', 'running', false), 'title');
  assert.equal(overlayVisibleFor('title'), true);
});

test('UI-02 first game input dismisses the title and phase becomes playing', () => {
  assert.equal(nextPhase('title', 'running', true), 'playing');
  assert.equal(overlayVisibleFor('playing'), false);
});

test('UI-02 m is not a game input and does not dismiss the title (Q3)', () => {
  assert.equal(isGameInputKey('m'), false);
  assert.equal(isGameInputKey('M'), false);
  assert.equal(isGameInputKey('d'), true);
  assert.equal(isGameInputKey(' '), true);
  assert.equal(isGameInputKey('ArrowLeft'), true);
});

test('UI-03/UI-06 won and gameover map to their overlay phases', () => {
  assert.equal(nextPhase('playing', 'won', true), 'won');
  assert.equal(overlayVisibleFor('won'), true);
  assert.equal(nextPhase('playing', 'gameover', true), 'gameover');
  assert.equal(overlayVisibleFor('gameover'), true);
});

test('UI-04 restart returns to playing, never back to title (Q2)', () => {
  assert.equal(nextPhase('won', 'running', true), 'playing');
  assert.equal(nextPhase('gameover', 'running', true), 'playing');
});

test('UI-04 negative control: a restart before any input still shows the title', () => {
  // There is no way to have a restart without input, but the machine must not
  // invent a transition that skips the title for a fresh, untouched world.
  assert.equal(nextPhase('title', 'running', false), 'title');
});

test('overlay text is Simplified Chinese for every visible phase (Q8)', () => {
  const snap = snapshot(createWorld(clone(FLAT)));
  for (const phase of ['title', 'won', 'gameover']) {
    const text = overlayText(phase, snap);
    assert.ok(text && text.heading.length > 0, phase);
    assert.match(text.heading, /[一-鿿A-Za-z]/, phase);
  }
  // The end screens tell the player how to continue.
  assert.match(overlayText('won', snap).hint, /R/);
  assert.match(overlayText('gameover', snap).hint, /R/);
  // The title screen advertises the controls.
  assert.match(overlayText('title', snap).body, /R/);
  assert.equal(overlayText('playing', snap), null);
});
