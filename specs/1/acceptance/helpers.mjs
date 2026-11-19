export const FLAT = {
  spawn: { x: 0, y: 0.8, z: 0 },
  goal: { x: 20, y: 0, z: 0, r: 1.5 },
  platforms: [{ x: 10, y: -0.5, z: 0, w: 40, h: 1, d: 10 }],
};

export const WALL = {
  spawn: { x: 0, y: 0.8, z: 0 },
  goal: { x: 99, y: 0, z: 0, r: 1 },
  platforms: [
    { x: 0, y: -0.5, z: 0, w: 20, h: 1, d: 8 },
    { x: 5, y: 1.5, z: 0, w: 1, h: 4, d: 4 },
  ],
};

export const HIGH = {
  spawn: { x: 0, y: 5, z: 0 },
  goal: { x: 99, y: 0, z: 0, r: 1 },
  platforms: [{ x: 0, y: 1.95, z: 0, w: 4, h: 0.1, d: 4 }],
};

export function clone(obj) { return structuredClone(obj); }

export function finiteSnapshot(s) {
  const p = s && s.player ? s.player : {};
  return [p.x, p.y, p.z, p.vx, p.vy, p.vz, s.elapsedMs, s.stepCount]
    .every((n) => Number.isFinite(n));
}
