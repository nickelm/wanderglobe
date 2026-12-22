/**
 * Shoes of our own (P-051): a sole cut to the foot's outline and an upper that rises from it to
 * the shin. A shoe is a stack of level slices. Each slice is the outline, bridged and evened out,
 * of all flesh that lies higher, so the upper only narrows on its way up and shows no toes.
 */
import type { Shoe } from './garmentSpec';
import { stripOf, stripUv } from './specTexture';

/** A piece before its normals and weights. */
export interface RawPiece {
  position: number[];
  heavy: number[];
  uv: number[];
  index: number[];
  /** What a hard edge divides. */
  groups: number[];
}

/** Directions the outlines are measured in. */
const TURNS = 72;
/** No further apart than this lie the points a slice is measured from (m). */
const DENSE = 0.004;

/** The outline of a slice: how far it reaches in each direction, seen from the foot's middle. */
type Outline = Float64Array;

/** Points of a surface no further apart than `DENSE`, as x, y, z. */
function densePoints(position: ArrayLike<number>, index: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const p = [0, 1, 2].map((c) => [0, 1, 2].map((k) => position[index[t + c] * 3 + k]));
    const far = Math.max(
      ...[0, 1, 2].map((c) => Math.hypot(...p[c].map((v, k) => v - p[(c + 1) % 3][k]))),
    );
    const n = Math.max(1, Math.ceil(far / DENSE));
    for (let i = 0; i <= n; i++)
      for (let j = 0; i + j <= n; j++)
        for (let k = 0; k < 3; k++)
          out.push(p[0][k] + (i / n) * (p[1][k] - p[0][k]) + (j / n) * (p[2][k] - p[0][k]));
  }
  return out;
}

/** The slices of one foot at one build. */
class Slices {
  private readonly points: number[];
  private readonly made = new Map<number, Outline>();

  constructor(
    position: ArrayLike<number>,
    index: ArrayLike<number>,
    readonly middle: readonly [number, number],
    private readonly out: number,
  ) {
    this.points = densePoints(position, index);
  }

  private raw(y: number): Outline {
    const far = new Float64Array(TURNS);
    const p = this.points;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 1] < y - this.out) continue;
      const [x, z] = [p[i] - this.middle[0], p[i + 2] - this.middle[1]];
      for (let a = 0; a < TURNS; a++) {
        const angle = (a / TURNS) * 2 * Math.PI;
        far[a] = Math.max(far[a], x * Math.sin(angle) + z * Math.cos(angle));
      }
    }
    return far;
  }

  /** The outline at a height: evened out over the turns and over the heights about it. */
  at(y: number): Outline {
    const ready = this.made.get(y);
    if (ready) return ready;
    const mean = new Float64Array(TURNS);
    for (const d of [-0.006, 0, 0.006]) this.raw(y + d).forEach((v, a) => (mean[a] += v / 3));
    const lie = this.raw(y);
    const even = mean.map((_, a) => {
      let [sum, w] = [0, 0];
      for (let k = -4; k <= 4; k++) {
        const c = 1 - Math.abs(k) / 5;
        sum += c * Math.max(mean[(a + k + TURNS) % TURNS], lie[(a + k + TURNS) % TURNS]);
        w += c;
      }
      return sum / w + this.out;
    });
    this.made.set(y, even);
    return even;
  }

  /** The place on a slice whose way out has this angle; 0 is at the toes. */
  place(y: number, angle: number, more = 0): [number, number, number] {
    const o = this.at(y);
    const at = (a: number) => {
      const r = ((a / (2 * Math.PI)) % 1) * TURNS + TURNS;
      const [i, f] = [Math.floor(r), r - Math.floor(r)];
      return (1 - f) * o[i % TURNS] + f * o[(i + 1) % TURNS];
    };
    const h = at(angle) + more;
    const step = (2 * Math.PI) / TURNS;
    const slope = (at(angle + step) - at(angle - step)) / (2 * step);
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    return [this.middle[0] + h * s + slope * c, y, this.middle[1] + h * c - slope * s];
  }
}

/** Angles round the foot, half by turn and half by length, so ends and sides both have corners. */
function corners(slices: Slices, y: number, count: number): { angle: number; along: number }[] {
  const n = 288;
  const turn = (i: number) => (i / n) * 2 * Math.PI;
  const length = [0];
  for (let i = 0; i < n; i++) {
    const [p, q] = [slices.place(y, turn(i)), slices.place(y, turn(i + 1))];
    length.push(length[i] + Math.hypot(p[0] - q[0], p[2] - q[2]));
  }
  const key = (i: number) => 0.5 * (i / n) + (0.5 * length[i]) / length[n];
  return Array.from({ length: count + 1 }, (_, k) => {
    let i = 0;
    while (i < n - 1 && key(i + 1) < k / count) i++;
    const f = (k / count - key(i)) / (key(i + 1) - key(i));
    return { angle: turn(i + f), along: length[i] + f * (length[i + 1] - length[i]) };
  });
}

/** Heights of the upper's rings over the sole, as shares of the way to its top. */
const RISES = [
  [0, 0.05, 0.1, 0.155, 0.22, 0.3, 0.4, 0.52, 0.7, 1],
  [0, 0.1, 0.2, 0.32, 0.55, 1],
  [0, 0.18, 0.4, 1],
];
const SIDES = [1, 0.6, 0.4];

/**
 * One shoe. `builds` holds the flesh and what is worn on it at both builds, `middle` is under the
 * ankle and `top` where the upper ends (m).
 */
export function buildShoe(
  piece: Shoe,
  level: 0 | 1 | 2,
  builds: readonly { position: ArrayLike<number>; index: ArrayLike<number> }[],
  middle: readonly [number, number],
  top: number,
): RawPiece {
  const slices = builds.map((b) => new Slices(b.position, b.index, middle, piece.out));
  const sole = piece.sole;
  const count = Math.max(7, Math.round(piece.sides * SIDES[level]));
  const cols = corners(slices[0], sole.height, count);
  const out: RawPiece = { position: [], heavy: [], uv: [], index: [], groups: [] };
  let group = 0;
  /** Rings of one stuff, from below upward. */
  const run = (
    rings: readonly { y: number; more: number; tone: number; slice?: number }[],
    look: Pick<Shoe, 'look' | 'dye'>,
  ) => {
    const strip = stripOf(look.look, look.dye);
    const start = out.position.length / 3;
    for (const r of rings)
      for (const c of cols) {
        [out.position, out.heavy].forEach((list, b) => {
          const p = slices[b].place(r.slice ?? r.y, c.angle, r.more);
          list.push(p[0], r.y, p[2]);
        });
        out.uv.push(...stripUv(strip, c.along, r.tone));
        out.groups.push(group);
      }
    const wide = cols.length;
    for (let i = 0; i + 1 < rings.length; i++)
      for (let k = 0; k + 1 < wide; k++) {
        const a = start + i * wide + k;
        out.index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide);
      }
    group++;
  };
  const { height, out: welt } = sole;
  const from = level === 2 ? BOTTOM : height;
  const slice = height;
  run(
    RISES[level].map((s, i, all) => {
      const y = from + s * (top - from);
      return { y, more: 0, tone: 0.3 + (0.45 * i) / (all.length - 1), slice: Math.max(y, slice) };
    }),
    piece,
  );
  if (level < 2) {
    if (level === 0)
      run(
        [
          { y: height, more: welt, tone: 0.95, slice },
          { y: height, more: -0.004, tone: 0.5, slice },
        ],
        sole,
      );
    run(
      [
        { y: BOTTOM, more: welt - 0.001, tone: 0.2, slice },
        { y: height, more: level === 0 ? welt : 0, tone: 0.6, slice },
      ],
      sole,
    );
  }
  // The tread: a fan, for the outline has no hollows.
  const strip = stripOf(sole.look, sole.dye);
  const start = out.position.length / 3;
  for (const c of cols.slice(0, -1)) {
    [out.position, out.heavy].forEach((list, b) => {
      const p = slices[b].place(slice, c.angle, level < 2 ? welt - 0.001 : 0);
      list.push(p[0], BOTTOM, p[2]);
    });
    out.uv.push(...stripUv(strip, c.along, 0.25));
    out.groups.push(group);
  }
  for (let k = 1; k + 1 < count; k++) out.index.push(start, start + k + 1, start + k);
  return out;
}

/** The lowest a sole reaches (m): no lower than the packs' boots have it. */
const BOTTOM = -0.002;
