// TEMPORARY validator for DSN1 level-1 design. Delete after use.
const G = 25, JUMP = 9, SPEED = 6, HALF_X = 0.4;
const T_APEX = JUMP / G;
const H_APEX_D = 1.58;

function airtime(dh) {
  if (dh > H_APEX_D) return null;
  return T_APEX + Math.sqrt((2 * (H_APEX_D - dh)) / G);
}
function maxGap(dh) {
  const t = airtime(dh);
  return t === null ? null : SPEED * t - 2 * HALF_X;
}

const P = [
  ['P01',   0,   -0.5, 0,  12, 1, 12],
  ['P02',  11,   -0.5, 0,   6, 1,  6],
  ['P03',  19,   -0.5, 0,   6, 1,  6],
  ['P04',  27.8,  0.3, 0,   6, 1,  6],
  ['P05',  35.6,  1.1, 0,   6, 1,  6],
  ['P06',  37,    1.1, 8,   6, 1,  6],
  ['P07',  45,    1.1, 8,   6, 1,  6],
  ['P08',  53,    1.1, 8,   6, 1,  6],
  ['P09',  62,    1.1, 8,   8, 1,  8],
  ['P10',  71,    0.3, 8,   6, 1,  6],
  ['P11',  80,   -0.5, 6,   8, 1,  8],
  ['P12',  89,   -0.5, 4,   6, 1,  6],
  ['P13',  97,   -0.5, 4,   6, 1,  6],
  ['P14', 106,   -0.5, 4,   8, 1,  8],
];

const box = ([, x, y, z, w, h, d]) => ({
  x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2,
  top: y + h / 2, bot: y - h / 2,
});

function gap(a, b) {
  const A = box(a), B = box(b);
  const dx = Math.max(0, Math.max(A.x0 - B.x1, B.x0 - A.x1));
  const dz = Math.max(0, Math.max(A.z0 - B.z1, B.z0 - A.z1));
  return Math.hypot(dx, dz);
}

const ROUTE = [
  ['P01', 'P02'], ['P02', 'P03'], ['P03', 'P04'], ['P04', 'P05'],
  ['P05', 'P06'], ['P06', 'P07'], ['P07', 'P08'], ['P08', 'P09'],
  ['P09', 'P10'], ['P10', 'P11'], ['P11', 'P12'], ['P12', 'P13'], ['P13', 'P14'],
];

const byId = new Map(P.map((p) => [p[0], p]));
let bad = 0;
console.log('hop        gap    dh     maxGap  rec70  over?');
for (const [a, b] of ROUTE) {
  const A = byId.get(a), B = byId.get(b);
  const g = gap(A, B);
  const dh = +(box(B).top - box(A).top).toFixed(2);
  const mg = maxGap(dh);
  const rec = mg * 0.7;
  const gate = g <= 3.5 && dh <= 1.2;
  const ok = gate && g <= mg;
  if (!ok) bad++;
  console.log(
    `${a}->${b}  ${g.toFixed(2).padStart(5)}  ${(dh >= 0 ? '+' : '') + dh.toFixed(2)}  ` +
    `${mg.toFixed(2).padStart(6)}  ${rec.toFixed(2).padStart(5)}  ` +
    `${ok ? (g > rec ? 'TIGHT' : 'ok') : 'FAIL'}${gate ? '' : ' GATE'}`,
  );
}

let len = 0;
for (let i = 0; i < P.length - 1; i++) {
  const A = P[i], B = P[i + 1];
  len += Math.hypot(B[1] - A[1], B[3] - A[3]);
}
console.log(`\nplatforms=${P.length}  path=${len.toFixed(1)} m  flat-traverse=${(len / SPEED).toFixed(1)} s`);
console.log(bad === 0 ? 'ALL HOPS REACHABLE' : `${bad} FAILED`);

// Coin reachability sanity: coin must sit within jump apex above its platform.
const H_APEX = (JUMP * JUMP) / (2 * G);
console.log(`\ncontinuous apex=${H_APEX.toFixed(2)} m, discrete apex=${H_APEX_D} m`);
