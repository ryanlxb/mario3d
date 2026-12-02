// Event-driven coin visibility. Pure: no three.js, no DOM, importable from
// Node so the rule can be tested without a browser.
//
// Why this exists (GitHub #63): the snapshot only exposes the *count* of
// collected coins (`snap.coins`), never which indices were collected. Hiding
// "every coin with index < snap.coins" therefore assumes pickups happen in
// index order — picking up coin 5 first would also hide coin 0. The sim's
// event queue carries the real `{ type: 'coin', index }`, so visibility is
// derived from events only and never inferred from the total.
//
// Event loss is possible when more than MAX_EVENTS (256) events queue up in a
// single frame; that is accepted — a lost event leaves one coin visible, which
// is a far smaller failure than hiding the wrong coin for the rest of the run.

/**
 * Track which coin indices have been collected.
 *
 * @param {number} coinCount number of coins in the level (bounds valid indices)
 * @returns {{
 *   apply: (events?: Array) => Set<number>,
 *   isHidden: (index: number) => boolean,
 *   hiddenIndices: () => number[],
 *   reset: () => void,
 *   readonly size: number,
 * }}
 */
export function createCoinVisibility(coinCount) {
  const count = Number.isInteger(coinCount) && coinCount > 0 ? coinCount : 0;
  const hidden = new Set();

  return {
    /**
     * Mark the coin named by each coin event as hidden. Non-coin events,
     * malformed events and out-of-range indices are ignored (idempotent, so
     * duplicate events are harmless).
     */
    apply(events = []) {
      for (const event of events) {
        if (!event || event.type !== 'coin') continue;
        const index = event.index;
        if (!Number.isInteger(index) || index < 0 || index >= count) continue;
        hidden.add(index);
      }
      return hidden;
    },

    isHidden(index) {
      return hidden.has(index);
    },

    /** Hidden indices in ascending order (stable regardless of event order). */
    hiddenIndices() {
      return [...hidden].sort((a, b) => a - b);
    },

    /** Everything visible again (restart). */
    reset() {
      hidden.clear();
    },

    get size() {
      return hidden.size;
    },
  };
}
