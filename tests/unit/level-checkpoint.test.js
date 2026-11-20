// Card #18 A4 / A5 / A6 / A7 / A9: checkpoints, respawn target, hurt, ordering,
// and "entities survive a respawn but not a restart".

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorld,
  step,
  snapshot,
  drainEvents,
} from '../../src/sim/index.js';
import { createBot, botInput } from './bot-level1.bot.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const LEVEL = JSON.parse(
  readFileSync(path.resolve(here, '../../assets/levels/level1.json'), 'utf8'),
);
const clone = (o) => structuredClone(o);

const CP2 = LEVEL.checkpoints[1]; // { x: 65, y: 2.4, z: 4.5, r: 1.2 }
const CP2_RESPAWN = { x: CP2.x, y: CP2.y + 0.8, z: CP2.z };

function fallAndRespawn(world) {
  world.player.y = -11;
  world.player.vy = -30;
  let seen = false;
  for (let i = 0; i < 120 * 2; i++) {
    step(world, {}, 1 / 120);
    if (snapshot(world).state === 'respawning') seen = true;
    if (seen && snapshot(world).state === 'running') break;
  }
}

// --- A4: fall after activating CP2 lands exactly on CP2 --------------------
test('A4 a fall after CP2 respawns at CP2 with velocities zeroed', () => {
  const w = createWorld(clone(LEVEL));
  // Activate CP1 then CP2 the way a player would: walk the checkpoint volumes.
  w.player.x = CP2.x;
  w.player.y = CP2.y + 0.8;
  w.player.z = CP2.z;
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).checkpointIndex, 1);
  const coinsBefore = snapshot(w).coins;

  w.player.x = 80; // out over the void
  w.player.y = -11;
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).state, 'respawning');
  for (let i = 0; i < 60; i++) step(w, {}, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.state, 'running');
  assert.ok(Math.abs(s.player.x - CP2_RESPAWN.x) <= 0.001, `x=${s.player.x}`);
  assert.ok(Math.abs(s.player.y - CP2_RESPAWN.y) <= 0.001, `y=${s.player.y}`);
  assert.ok(Math.abs(s.player.z - CP2_RESPAWN.z) <= 0.001, `z=${s.player.z}`);
  assert.deepEqual(
    [s.player.vx, s.player.vy, s.player.vz], [0, 0, 0],
  );
  assert.equal(s.respawns, 1);
  assert.equal(s.coins, coinsBefore);
});

test('A4 negative control: with no checkpoint the fall goes to spawn', () => {
  const w = createWorld(clone(LEVEL));
  fallAndRespawn(w);
  const s = snapshot(w);
  assert.equal(s.checkpointIndex, -1);
  assert.ok(Math.abs(s.player.x - LEVEL.spawn.x) <= 1e-6);
  assert.ok(Math.abs(s.player.y - LEVEL.spawn.y) <= 1e-6);
  assert.ok(Math.abs(s.player.z - LEVEL.spawn.z) <= 1e-6);
});

// --- A5: never-activated fall is exactly v1 semantics ----------------------
test('A5 unactivated checkpoint keeps the v1 spawn-respawn semantics', () => {
  const w = createWorld(clone(LEVEL));
  // Walk near CP1 without entering its radius.
  w.player.x = LEVEL.checkpoints[0].x - 4;
  w.player.y = LEVEL.checkpoints[0].y + 0.8;
  w.player.z = LEVEL.checkpoints[0].z;
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).checkpointIndex, -1);
  fallAndRespawn(w);
  const s = snapshot(w);
  assert.equal(s.state, 'running');
  assert.equal(s.respawns, 1);
  assert.ok(Math.abs(s.player.x - LEVEL.spawn.x) <= 1e-6);
});

// --- A6: hurt sends the player to the checkpoint, keeps running ----------
test('A6 a hit costs 1 health, grants invulnerability, and returns to CP', () => {
  const w = createWorld(clone(LEVEL));
  // Activate CP3 (index 2) by standing in it.
  const cp = LEVEL.checkpoints[2];
  w.player.x = cp.x;
  w.player.y = cp.y + 0.8;
  w.player.z = cp.z;
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).checkpointIndex, 2);

  // Drop onto E1's patrol box with no downward stomp speed (side contact).
  const enemy = LEVEL.enemies[0];
  w.player.x = enemy.from.x;
  w.player.y = enemy.from.y + 0.1;
  w.player.z = enemy.from.z;
  w.player.vy = 0;
  step(w, {}, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.health, 2);
  assert.ok(s.invulnerableMs > 1400, `invulnerableMs=${s.invulnerableMs}`);
  assert.equal(s.state, 'running');
  assert.ok(Math.abs(s.player.x - cp.x) <= 0.001);
  assert.ok(Math.abs(s.player.y - (cp.y + 0.8)) <= 0.001);
  assert.ok(Math.abs(s.player.z - cp.z) <= 0.001);
  assert.ok(drainEvents(w).some((e) => e.type === 'hurt' && e.health === 2));
});

test('A6 without a checkpoint a hit returns to spawn', () => {
  const w = createWorld(clone(LEVEL));
  const enemy = LEVEL.enemies[0];
  w.player.x = enemy.from.x;
  w.player.y = enemy.from.y + 0.1;
  w.player.z = enemy.from.z;
  w.player.vy = 0;
  step(w, {}, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.checkpointIndex, -1);
  assert.equal(s.health, 2);
  assert.ok(Math.abs(s.player.x - LEVEL.spawn.x) <= 1e-6);
});

test('A6 invulnerability prevents a second hit in the same window', () => {
  const w = createWorld(clone(LEVEL));
  const enemy = LEVEL.enemies[0];
  const hitAtIndex = () => {
    w.player.x = enemy.from.x;
    w.player.y = enemy.from.y + 0.1;
    w.player.z = enemy.from.z;
    w.player.vy = 0;
  };
  hitAtIndex();
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).health, 2);
  hitAtIndex();
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).health, 2);
});

// --- A7: ordering + monotonicity + one event per first activation --------
test('A7 checkpoints activate in order, never regress, and emit once', () => {
  const w = createWorld(clone(LEVEL));
  const checkpoints = LEVEL.checkpoints;

  // Visit CP1 then CP2 (backwards through CP1 first is harmless).
  const visit = (i) => {
    const cp = checkpoints[i];
    w.player.x = cp.x;
    w.player.y = cp.y + 0.8;
    w.player.z = cp.z;
    step(w, {}, 1 / 120);
  };
  visit(0);
  assert.equal(snapshot(w).checkpointIndex, 0);
  visit(1);
  assert.equal(snapshot(w).checkpointIndex, 1);
  visit(0); // re-run CP1 must not lower the index
  assert.equal(snapshot(w).checkpointIndex, 1);
  visit(2); // skipping is allowed: max(current, index)
  assert.equal(snapshot(w).checkpointIndex, 2);
  visit(2); // repeat visit must not emit again

  const events = drainEvents(w).filter((e) => e.type === 'checkpoint');
  assert.deepEqual(events.map((e) => e.index), [0, 1, 2]);
});

test('A7 negative control: index is monotonic and clamped to -1..2', () => {
  const w = createWorld(clone(LEVEL));
  let previous = snapshot(w).checkpointIndex;
  let visited = 0;
  for (let i = 0; i < 120 * 60; i++) {
    step(w, { right: i % 7 !== 0, jump: i % 40 < 10 }, 1 / 120);
    const now = snapshot(w).checkpointIndex;
    assert.ok(now >= previous, `regressed ${previous} -> ${now}`);
    previous = now;
    if (now > visited) visited = now;
  }
  assert.ok(previous >= -1 && previous <= 2);
});

// --- A9: coins and enemies survive a respawn, restart restores them ------
test('A9 coins/stomped enemies persist across respawn; restart restores all', () => {
  const w = createWorld(clone(LEVEL));

  // Collect the first coin and stomp the first enemy.
  const coin = LEVEL.coins[0];
  w.player.x = coin.x;
  w.player.y = coin.y;
  w.player.z = coin.z;
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).coins, 1);

  const enemy = LEVEL.enemies[0];
  w.player.x = enemy.from.x;
  // Feet above the enemy centre and falling: the contract §5.3 stomp shape.
  w.player.y = enemy.from.y + 0.9;
  w.player.z = enemy.from.z;
  w.player.vy = -1;
  step(w, {}, 1 / 120);
  assert.ok(drainEvents(w).some((e) => e.type === 'stomp'));
  assert.equal(w.enemies[0].alive, false);

  // Fall, respawn, walk back onto the coin: it must stay collected.
  fallAndRespawn(w);
  w.player.x = coin.x;
  w.player.y = coin.y;
  w.player.z = coin.z;
  step(w, {}, 1 / 120);
  assert.equal(snapshot(w).coins, 1, 'a respawn must not restore coins');
  assert.equal(w.enemies[0].alive, false, 'a respawn must not revive enemies');

  // Restart restores everything.
  step(w, { restart: true }, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.coins, 0);
  assert.equal(s.state, 'running');
  assert.ok(w.enemies.every((e) => e.alive));
  assert.ok(w.coins.every((c) => !c.collected));
});

// --- End state: goal reached + frozen clock ------------------------------
test('goal.reached flips true and time freezes after winning', () => {
  const w = createWorld(clone(LEVEL));
  const goal = LEVEL.goal;
  w.player.x = goal.x;
  w.player.y = goal.y + 0.8;
  w.player.z = goal.z;
  step(w, {}, 1 / 120);
  const s = snapshot(w);
  assert.equal(s.state, 'won');
  assert.equal(s.goal.reached, true);
  const frozen = s.elapsedMs;
  for (let i = 0; i < 10; i++) step(w, { right: true }, 1 / 120);
  assert.equal(snapshot(w).elapsedMs, frozen);
  assert.deepEqual(drainEvents(w).filter((e) => e.type === 'won').length, 1);
});
