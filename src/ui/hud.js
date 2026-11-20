// HUD text is a pure projection of the simulation snapshot (contract §9.5):
// no module here keeps a counter of its own. `view().hud` and the DOM both
// read the object returned by `formatHud(snapshot)`.

// Contract §8.1: hud values are pre-formatted display strings; tests parse
// them numerically (`parseFloat`), so a numeric prefix is part of the contract
// (Q1/Q11 of specs/20: DOM may add a label prefix, never a different number).
export function formatHud(snap) {
  return {
    coins: `${snap.coins}`,
    time: `${(snap.elapsedMs / 1000).toFixed(2)}s`,
    health: `${snap.health}`,
  };
}

function setText(doc, id, text) {
  const element = doc.getElementById(id);
  if (element) element.textContent = text;
}

// Writes the snapshot-derived HUD into the DOM. The numeric part of every value
// is exactly `formatHud(snap)`; only a label is prefixed (Q8: Chinese labels).
export function renderHud(doc, snap) {
  const formatted = formatHud(snap);
  setText(doc, 'hud-state', snap.state);
  setText(doc, 'hud-coins', `金币 ${formatted.coins}`);
  setText(doc, 'hud-health', `生命 ${formatted.health}`);
  setText(doc, 'hud-respawns', `重生 ${snap.respawns}`);
  setText(doc, 'hud-time', `时间 ${formatted.time}`);
  return formatted;
}
