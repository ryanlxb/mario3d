// Start / win / game-over overlay state (specs/20 S1, S6; contract §8.1, §9.5).
//
// The overlay is a *pure visual* layer: it never pauses the simulation. The
// phase is derived from two inputs only — the latest snapshot state and whether
// the first game input has happened yet — so there is no second source of
// truth to drift from `snapshot()`.
//
// phase machine:
//   title    -> playing         first game input (direction / Space / R)
//   playing  -> won             snapshot.state === 'won'
//   playing  -> gameover        snapshot.state === 'gameover'
//   won/gameover -> playing     restart (snapshot.state returns to 'running')
//
// `m` is NOT a game input (specs/20 Q3): it toggles audio only.

export const GAME_PHASES = Object.freeze(['title', 'playing', 'won', 'gameover']);

// Keys that count as "first game input" and dismiss the title layer. `r`
// counts too, but a restart is itself authoritative (see `nextPhase`).
const TITLE_DISMISS_KEYS = new Set([
  'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
  'w', 'a', 's', 'd', ' ', 'space', 'spacebar', 'r',
]);

export function isGameInputKey(key) {
  return TITLE_DISMISS_KEYS.has(String(key).toLowerCase());
}

// Pure transition function. `prev` is a phase; `state` is snapshot().state;
// `dismissed` is true once the player has made a first game input.
export function nextPhase(prev, state, dismissed) {
  if (state === 'won') return 'won';
  if (state === 'gameover') return 'gameover';
  if (!dismissed) return 'title';
  return 'playing';
}

export function overlayVisibleFor(phase) {
  return phase !== 'playing';
}

// Title text per phase. Simplified Chinese per specs/20 Q8; key names stay as
// they are printed on a keyboard.
export function overlayText(phase, snap) {
  if (phase === 'title') {
    return {
      heading: 'Mario3D',
      body: 'WASD / 方向键移动 · Space 跳跃 · M 静音 · R 重开',
      hint: '按任意方向键或 Space 开始',
    };
  }
  if (phase === 'won') {
    return {
      heading: '过关！',
      body: `用时 ${(snap.elapsedMs / 1000).toFixed(2)}s · 金币 ${snap.coins}`,
      hint: '按 R 重开',
    };
  }
  if (phase === 'gameover') {
    return {
      heading: '游戏结束',
      body: `到达检查点 ${snap.checkpointIndex + 1}`,
      hint: '按 R 重开',
    };
  }
  return null;
}

function setText(doc, id, text) {
  const element = doc.getElementById(id);
  if (element) element.textContent = text;
}

// Applies the phase to the DOM. The overlay element is `position: fixed` and
// `pointer-events: none` (styles.css), so a visible overlay never traps input;
// hiding it is therefore purely a visual change.
export function renderOverlay(doc, phase, snap) {
  const overlay = doc.getElementById('overlay');
  const visible = overlayVisibleFor(phase);
  if (overlay) {
    overlay.hidden = !visible;
    overlay.dataset.phase = phase;
  }
  const text = overlayText(phase, snap);
  if (text) {
    setText(doc, 'overlay-heading', text.heading);
    setText(doc, 'overlay-body', text.body);
    setText(doc, 'overlay-hint', text.hint);
  }
  return visible;
}
