import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, snapshot } from '../../../src/sim/index.js';
import { FLAT, clone, finiteSnapshot } from './helpers.mjs';

test('A5 左右抵消、空中跳跃无效、状态量有限', () => {
  const w = createWorld(clone(FLAT));
  for (let i = 0; i < 120; i++) step(w, { left: true, right: true }, 1 / 120);
  assert.ok(Math.abs(snapshot(w).player.x - FLAT.spawn.x) <= 0.01);
  assert.ok(finiteSnapshot(snapshot(w)));

  const w2 = createWorld(clone(FLAT));
  w2.player.y = 5; w2.player.vy = 0;
  step(w2, { jump: true }, 1 / 120);
  assert.ok(snapshot(w2).player.vy <= 0.01, '空中按键不得产生向上速度');
});

test('A5b 144Hz 单帧跳跃不丢：零固定步的帧也要缓冲', () => {
  const w = createWorld(clone(FLAT));
  for (let i = 0; i < 12; i++) step(w, {}, 1 / 120);
  w.accumulator = 0;
  step(w, { jump: true }, 1 / 144);   // < 1/120，不会跑固定步
  step(w, {}, 1 / 120);               // 下一帧应消费缓冲并起跳
  const s = snapshot(w);
  assert.ok(s.player.vy > 0 || s.player.y > FLAT.spawn.y + 0.01, JSON.stringify(s.player));
});

test('A5c W/S 前后移动生效', () => {
  const a = createWorld(clone(FLAT));
  for (let i = 0; i < 120; i++) step(a, { forward: true }, 1 / 120);
  assert.ok(snapshot(a).player.z > 0.5, `z=${snapshot(a).player.z}`);
  const b = createWorld(clone(FLAT));
  for (let i = 0; i < 120; i++) step(b, { back: true }, 1 / 120);
  assert.ok(snapshot(b).player.z < -0.5, `z=${snapshot(b).player.z}`);
});
