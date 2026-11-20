// Level loading / normalisation for the deterministic sim.
// Contract §7: v1 fields (spawn / goal / platforms) keep their meaning, the v2
// collections (coins / enemies / checkpoints) are optional and default to [].
//
// `createWorld` must not mutate its input, so `normalizeLevel` always returns a
// fresh, fully-populated level object. Invalid data throws `LevelError`
// (contract §7.3) so callers can distinguish bad level data from sim bugs.

export class LevelError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LevelError';
  }
}

function finite(value, path, positive = false) {
  if (!Number.isFinite(value)) {
    throw new LevelError(`${path} must be positive finite`);
  }
  if (positive && value <= 0) {
    throw new LevelError(`${path} must be positive finite`);
  }
  return value;
}

function point(value, path) {
  if (!value || typeof value !== 'object') {
    throw new LevelError(`${path} missing`);
  }
  return {
    x: finite(value.x, `${path}.x`),
    y: finite(value.y, `${path}.y`),
    z: finite(value.z, `${path}.z`),
  };
}

function collection(value, path) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new LevelError(`${path} must be an array`);
  return value;
}

// Structural + numeric validation (contract §7.2/§7.3). Unknown fields are
// preserved for forward compatibility (§7.2 "unknown fields are ignored").
export function normalizeLevel(input) {
  if (!input || typeof input !== 'object') {
    throw new LevelError('level missing');
  }
  for (const field of ['spawn', 'goal', 'platforms']) {
    if (input[field] === undefined || input[field] === null) {
      throw new LevelError(`${field} missing`);
    }
  }

  const spawn = point(input.spawn, 'spawn');

  const goal = point(input.goal, 'goal');
  goal.r = finite(input.goal.r, 'goal.r', true);

  if (!Array.isArray(input.platforms) || input.platforms.length === 0) {
    throw new LevelError('platforms missing');
  }
  const platforms = input.platforms.map((p, i) => {
    const platform = point(p, `platforms[${i}]`);
    platform.w = finite(p.w, `platforms[${i}].w`, true);
    platform.h = finite(p.h, `platforms[${i}].h`, true);
    platform.d = finite(p.d, `platforms[${i}].d`, true);
    return platform;
  });

  const coins = collection(input.coins, 'coins').map((c, i) => {
    const coin = point(c, `coins[${i}]`);
    coin.r = finite(c.r, `coins[${i}].r`, true);
    return coin;
  });

  const checkpoints = collection(input.checkpoints, 'checkpoints').map((c, i) => {
    const checkpoint = point(c, `checkpoints[${i}]`);
    checkpoint.r = finite(c.r, `checkpoints[${i}].r`, true);
    return checkpoint;
  });

  const enemies = collection(input.enemies, 'enemies').map((e, i) => {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || e.id.length === 0) {
      throw new LevelError(`enemies[${i}].id missing`);
    }
    const half = point(e.half, `enemies[${i}].half`);
    for (const axis of ['x', 'y', 'z']) {
      finite(half[axis], `enemies[${i}].half.${axis}`, true);
    }
    return {
      ...e,
      id: e.id,
      from: point(e.from, `enemies[${i}].from`),
      to: point(e.to, `enemies[${i}].to`),
      speed: finite(e.speed, `enemies[${i}].speed`),
      half,
    };
  });

  return {
    ...input,
    id: typeof input.id === 'string' && input.id.length > 0 ? input.id : 'level1',
    spawn,
    goal,
    platforms,
    coins,
    enemies,
    checkpoints,
  };
}
