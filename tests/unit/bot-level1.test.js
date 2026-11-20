// Card #18 A2 / A3: the deterministic bot reaches the goal inside 180 s of
// simulated time and never lets checkpointIndex regress.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createWorld, step, snapshot } from '../../src/sim/index.js';
import { createBot, botInput } from './bot-level1.bot.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LEVEL = JSON.parse(
  readFileSync(path.resolve(here, '../../assets/levels/level1.json'), 'utf8'),
);
const T = 1 / 120;
const MAX_TICKS = 180 * 120;
const clone = (o) => structuredClone(o);

// Runs the bot and reports the run. Fixed tick = 1/120 s; no wall clock.
export function runBot(level = LEVEL, maxTicks = MAX_TICKS) {
  const world = createWorld(clone(level));
  const bot = createBot(world.level);
  const samples = [];
  let previousCheckpoint = -1;
  let regressed = false;

  for (let tick = 0; tick < maxTicks; tick++) {
    const s = snapshot(world);
    if (s.checkpointIndex < previousCheckpoint) regressed = true;
    previousCheckpoint = Math.max(previousCheckpoint, s.checkpointIndex);
    samples.push({ tick, checkpointIndex: s.checkpointIndex, x: s.player.x });
    if (s.state === 'won' || s.state === 'gameover') break;
    step(world, botInput(bot, s, world.level), T);
  }

  const end = snapshot(world);
  return {
    state: end.state,
    elapsedMs: end.elapsedMs,
    coins: end.coins,
    respawns: end.respawns,
    checkpointIndex: end.checkpointIndex,
    health: end.health,
    regressed,
    samples,
  };
}

test('A2 the bot wins level1 within 180 s of simulated time', () => {
  const run = runBot();
  console.log('bot-level1 run ' + JSON.stringify({
    state: run.state,
    elapsedMs: run.elapsedMs,
    coins: run.coins,
    respawns: run.respawns,
    health: run.health,
  }));
  assert.equal(run.state, 'won', `state=${run.state} x=${run.samples.at(-1)?.x}`);
  assert.ok(run.elapsedMs <= 180000, `elapsedMs=${run.elapsedMs}`);
});

test('A3 the bot never regresses checkpointIndex and ends on CP3', () => {
  const run = runBot();
  assert.equal(run.regressed, false, 'checkpointIndex went down mid-run');
  assert.equal(run.state, 'won');
  assert.equal(run.checkpointIndex, 2);
  for (let i = 1; i < run.samples.length; i++) {
    assert.ok(run.samples[i].checkpointIndex >= run.samples[i - 1].checkpointIndex);
  }
});

test('A2 the bot is deterministic (two runs agree tick for tick)', () => {
  const a = runBot();
  const b = runBot();
  assert.deepEqual(a.samples, b.samples);
  assert.equal(a.elapsedMs, b.elapsedMs);
});

test('A2 negative control: a 5 m P08->P09 gap makes the bot miss', () => {
  const broken = clone(LEVEL);
  broken.platforms.find((p) => p.x === 58.5).x = 61;
  const run = runBot(broken);
  assert.notEqual(run.state, 'won', 'the bot should not clear a 5 m gap');
});
