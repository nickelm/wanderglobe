/**
 * What is left of a wall (P-083, WP-3.18): a grid of cells the size of a stone, each of which
 * stands or has fallen. The mesh (`render/world/sites/masonryMesh.ts`) follows the edge between
 * the two and roughens it; the solids are boxes over the same cells, so that a body meets what the
 * eye sees. Pure: the same stone gives the same cells on every machine.
 */
import type { SiteStone } from './site';

/** An upright slab of masonry, in meters from the stone's middle: x along it, y over the ground, z into it. */
export interface Slab {
  /** Its lower left corner in plan, and whether it runs along z, with its thickness toward +x. */
  x: number;
  z: number;
  turned: boolean;
  thick: number;
  /** A cell's width, and the heights of the grid's lines, the lowest under the ground. */
  dx: number;
  cols: number;
  rows: Float64Array;
  /** 1 where a cell stands, row by row from the foot. */
  stands: Uint8Array;
  /** An opening whose dressed edge keeps its line: the nearest point of it to (u, y), null far from it. */
  dressed: ((u: number, y: number) => [number, number] | null) | null;
  /** Rows on which a course of stone sticks out. */
  courses: number[];
  seed: number;
}

export const MASONRY = {
  /** A cell's width and height (m), and the most columns and rows of a slab. */
  cell: [0.62, 0.42],
  most: [30, 64],
  /** The least a slab's foot goes under the ground (m), and its share of its height and length. */
  foot: 0.5,
  deep: 0.33,
  slope: 0.14,
  /** A tower's walls as a share of its sides. */
  tower: 0.24,
  /** A pool's kerb: its width (m) and the sides of its ring. */
  kerb: 0.55,
  sides: 12,
  /** How far a pool's bottom lies over the pit that was dug for it (m): the drawn ground's facets are 3 m wide and would come through it. */
  bed: 0.75,
} as const;

/** Shapes built of cells rather than drawn from a model. */
const BUILT: readonly SiteStone['shape'][] = ['wall', 'gable', 'tower'];
export const isMasonry = (s: SiteStone): boolean => BUILT.includes(s.shape);

/** A whole number from two others, well mixed. */
export function mix2(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
/** Dice of one stone: a number in [0, 1) for every `k`. */
export const die = (seed: number, k: number): number => mix2(seed, k) / 4294967296;

/** A stone's own seed, from where it stands (to a centimeter or so) and its size. */
export function seedOf(s: SiteStone): number {
  let h = 17;
  for (const v of s.dir) h = mix2(h, Math.round(v * 2 ** 27));
  return mix2(h, Math.round(s.size[0] * 64) + 4096 * Math.round(s.size[2] * 64));
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
/** A smooth wander in [−1, 1] over `u`, its bends about 1 apart. */
function wander(seed: number, u: number): number {
  const i = Math.floor(u);
  const f = u - i;
  const [a, b] = [die(seed, i), die(seed, i + 1)];
  return 2 * (a + (b - a) * f * f * (3 - 2 * f)) - 1;
}

interface Plan {
  x: number;
  z: number;
  turned?: boolean;
  long: number;
  thick: number;
  tall: number;
  seed: number;
  /** How high it stands at `u` m from its left end (m). */
  top: (u: number) => number;
  /** Whether a point lies in an opening. */
  open?: (u: number, y: number) => boolean;
  dressed?: Slab['dressed'];
  courses?: number[];
  /** Whether stones have come out of its left and its right end. */
  toothed?: [boolean, boolean];
}

function slab(p: Plan): Slab {
  const [w, h] = MASONRY.cell;
  const [mc, mr] = MASONRY.most;
  const cols = clamp(Math.round(p.long / w), 2, mc);
  const n = clamp(Math.round(p.tall / h), 1, mr);
  const [dx, dy] = [p.long / cols, p.tall / n];
  const rows = new Float64Array(n + 2);
  rows[0] = -Math.max(MASONRY.foot, MASONRY.deep * p.tall, MASONRY.slope * p.long);
  for (let j = 0; j <= n; j++) rows[j + 1] = j * dy;
  const stands = new Uint8Array(cols * (n + 1));
  for (let i = 0; i < cols; i++) {
    const u = (i + 0.5) * dx;
    // The lowest course is always left, or there would be no wall.
    const top = Math.max(0.6 * dy, p.top(u));
    for (let j = 0; j <= n; j++) {
      const y = j === 0 ? -0.1 : (j - 0.5) * dy;
      if (y < top && !(j > 0 && p.open?.(u, y))) stands[j * cols + i] = 1;
    }
  }
  for (const e of [0, 1])
    if (p.toothed?.[e])
      for (let j = 2; j <= n; j++)
        if (wander(mix2(p.seed, 60 + e), j / 1.7) > 0.15) stands[j * cols + e * (cols - 1)] = 0;
  // A stone that only one other holds has fallen: always at an arch, elsewhere more often than not.
  const at = (i: number, j: number): number =>
    i >= 0 && i < cols && j >= 0 && j <= n ? stands[j * cols + i]! : 0;
  for (let again = 0; again < 4; again++)
    for (let j = 2; j <= n; j++)
      for (let i = 0; i < cols; i++) {
        if (!at(i, j) || at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1) > 1) continue;
        const arch = p.dressed?.((i + 0.5) * dx, (j - 0.5) * dy);
        if (arch || !at(i, j - 1) || die(p.seed, 900 + j * cols + i) < 0.6)
          stands[j * cols + i] = 0;
      }
  return {
    x: p.x,
    z: p.z,
    turned: p.turned ?? false,
    thick: p.thick,
    dx,
    cols,
    rows,
    stands,
    dressed: p.dressed ?? null,
    courses: (p.courses ?? []).map((y) => clamp(Math.round(y / dy), 1, n)),
    seed: p.seed,
  };
}

/** A pointed window or door `half` m to each side of `mid`, from `sill` up to where its arch springs. */
function pointed(mid: number, half: number, sill: number, spring: number) {
  // Each side of the arch is struck from the foot of the other.
  const R = 2 * half;
  const inside = (u: number, y: number): boolean => {
    const x = Math.abs(u - mid);
    if (x >= half || y <= sill) return false;
    if (y <= spring) return true;
    return (x + half) * (x + half) + (y - spring) * (y - spring) < R * R;
  };
  const edge = (u: number, y: number): [number, number] | null => {
    const side = u < mid ? -1 : 1;
    const x = Math.abs(u - mid);
    if (y <= spring) {
      if (y < sill + 0.05) return x < half + 0.2 ? [u, sill] : null;
      return Math.abs(x - half) < 0.7 ? [mid + side * half, y] : null;
    }
    const [ax, ay] = [x + half, y - spring];
    const far = Math.sqrt(ax * ax + ay * ay);
    if (Math.abs(far - R) > 0.75) return null;
    const px = (ax * R) / far - half;
    return [mid + side * Math.max(0, px), spring + (ay * R) / far];
  };
  return { inside, edge, crown: spring + half * Math.sqrt(3) };
}

/** A wall: highest at one place, coming down from there, or still as high as it was all along. */
function wall(s: SiteStone, seed: number): Slab[] {
  const [long, thick, tall] = s.size;
  const at = [0, 1, 0.5, die(seed, 1)][Math.floor(4 * die(seed, 2))]!;
  const drop = s.even ? 0 : 0.35 + 0.6 * die(seed, 3);
  const rough = s.even ? 0.05 : 0.2;
  const farthest = Math.max(at, 1 - at);
  const breach = die(seed, 4);
  const top = (u: number): number => {
    const d = Math.abs(u / long - at) / farthest;
    let share = 1 - drop * d * (0.4 + 0.6 * d) + rough * wander(seed + 7, u / 1.3) - rough / 2;
    // Here and there a piece has come out of it.
    if (!s.even && breach < 0.35 && Math.abs(d - 0.55) < 0.12) share *= 0.45;
    return tall * Math.min(1, share);
  };
  // A tall one had a window, if it was a house's.
  const mid = long * (0.35 + 0.3 * die(seed, 5));
  const window = !s.even && tall > 3 && long > 4 && die(seed, 6) < 0.6;
  const open = (u: number, y: number): boolean =>
    window && Math.abs(u - mid) < 0.5 && y > 1.2 && y < 2.6;
  return [slab({ x: -long / 2, z: 0, long, thick, tall, seed, top, open, toothed: [true, true] })];
}

/** The gable of a hall: a door, a pointed window over it, and what the years left of its slopes. */
function gable(s: SiteStone, seed: number): Slab[] {
  const [long, thick, tall] = s.size;
  const half = long / 2;
  const eaves = 0.55 * tall;
  const worse = die(seed, 1) < 0.5 ? -1 : 1;
  const lost = 0.1 + 0.3 * die(seed, 2);
  const top = (u: number): number => {
    const x = (u - half) / half;
    const roof = eaves + (1.1 * tall - eaves) * (1 - Math.abs(x));
    // One shoulder has come down further than the other.
    const fallen = x * worse > 0.25 ? lost * tall * (x * worse - 0.25) : 0;
    return Math.min(tall, roof) - fallen + 0.05 * tall * wander(seed + 9, u / 1.6) - 0.02 * tall;
  };
  const high = tall > 9;
  const door = pointed(half, clamp(0.09 * long, 0.75, 1.3), -1, clamp(0.13 * tall, 1.7, 3));
  const window = pointed(half, 0.19 * long, high ? 0.33 * tall : 0.3 * tall, 0.5 * tall);
  const main = slab({
    ...{ x: -half, z: 0, long, thick, tall, seed, top },
    open: (u, y) => window.inside(u, y) || (high && door.inside(u, y)),
    dressed: (u, y) =>
      (high && y < 0.28 * tall ? door.edge(u, Math.max(y, 0)) : null) ??
      (y > 0.28 * tall ? window.edge(u, y) : null),
    courses: high ? [0.29 * tall, eaves] : [0.24 * tall],
  });
  if (!high) return [main];
  // Buttresses at its corners, stepping back as they rise.
  const out = clamp(0.1 * long, 0.9, 2);
  const wide = clamp(0.07 * long, 0.7, 1.2);
  const strut = (x: number, k: number): Slab => {
    const height = tall * (0.38 + 0.14 * die(seed, 20 + k));
    return slab({
      ...{ x, z: -out, turned: true, long: out + 0.2, thick: wide },
      ...{ tall: height, seed: mix2(seed, 30 + k) },
      top: (u) => height * (u < 0.45 * out ? 0.62 : 1),
    });
  };
  return [main, strut(-half, 0), strut(half - wide, 1)];
}

/** A tower's corner: two walls that meet at its near left, where they are highest. */
function tower(s: SiteStone, seed: number): Slab[] {
  const [long, deep, tall] = s.size;
  const thick = MASONRY.tower * Math.min(long, deep);
  const fall = (seedOf: number, length: number) => {
    const end = 0.25 + 0.35 * die(seedOf, 1);
    return (u: number): number => {
      const d = clamp(u / length, 0, 1);
      return tall * (1 - (1 - end) * d * d + 0.07 * wander(seedOf, u / 1.1) - 0.03);
    };
  };
  const slits =
    (length: number, k: number) =>
    (u: number, y: number): boolean => {
      const storey = (y / tall) * 4 + k * 0.5;
      const f = storey - Math.floor(storey);
      return y > 0.2 * tall && Math.abs(u - 0.42 * length) < 0.45 && f > 0.35 && f < 0.72;
    };
  const [a, b] = [mix2(seed, 41), mix2(seed, 42)];
  const courses = [0.25 * tall, 0.5 * tall, 0.75 * tall];
  return [
    slab({
      ...{ x: -long / 2, z: 0, long, thick, tall, seed: a, courses },
      ...{ top: fall(a, long), open: slits(long, 0), toothed: [false, true] },
    }),
    slab({
      ...{ x: -long / 2, z: 0.5 * thick, turned: true, long: deep - 0.5 * thick, thick, tall },
      ...{ seed: b, courses, top: fall(b, deep), open: slits(deep, 1), toothed: [false, true] },
    }),
  ];
}

/** The slabs of a wall, a gable or a tower. */
export function slabsOf(s: SiteStone): Slab[] {
  const seed = seedOf(s);
  return s.shape === 'gable'
    ? gable(s, seed)
    : s.shape === 'tower'
      ? tower(s, seed)
      : wall(s, seed);
}

/** A box over some of a slab's cells, in its own meters: `u` along it. */
export interface CellBox {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/** Few boxes that cover a slab's cells: neighbors whose tops lie within `near` m of each other are one. */
export function cellBoxes(b: Slab, near = 0.5): CellBox[] {
  const n = b.rows.length - 1;
  const out: CellBox[] = [];
  let open: { box: CellBox; low: number; high: number }[] = [];
  for (let i = 0; i < b.cols; i++) {
    const next: typeof open = [];
    for (let j = 0; j < n; j++) {
      if (!b.stands[j * b.cols + i]) continue;
      const from = j;
      while (j + 1 < n && b.stands[(j + 1) * b.cols + i]) j++;
      const [y0, y1] = [b.rows[from]!, b.rows[j + 1]!];
      const last = open.find(
        (o) =>
          Math.abs(o.box.y0 - y0) < near &&
          Math.max(o.high, y1) - Math.min(o.low, y1) < near &&
          !next.includes(o),
      );
      if (last) {
        last.low = Math.min(last.low, y1);
        last.high = Math.max(last.high, y1);
        last.box.u1 = (i + 1) * b.dx;
        last.box.y1 = (last.low + last.high) / 2;
        next.push(last);
      } else {
        const box = { u0: i * b.dx, u1: (i + 1) * b.dx, y0, y1 };
        out.push(box);
        next.push({ box, low: y1, high: y1 });
      }
    }
    open = next;
  }
  return out;
}
