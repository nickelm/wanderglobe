/**
 * Writes the forest floor's fallen giants (WP-2.231a): `src/data/models/floor-giant-fir.json` and
 * `floor-giant-broad.json`, and the old snag, `floor-snag.json`, from the sizes below. A
 * wind-thrown tree: a ragged disc of earth and stones on edge, square to the trunk, roots of mixed
 * thickness running in its plane from the middle past the rim, a trunk that keeps its thickness
 * and flares into the disc, a broken top. Run it after a change here:
 *
 *   node packages/wanderglobe/tools/floorGiants.mjs && npx prettier --write packages/wanderglobe/src/data/models/floor-{giant-*,snag}.json
 */
import { writeFileSync } from 'node:fs';

const OUT = new URL('../src/data/models/', import.meta.url);
const { PI, cos, sin, sqrt, min, max } = Math;
const mix = (a, b, t) => a + (b - a) * t;
const soft = (x) => min(1, max(0, x)) ** 2 * (3 - 2 * min(1, max(0, x)));
const short = (v) => v.map((x) => Math.round(x * 1000) / 1000 + 0);

/** A seeded stream: `u(lo, hi)`. */
function stream(seed) {
  let s = seed >>> 0;
  return (lo = 0, hi = 1) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return lo + ((hi - lo) * ((t ^ (t >>> 14)) >>> 0)) / 2 ** 32;
  };
}

const limb = (group, points, sides, segments, more = {}) => ({
  type: 'limb',
  group,
  points: points.map(short),
  sides,
  segments,
  ...more,
});

/**
 * The disc at `x`, its middle `y` up, of radius `R` and `thick` in the middle, on a trunk of radius
 * `rt` there: the earth, its stones, its roots.
 */
function disc({ x, y, R, thick, rt, seed, roots, inner, forks, strands, stones }) {
  const u = stream(seed);
  const parts = [
    {
      type: 'plate',
      group: 'earth',
      center: short([x, y, 0]),
      radius: R,
      thickness: thick,
      sides: 36,
      rings: 5,
      ragged: 0.15,
      waves: 0.38,
      seed,
    },
  ];
  /** Half the disc's thickness at a share `q` of its radius (the builder's own profile). */
  const half = (q) => 0.5 * thick * max(0, 1 - min(1, q) ** 2.5) ** 0.325;
  const at = (rho, a, side, r) => {
    const q = rho / R;
    // A quarter sunk in the face; past the rim it hangs.
    const over = max(0, q - 1);
    return [
      x + side * (half(q) + 0.5 * r) * soft((1.3 - q) / 0.4),
      y + rho * sin(a) - 2.6 * R * over ** 1.5,
      rho * cos(a),
      r,
    ];
  };
  // The root crown's heart, where they all come from.
  parts.push({
    type: 'blob',
    group: 'root',
    center: short([x - 0.42 * thick, y, 0]),
    radius: short([0.32 * thick, 0.17 * R, 0.19 * R]),
    sides: 12,
    stacks: 6,
    waves: 0.25,
    seed: seed + 5,
  });
  const lines = [];
  const root = (a, side, from, to, r, wild) => {
    const [w, ph] = [wild * u(0.7, 1.3) * (u() < 0.5 ? -1 : 1), u(0, 6.3)];
    const line = (t) => {
      const angle = a + w * (sin(4.4 * t + ph) - sin(ph)) * (0.4 + 0.6 * t);
      return at(mix(from, to, t), angle, side, max(0.03, r * (1 - 0.7 * t ** 0.8)));
    };
    lines.push({ line, r, a, side, from, to, w });
    return line;
  };
  const five = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 1];
  // The outer face: out from where the tree stood.
  for (let i = 0; i < roots; i++) {
    const a = (2 * PI * (i + u(-0.34, 0.34))) / roots;
    const r = R * [0.1, 0.045, 0.075, 0.035, 0.085, 0.055][i % 6] * u(0.85, 1.15);
    const line = root(
      a,
      -1,
      R * u(0.02, 0.1),
      R * (sin(a) > 0 ? u(1.04, 1.25) : u(0.9, 1.15)),
      r,
      0.3,
    );
    parts.push(
      limb('root', five.map(line), 6, 9, {
        waves: 0.16,
        seed: seed + i,
        end: 'round',
        dress: true,
      }),
    );
  }
  // The trunk's side: the flare runs out into them.
  for (let i = 0; i < inner; i++) {
    const a = (2 * PI * (i + 0.4 + u(-0.25, 0.25))) / inner;
    const r = rt * u(0.2, 0.32);
    const line = root(a, 1, rt * 1.25, R * u(0.9, 1.14), r, 0.22);
    const foot = [
      [x + 1.9 * rt, y + 0.42 * rt * sin(a), 0.42 * rt * cos(a), r * 0.8],
      [x + 0.85 * rt, y + 0.9 * rt * sin(a), 0.9 * rt * cos(a), r * 1.1],
    ];
    parts.push(
      limb('root', [...foot, ...[0.08, 0.3, 0.55, 0.8, 1].map(line)], 6, 8, {
        waves: 0.14,
        seed: seed + 40 + i,
        end: 'round',
        dress: true,
      }),
    );
  }
  // Forks: off a root, to one side, thinner.
  const whole = lines.slice();
  for (let i = 0; i < forks; i++) {
    const m = whole[(i * 5 + 1) % whole.length];
    const t = u(0.3, 0.6);
    const p = m.line(t);
    const rho = sqrt((p[1] - y) ** 2 + p[2] ** 2);
    const a0 = Math.atan2(p[1] - y, p[2]);
    const turn = (i % 2 ? 1 : -1) * u(0.35, 0.7);
    const to = min(R * u(0.85, 1.18), rho + R * u(0.35, 0.6));
    const bow = u(-0.12, 0.12);
    const pts = [0, 0.33, 0.66, 1].map((k) => {
      const q = at(
        mix(rho, to, k),
        a0 + turn * k ** 0.8 + bow * sin(PI * k * 1.5),
        m.side,
        max(0.022, p[3] * mix(0.72, 0.3, k)),
      );
      return k === 0 ? [p[0], p[1], p[2], q[3]] : q;
    });
    parts.push(
      limb('root', pts, 5, 6, { waves: 0.12, seed: seed + 80 + i, end: 'round', dress: true }),
    );
  }
  // Strands hanging from the upper roots, close to the face.
  for (let i = 0; i < strands; i++) {
    const a = PI * mix(0.02, 0.98, (i + u(0.2, 0.8)) / strands);
    const side = i % 3 === 2 ? 1 : -1;
    const [p, l, z] = [at(R * u(0.7, 1), a, side, 0.03), R * u(0.2, 0.42), u(-0.1, 0.1)];
    const x0 = x + side * (0.5 * thick + 0.02);
    parts.push(
      limb(
        'root',
        [
          [p[0], p[1], p[2], 0.036],
          [mix(p[0], x0, 0.7), p[1] - 0.1 * l, p[2] + 0.5 * z, 0.032],
          [x0 + side * 0.06, p[1] - 0.55 * l, p[2] + z, 0.026],
          [x0 + side * 0.03, p[1] - l, p[2] + 0.5 * z, 0.02],
        ],
        4,
        4,
        { seed: seed + 120 + i, end: 'round', dress: true },
      ),
    );
  }
  // Stones the roots brought up.
  for (let i = 0; i < stones; i++) {
    const [a, rho, r] = [2.4 * i + u(0, 0.8), R * u(0.3, 0.82), R * u(0.045, 0.1)];
    const p = at(rho, a, i % 3 === 2 ? 1 : -1, r);
    parts.push({
      type: 'blob',
      group: 'stone',
      center: short(p.slice(0, 3)),
      radius: short([r * 0.8, r * u(0.8, 1.1), r * u(1, 1.4)]),
      sides: 7,
      stacks: 4,
      waves: 0.2,
      seed: seed + 160 + i,
    });
  }
  return parts;
}

/** Stubs of broken branches along a trunk: `line(x)` gives its axis's height and z and its radius. */
function stubs(n, x0, x1, line, seed, thick, long) {
  const u = stream(seed);
  return Array.from({ length: n }, (_, i) => {
    const x = mix(x0, x1, (i + u(0.1, 0.9)) / n);
    const [y, z, r] = line(x);
    const a = (i % 2 ? 1 : -1) * u(0.1, 1.7);
    const [l, w] = [u(...long), thick * u(0.6, 1.35)];
    const to = (d, lift) => [
      x + 0.65 * d,
      y + (0.6 * r + d) * cos(a) + lift,
      z + (0.6 * r + d) * sin(a),
    ];
    return limb(
      'bark',
      [
        [...to(0, 0), w * 1.35],
        [...to(0.4 * r + 0.45 * l, 0), w],
        [...to(0.4 * r + l, u(-0.25, 0.1) * l), w * 0.8],
      ],
      8,
      3,
      { waves: 0.12, seed: seed + i, end: i % 3 ? 'round' : 'broken', dress: true },
    );
  });
}

/** [y, z, radius] at x on a line of points that run along x. */
const on = (points) => (x) => {
  const i = max(
    1,
    points.findIndex((p) => p[0] >= x),
  );
  const [a, b] = [points[i - 1], points[i]];
  const t = (x - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((k) => mix(a[k], b[k], t));
};
const caps = (list) =>
  list.map((c) => ({
    type: 'blob',
    group: 'cap',
    center: c,
    radius: [0.2, 0.05, 0.17],
    sides: 8,
    stacks: 4,
  }));

function write(id, name, parts) {
  const groups = {
    bark: 'patch',
    wood: '#93764F',
    root: '#5C4C3B',
    earth: '#40372E',
    stone: '#6C685F',
    cap: 'cap-tan',
  };
  const used = new Set(parts.map((p) => p.group).concat('wood'));
  const spec = {
    name,
    class: 'floor',
    scheme: 'bark',
    groups: Object.fromEntries(Object.entries(groups).filter(([g]) => used.has(g))),
    parts,
  };
  writeFileSync(new URL(`${id}.json`, OUT), JSON.stringify(spec, null, 2) + '\n');
}

{
  const stem = [
    [-9.3, 1.24, 0, 1.12],
    [-8.75, 1.14, 0, 0.8],
    [-7.8, 0.98, 0.02, 0.68],
    [-5, 0.68, 0.08, 0.65],
    [-2, 0.56, 0.05, 0.63],
    [1.5, 0.52, -0.05, 0.59],
    [5, 0.48, 0, 0.53],
  ];
  // The top broke off and lies beside its line, its break toward the trunk's.
  const top = [
    [11.6, 0.22, 1.75, 0.2],
    [10, 0.27, 1.4, 0.29],
    [8.2, 0.33, 1.05, 0.37],
    [6.6, 0.38, 0.72, 0.44],
  ];
  write('floor-giant-fir', 'Fallen giant (fir)', [
    ...disc({
      x: -9.3,
      y: 1.3,
      R: 2.05,
      thick: 0.54,
      rt: 0.8,
      seed: 71,
      roots: 14,
      inner: 5,
      forks: 14,
      strands: 6,
      stones: 6,
    }),
    limb('bark', stem, 20, 14, {
      ridges: 10,
      ridge: 0.05,
      lobes: 5,
      lobe: 0.14,
      waves: 0.07,
      seed: 3,
      end: 'broken',
    }),
    limb('bark', top, 16, 7, {
      ridges: 8,
      ridge: 0.05,
      waves: 0.08,
      seed: 5,
      start: 'round',
      end: 'broken',
    }),
    ...stubs(6, -4.5, 4.4, on(stem), 73, 0.085, [0.12, 0.6]),
    ...stubs(3, 7.4, 11, on(top.slice().reverse()), 79, 0.06, [0.1, 0.42]),
    ...caps([
      [-5.2, 0.62, 0.72],
      [-4.9, 0.86, 0.68],
      [-5.5, 0.92, 0.66],
    ]),
  ]);
}
{
  const stem = [
    [-7.3, 1.56, 0, 1.55],
    [-6.65, 1.44, 0, 1.12],
    [-5.6, 1.2, 0.04, 0.95],
    [-3, 0.9, 0.1, 0.91],
    [-0.5, 0.82, 0.05, 0.87],
    [1.6, 0.8, 0, 0.83],
    [2.1, 0.82, 0, 0.62],
  ];
  const one = [
    [1.3, 0.78, 0.18, 0.66],
    [3, 0.7, 0.72, 0.58],
    [5.2, 0.6, 1.5, 0.5],
    [7.4, 0.52, 2.15, 0.43],
  ];
  const two = [
    [1.3, 0.9, -0.2, 0.6],
    [3, 1.02, -0.8, 0.5],
    [5, 1.2, -1.5, 0.42],
    [6.8, 1.5, -2.0, 0.35],
  ];
  write('floor-giant-broad', 'Fallen giant (broadleaf)', [
    ...disc({
      x: -7.3,
      y: 1.62,
      R: 2.6,
      thick: 0.68,
      rt: 1.1,
      seed: 83,
      roots: 14,
      inner: 5,
      forks: 15,
      strands: 7,
      stones: 7,
    }),
    limb('bark', stem, 20, 13, {
      ridges: 10,
      ridge: 0.045,
      lobes: 5,
      lobe: 0.14,
      waves: 0.1,
      seed: 8,
      end: 'round',
    }),
    limb('bark', one, 16, 7, { ridges: 8, ridge: 0.045, waves: 0.1, seed: 10, end: 'broken' }),
    limb('bark', two, 16, 7, { ridges: 8, ridge: 0.045, waves: 0.1, seed: 12, end: 'broken' }),
    // Boughs: one up, one propping the upper limb on the ground.
    limb(
      'bark',
      [
        [4.6, 0.62, 1.3, 0.26],
        [5.3, 1.25, 1.2, 0.21],
        [6.2, 1.75, 0.8, 0.17],
        [6.9, 2.0, 0.7, 0.13],
      ],
      9,
      6,
      { waves: 0.12, seed: 14, end: 'broken' },
    ),
    limb(
      'bark',
      [
        [4.6, 1.2, -1.4, 0.26],
        [5.2, 0.95, -2.3, 0.21],
        [6, 0.45, -3.1, 0.17],
        [6.9, 0.1, -3.7, 0.12],
      ],
      9,
      6,
      { waves: 0.12, seed: 15, end: 'round' },
    ),
    ...stubs(4, -4.2, 1.6, on(stem), 88, 0.16, [0.05, 0.55]),
  ]);
}
{
  const u = stream(95);
  const parts = [
    limb(
      'bark',
      [
        [0, -0.3, 0, 0.92],
        [0.01, 0.35, 0.01, 0.68],
        [0.04, 1.3, 0.05, 0.54],
        [0.14, 3, 0.1, 0.48],
        [0.2, 4.4, 0.08, 0.44],
        [0.24, 6.3, 0.12, 0.41],
      ],
      18,
      12,
      { ridges: 9, ridge: 0.05, lobes: 5, lobe: 0.16, waves: 0.12, seed: 44, end: 'broken' },
    ),
  ];
  for (let i = 0; i < 7; i++) {
    const a = (2 * PI * (i + u(-0.2, 0.2))) / 7;
    const l = u(1.1, 1.7);
    const b = a + u(-0.25, 0.25);
    parts.push(
      limb(
        'bark',
        [
          [0.35 * cos(a), 0.34, 0.35 * sin(a), 0.2],
          [0.62 * l * cos(a), 0.05, 0.62 * l * sin(a), 0.14],
          [l * cos(b), -0.12, l * sin(b), 0.08],
        ],
        7,
        4,
        { waves: 0.1, seed: 50 + i, end: 'round' },
      ),
    );
  }
  for (const [y, a, l, r] of [
    [3.1, 1.2, 0.95, 0.12],
    [4.2, 3.9, 0.8, 0.1],
    [2.2, 2.8, 1, 0.095],
    [3.7, 5.6, 0.35, 0.09],
  ])
    parts.push(
      limb(
        'bark',
        [
          [0.14 + 0.25 * cos(a), y, 0.1 + 0.25 * sin(a), r * 1.3],
          [0.14 + (0.45 + 0.4 * l) * cos(a), y + 0.18 * l, 0.1 + (0.45 + 0.4 * l) * sin(a), r],
          [
            0.14 + (0.45 + l) * cos(a + 0.15),
            y + 0.55 * l,
            0.1 + (0.45 + l) * sin(a + 0.15),
            r * 0.75,
          ],
        ],
        7,
        4,
        { waves: 0.12, seed: 60 + y * 10, end: l > 0.9 ? 'broken' : 'round' },
      ),
    );
  parts.push(
    ...[
      [0.4, 1.3],
      [0.75, 1.62],
      [0.2, 1.95],
      [0.6, 2.3],
    ].map(([a, y]) => ({
      type: 'blob',
      group: 'cap',
      center: short([0.55 * cos(a) + 0.08, y, 0.55 * sin(a) + 0.06]),
      radius: [0.21, 0.055, 0.21],
      sides: 8,
      stacks: 4,
    })),
  );
  write('floor-snag', 'Snag', parts);
}
