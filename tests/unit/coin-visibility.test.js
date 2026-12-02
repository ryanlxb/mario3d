// GitHub #63 / ISS-05: coin visibility is driven by pickup *events* (which
// carry the index), never inferred from `snap.coins` (a bare count). These
// tests exercise the pure module only — no three.js, no DOM, no timers.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createCoinVisibility } from '../../src/render/coin-visibility.js';

const build = (n) => createCoinVisibility(n);

// --- A1: a single non-first pickup hides exactly that coin ----------------

test('A1: event index=[2] hides only coin 2 — coin 0 stays visible', () => {
  const vis = build(4);
  vis.apply([{ type: 'coin', index: 2 }]);

  assert.deepEqual(vis.hiddenIndices(), [2]);
  assert.equal(vis.isHidden(2), true);
  // The regression this card fixes: index-order inference would have hidden 0.
  assert.equal(vis.isHidden(0), false);
  assert.equal(vis.isHidden(1), false);
  assert.equal(vis.isHidden(3), false);
});

// --- A2: final set is order independent -----------------------------------

test('A2: sequential [0,1] and shuffled [1,0] converge on the same hidden set', () => {
  const sequential = build(4);
  sequential.apply([{ type: 'coin', index: 0 }]);
  sequential.apply([{ type: 'coin', index: 1 }]);

  const shuffled = build(4);
  shuffled.apply([{ type: 'coin', index: 1 }]);
  shuffled.apply([{ type: 'coin', index: 0 }]);

  assert.deepEqual(sequential.hiddenIndices(), [0, 1]);
  assert.deepEqual(shuffled.hiddenIndices(), [0, 1]);
  assert.deepEqual(sequential.hiddenIndices(), shuffled.hiddenIndices());
  assert.equal(shuffled.isHidden(2), false);
  assert.equal(shuffled.isHidden(3), false);
});

test('A2: a full set collected out of order matches one collected in order', () => {
  const inOrder = build(5);
  const outOfOrder = build(5);
  for (const index of [0, 1, 2, 3, 4]) inOrder.apply([{ type: 'coin', index }]);
  for (const index of [3, 0, 4, 1, 2]) outOfOrder.apply([{ type: 'coin', index }]);

  assert.deepEqual(inOrder.hiddenIndices(), [0, 1, 2, 3, 4]);
  assert.deepEqual(outOfOrder.hiddenIndices(), inOrder.hiddenIndices());
});

// --- A3: reset brings every coin back (restart) ---------------------------

test('A3: reset() shows every coin again', () => {
  const vis = build(4);
  vis.apply([
    { type: 'coin', index: 0 },
    { type: 'coin', index: 3 },
  ]);
  assert.equal(vis.size, 2);

  vis.reset();

  assert.equal(vis.size, 0);
  for (let index = 0; index < 4; index++) {
    assert.equal(vis.isHidden(index), false, `coin ${index} should be visible`);
  }
  assert.deepEqual(vis.hiddenIndices(), []);
});

// --- A4: duplicate / out-of-range / malformed events never crash ----------

test('A4: duplicate coin events are idempotent', () => {
  const vis = build(3);
  vis.apply([{ type: 'coin', index: 1 }, { type: 'coin', index: 1 }]);
  assert.deepEqual(vis.hiddenIndices(), [1]);
  assert.equal(vis.size, 1);
});

test('A4: out-of-range and malformed events are ignored without throwing', () => {
  const vis = build(3);
  assert.doesNotThrow(() => {
    vis.apply([
      { type: 'coin', index: -1 },
      { type: 'coin', index: 3 }, // count is 3 → valid range is 0..2
      { type: 'coin', index: 99 },
      { type: 'coin' }, // no index
      { type: 'coin', index: 1.5 },
      { type: 'coin', index: '2' },
      { type: 'stomp', enemyId: 'e1' },
      { type: 'hurt' },
      null,
      undefined,
    ]);
  });

  assert.deepEqual(vis.hiddenIndices(), []);
});

test('A4: apply() with no events is a no-op', () => {
  const vis = build(3);
  assert.doesNotThrow(() => {
    vis.apply();
    vis.apply([]);
  });
  assert.equal(vis.size, 0);
});

// --- ordering guarantee used by scene.js ----------------------------------

test('non-coin events do not affect coin visibility', () => {
  const vis = build(3);
  vis.apply([{ type: 'stomp', enemyId: 'e1' }, { type: 'hurt' }]);
  assert.deepEqual(vis.hiddenIndices(), []);
});

test('zero/invalid coin count ignores every index (never crashes)', () => {
  for (const count of [0, -1, Number.NaN, undefined]) {
    const vis = createCoinVisibility(count);
    vis.apply([{ type: 'coin', index: 0 }]);
    assert.deepEqual(vis.hiddenIndices(), []);
  }
});
