/**
 * The gallery's yard (P-051): a small piece of uneven ground for looking at characters. Going
 * north there is a level place, rolling ground, ramps of 22° and 35°, stairs, a slope of 35° down,
 * a pool and a side slope. Headless, and the same every time.
 *
 * East, north and up in meters from the middle of the level place. What is drawn is `yardMesh`,
 * and `floorAt` reads the same triangles, so that a foot stands on what is seen.
 */

/** The ground's height along the way north: `[north, up]`, straight between. */
const PROFILE: readonly (readonly [number, number])[] = [
  [-14, 0],
  [50, 0],
  [56, 2.4],
  [59, 2.4],
  [64, 5.9],
  [68, 5.9],
  [72, 3.5],
  [76, 3.5],
  [81, 0],
  [86, 0],
  [89, -1.6],
  [98, -1.6],
  [101, 0],
  [126, 0],
];

/** Rows every half meter north, columns closer in the middle, where the feet are. */
const ROW = 0.5;
export const YARD = {
  south: PROFILE[0][0],
  north: PROFILE[PROFILE.length - 1][0],
  /** Half the width (m). */
  half: 16,
  /** The stairs stand over the slope behind the top: steps of 0.2 m. */
  stairs: { from: 68, to: 72, top: 5.9, steps: 12, half: 7 },
  /** The pool: its banks and its water's surface. */
  pool: { from: 85, to: 102, water: -0.12 },
} as const;

const COLUMNS: readonly number[] = [
  -16,
  -13,
  -10,
  -8,
  ...Array.from({ length: 29 }, (_, i) => -7 + i / 2),
  8,
  10,
  13,
  16,
];

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const between = (a: number, b: number, edge: number, x: number): number =>
  smooth(a, a + edge, x) * (1 - smooth(b - edge, b, x));

/** The ground's own shape at the mesh's vertices. */
function shape(east: number, north: number): number {
  let i = 1;
  while (i < PROFILE.length - 1 && north > PROFILE[i][0]) i++;
  const [[n0, h0], [n1, h1]] = [PROFILE[i - 1], PROFILE[i]];
  const along = h0 + ((h1 - h0) * (north - n0)) / (n1 - n0);
  const rolls =
    0.17 * Math.sin(1.25 * east + 0.6) * Math.sin(1.05 * north) +
    0.09 * Math.sin(2.1 * east - 1.5 * north) +
    0.12 * Math.sin(0.45 * north + 0.3 * east);
  const side = Math.tan((20 * Math.PI) / 180) * Math.max(-9, Math.min(9, east));
  return along + rolls * between(10, 50, 3, north) + side * between(104, 124, 5, north);
}

const ROWS = Math.round((YARD.north - YARD.south) / ROW);
const WIDE = COLUMNS.length;
const HEIGHTS = new Float64Array((ROWS + 1) * WIDE);
for (let r = 0; r <= ROWS; r++)
  for (let c = 0; c < WIDE; c++) HEIGHTS[r * WIDE + c] = shape(COLUMNS[c], YARD.south + r * ROW);

/** The highest floor at a place, which past the yard's edge goes on level (m). */
export function floorAt(east: number, north: number): number {
  const e = Math.min(YARD.half, Math.max(-YARD.half, east));
  const n = Math.min(YARD.north, Math.max(YARD.south, north));
  let c = 0;
  while (c < WIDE - 2 && e > COLUMNS[c + 1]) c++;
  const r = Math.min(ROWS - 1, Math.floor((n - YARD.south) / ROW));
  const u = (e - COLUMNS[c]) / (COLUMNS[c + 1] - COLUMNS[c]);
  const v = (n - YARD.south) / ROW - r;
  const at = r * WIDE + c;
  // Two triangles a cell, parted from its south-west to its north-east corner.
  const [sw, se, nw, ne] = [at, at + 1, at + WIDE, at + WIDE + 1];
  const h =
    u >= v
      ? HEIGHTS[sw] + u * (HEIGHTS[se] - HEIGHTS[sw]) + v * (HEIGHTS[ne] - HEIGHTS[se])
      : HEIGHTS[sw] + v * (HEIGHTS[nw] - HEIGHTS[sw]) + u * (HEIGHTS[ne] - HEIGHTS[nw]);
  return Math.max(h, stairAt(east, north));
}

/** The top of the stair at a place, −Infinity beside them. */
function stairAt(east: number, north: number): number {
  const { from, to, top, steps, half } = YARD.stairs;
  if (Math.abs(east) > half || north < from || north >= to) return -Infinity;
  const i = Math.floor(((north - from) / (to - from)) * steps);
  return top - i * stairRise();
}
const stairRise = () => 0.2;

/** How deep the water is over a place (m); 0 where there is none. */
export function waterOver(east: number, north: number): number {
  const { from, to, water } = YARD.pool;
  return north < from || north > to ? 0 : Math.max(0, water - floorAt(east, north));
}

/** The ground's triangles, three corners each, as `[east, up, north]`. */
export function yardMesh(): Float32Array {
  const out: number[] = [];
  const put = (r: number, c: number) =>
    out.push(COLUMNS[c], HEIGHTS[r * WIDE + c], YARD.south + r * ROW);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < WIDE - 1; c++) {
      put(r, c);
      put(r + 1, c + 1);
      put(r, c + 1);
      put(r, c);
      put(r + 1, c);
      put(r + 1, c + 1);
    }
  const { from, to, top, steps, half } = YARD.stairs;
  const tread = (to - from) / steps;
  const quad = (...p: [number, number, number][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) out.push(...p[i]);
  };
  for (let i = 0; i < steps; i++) {
    const [s, n] = [from + i * tread, from + (i + 1) * tread];
    const h = top - i * stairRise();
    const low = h - stairRise() - 0.45;
    quad([-half, h, s], [-half, h, n], [half, h, n], [half, h, s]);
    quad([-half, h, n], [-half, low, n], [half, low, n], [half, h, n]);
    for (const [e, a, b] of [
      [-half, n, s],
      [half, s, n],
    ] as const)
      quad([e, h, a], [e, low, a], [e, low, b], [e, h, b]);
  }
  return Float32Array.from(out);
}

/** Where a view may stand its people: the line they start from and the way they go. */
export interface Ground {
  id: string;
  name: string;
  /** North of the middle (m). */
  start: number;
}

export const GROUNDS: readonly Ground[] = [
  { id: 'rolling', name: 'Rolling', start: 15 },
  { id: 'level', name: 'Level', start: -8 },
  { id: 'up', name: 'Up 35°', start: 59.5 },
  { id: 'stairs', name: 'Stairs', start: 67.5 },
  { id: 'down', name: 'Down 35°', start: 76.4 },
  { id: 'pool', name: 'Pool', start: 87.6 },
  { id: 'deep', name: 'Deep water', start: 92.5 },
  { id: 'side', name: 'Side slope', start: 108 },
];

export const groundOf = (id: string | null | undefined): Ground =>
  GROUNDS.find((g) => g.id === id) ?? GROUNDS[0];
