/**
 * What rain and fire leave of an earthen house (P-069, WP-2.209): mud walls do not fall in beams
 * and boards but melt, into thick rounded stumps, high at the corners and gone where a door was,
 * with heaps of their own earth at the foot. A body walks round the stumps and over what is low,
 * so what stops it follows the drawn crest (`d.outside`).
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { skirtOf, type V3 } from './composeTypes';
import { alongRun, onRun, runOf, type Draft, type Run } from './composeDraft';
import type { MainDoor, WallPiece, Walls } from './composeWalls';
import { bareStretches, COURT_LINE, COURT_THICK, type Court } from './grammarCourts';
import { massesOf, rectOf, SIDES, type Rect } from './grammarMasses';
import { quatMul, turn, UPRIGHT } from './warp';

/** A melted wall's thickness (m) and what it is at its foot more. */
const THICK = 0.46;
const FOOT = 0.16;
/** Under this a stump is only a swelling of the ground (m). */
const LOW = 0.1;

const smooth = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** A height along a run: knots every 1.5 m, no two far apart, higher toward its ends, nothing at a breach. */
function crest(
  length: number,
  most: number,
  ends: readonly [number, number],
  holes: readonly (readonly [number, number])[],
  left: number,
  r: Rng,
): (s: number) => number {
  const n = Math.max(2, Math.round(length / 1.5));
  const knots = Array.from({ length: n + 1 }, () => most * (0.12 + left * r.nextFloat()));
  knots[0] = ends[0];
  knots[n] = ends[1];
  for (let i = 1; i < n; i++)
    knots[i] = 0.4 * knots[i]! + 0.3 * (knots[i - 1]! + knots[Math.min(n - 1, i + 1)]!);
  // A long wall has a breach of its own somewhere.
  if (length > 5 && r.chance(0.7)) knots[2 + r.int(Math.max(1, n - 3))] = 0;
  return (s) => {
    // Level for a hand's breadth at the piers.
    const t = (Math.max(0, Math.min(length, s * 1.06 - 0.03 * length)) / length) * n;
    const i = Math.min(n - 1, Math.floor(t));
    let h = knots[i]! + (knots[i + 1]! - knots[i]!) * smooth(t - i);
    for (const [a, b] of holes) h *= smooth((Math.max(a - s, s - b) + 0.05) / 0.7);
    return h;
  };
}

/** Sections of a stump, from its outer foot over the crest to its inner foot: (off, share of h). */
const SECTIONS: readonly (readonly (readonly [number, number])[])[] = [
  [
    [FOOT, 0],
    [0.05, 0.3],
    [-0.02, 0.72],
    [-0.1, 0.93],
    [-THICK / 2, 1],
    [0.1 - THICK, 0.93],
    [0.02 - THICK, 0.72],
    [-0.05 - THICK, 0.3],
    [-FOOT - THICK, 0],
  ],
  [
    [FOOT, 0],
    [-0.01, 0.7],
    [-THICK / 2, 1],
    [0.01 - THICK, 0.7],
    [-FOOT - THICK, 0],
  ],
  [
    [FOOT, 0],
    [-THICK / 2, 1],
    [-FOOT - THICK, 0],
  ],
];
const STEP = [0.5, 1.5, 4] as const;

/** One melted wall along a run: its surface at three levels and its boxes. */
function stump(
  d: Draft,
  run: Run,
  high: (s: number) => number,
  foot: number,
  low: number,
  thick = THICK,
): void {
  const k = thick / THICK;
  SECTIONS.forEach((section, lod) => {
    const n = Math.max(1, Math.round(run.length / STEP[lod]!));
    const row = (i: number): V3[] => {
      const s = (i / n) * run.length;
      const h = Math.max(0, high(s));
      // It leans and swells as it was laid, more where it is high.
      const sway = 0.05 * exact.sin(s * 1.9 + run.x * 3 + run.z) * smooth(h);
      return section.map(([off, up]) =>
        onRun(run, s, foot + h * up - (up === 0 ? 0.04 : 0), off * k + sway * up),
      );
    };
    // Where it breaks off beside no pier or wall it is earth through and through.
    const end = (i: number) => {
      if (high((i / n) * run.length) <= LOW) return;
      const points = i ? row(i) : row(i).reverse();
      d.face(points.flat(), 'plaster', { cut: 0, lods: 1 << lod, shade: 0.94 });
    };
    end(0);
    end(n);
    let a = row(0);
    for (let i = 1; i <= n; i++) {
      const b = row(i);
      const tall = high(((i - 1) / n) * run.length) + high((i / n) * run.length);
      if (tall > LOW)
        for (let q = 0; q + 1 < section.length; q++) {
          const at = [a[q]!, b[q]!, b[q + 1]!, a[q + 1]!];
          d.face(at.flat(), 'plaster', {
            cut: 0,
            lods: 1 << lod,
            shade: 0.9 + 0.14 * section[q + 1]![1],
            normals: [q, q, q + 1, q + 1].flatMap((j) => roundOff(run, section, j)),
          });
        }
      a = b;
    }
  });
  // Boxes as high as the crest is over each: low ones are stepped on.
  const m = Math.max(1, Math.round(run.length / 0.6));
  for (let i = 0; i < m; i++) {
    const [s0, s1] = [(i * run.length) / m, ((i + 1) * run.length) / m];
    const h = high((s0 + s1) / 2) * 0.94;
    if (h > LOW) d.solid('ruin', 'step', run, s0, s1, 0.02 - thick, -0.02, low, foot + h);
  }
}

/** The way a section looks at its `j`th point, round over the crest. */
function roundOff(run: Run, section: readonly (readonly [number, number])[], j: number): V3 {
  const t = j / (section.length - 1);
  const [c, s] = [exact.cos(Math.PI * t), exact.sin(Math.PI * t)];
  // Upright faces look out, not up.
  const up = s * s * (section[j]![1] > 0.85 ? 1 : 0.35);
  const l = 1 / Math.sqrt(c * c + up * up);
  return [run.out[0] * c * l, up * l, run.out[2] * c * l];
}

const reachOfDoor = (door: { s: number; width: number }): [number, number] => [
  door.s - door.width / 2,
  door.s + door.width / 2,
];

/** Draws a fallen house. Returns the way in from the street where a court has one. */
export function composeRuin(d: Draft, w: Walls): MainDoor | null {
  const r = d.rng.fork('ruin');
  const all = massesOf(d.shape);
  const { court, drop } = d.shape;
  const burnt = d.house.state === 'burnt';
  const left = burnt ? 0.62 : 0.5;
  const low = -drop - skirtOf(d.house);
  for (const m of all) {
    const l = rectOf({ ...m, levels: [m.levels[0]!] });
    const most = m.levels[0]!.h;
    // Every corner is one height for the two walls that meet there.
    const corners = [0, 1, 2, 3].map(() => most * r.range(0.25, 0.2 + left));
    const cornerAt = (x: number, z: number) =>
      corners[(x > (l.x0 + l.x1) / 2 ? 1 : 0) + (z > (l.z0 + l.z1) / 2 ? 2 : 0)]!;
    /** Whether a corner stands clear of the other blocks: such a one has a pier. */
    const free = (x: number, z: number) =>
      all.every((o) => {
        const q = rectOf(o);
        return o === m || x < q.x0 - 0.1 || x > q.x1 + 0.1 || z < q.z0 - 0.1 || z > q.z1 + 0.1;
      });
    for (const side of SIDES)
      for (const [a, b] of bareStretches(all, m, side, 0.1)) {
        // Its ends run into the piers at the corners.
        const [lo, hi] = side === 'front' || side === 'back' ? [l.x0, l.x1] : [l.z0, l.z1];
        const run = runOf(l, side, a < lo + 0.05 ? a + 0.3 : a, b > hi - 0.05 ? b - 0.3 : b);
        if (run.length < 0.4) continue;
        const holes: [number, number][] = [];
        for (const p of w.pieces)
          if (p.mass === m && p.story === 0 && p.run.side === side)
            for (const h of p.holes) {
              const at = onRun(p.run, h.s, 0);
              const s = alongRun(run, run.ax[0] !== 0 ? at[0] : at[2]);
              holes.push(reachOfDoor({ s, width: h.width * 0.55 }));
            }
        const [p0, p1] = [onRun(run, 0, 0), onRun(run, run.length, 0)];
        // Where it ended at another block it has slid down.
        const at = (x: number, z: number) => {
          const [cx, cz] = [x - l.x0 < l.x1 - x ? l.x0 : l.x1, z - l.z0 < l.z1 - z ? l.z0 : l.z1];
          const near = Math.abs(x - cx) < 0.5 && Math.abs(z - cz) < 0.5;
          return near && free(cx, cz) ? cornerAt(x, z) : 0;
        };
        const ends = [at(p0[0], p0[2]), at(p1[0], p1[2])] as const;
        stump(d, run, crest(run.length, most, ends, holes, left, r), 0, low);
      }
    // The corners' own rounded piers.
    for (const x of [l.x0, l.x1])
      for (const z of [l.z0, l.z1]) {
        if (free(x, z)) pier(d, x, z, 0.36, l, 0, cornerAt(x, z) + 0.04, r);
      }
    floorOf(d, l, 0.02, low, 0.8);
    fallen(d, l, 0.02, burnt, most, r);
  }
  // Heaps of what came down, against the walls inside and out.
  for (const m of all) {
    const l = rectOf(m);
    const n = Math.max(3, Math.round((l.x1 - l.x0 + l.z1 - l.z0) / 2.6));
    for (let i = 0; i < n; i++) {
      const side = SIDES[r.int(4)]!;
      const run = runOf(l, side);
      const s = r.range(0.7, Math.max(0.8, run.length - 0.7));
      const inside = r.chance(0.5);
      const off = inside ? -THICK - r.range(0.25, 0.6) : r.range(0.1, 0.3);
      if (nearDoor(w, m, side, run, s) || (!inside && drop > 0.6)) continue;
      const k = r.range(0.9, 1.6);
      const y = inside ? 0 : side === 'front' ? -d.shape.front : -drop;
      heap(d, onRun(run, s, y - 0.03, off), k, r);
    }
  }
  return court ? ruinedCourt(d, court, low, left, r) : null;
}

const nearDoor = (w: Walls, m: WallPiece['mass'], side: string, run: Run, s: number): boolean =>
  w.pieces.some(
    (p) =>
      p.mass === m &&
      p.story === 0 &&
      p.run.side === side &&
      p.holes.some((h) => {
        const at = onRun(p.run, h.s, 0);
        return Math.abs(alongRun(run, run.ax[0] !== 0 ? at[0] : at[2]) - s) < 1.9;
      }),
  );

function heap(d: Draft, at: V3, k: number, r: Rng): void {
  const { size } = d.part('heap-mud').info;
  const tall = k * r.range(0.7, 1.1);
  d.put('heap-mud', at, quatMul(turn(1, r.range(0, 6.2)), UPRIGHT), [k, tall, k], r);
  const half = size[0] * k * 0.24;
  const top = at[1] + size[1] * tall * 0.62;
  d.outside.push({
    what: 'heap',
    cls: 'step',
    x: at[0],
    z: at[2],
    halfX: half,
    halfZ: half,
    base: at[1] - 0.3,
    top,
  });
}

/** A rounded pier in the corner of a rectangle, its middle `inset` m inside. */
function pier(
  d: Draft,
  x: number,
  z: number,
  inset: number,
  l: Rect,
  y: number,
  h: number,
  r: Rng,
): void {
  const { size } = d.part('court-wall-post').info;
  const cx = x + (x < (l.x0 + l.x1) / 2 ? inset : -inset);
  const cz = z + (z < (l.z0 + l.z1) / 2 ? inset : -inset);
  const k = (inset * 2 + 0.12) / size[0];
  d.put('court-wall-post', [cx, y - 0.03, cz], UPRIGHT, [k, h / size[1], k], r);
  d.outside.push({
    what: 'ruin',
    cls: 'step',
    x: cx,
    z: cz,
    halfX: inset,
    halfZ: inset,
    base: y - 0.5,
    top: y + h * 0.95,
  });
}

function floorOf(d: Draft, l: Rect, y: number, low: number, shade: number): void {
  const [x0, x1, z0, z1] = [l.x0 + 0.05, l.x1 - 0.05, l.z0 + 0.05, l.z1 - 0.05];
  d.face([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], 'earth', { cut: 2.4, lods: 7, shade });
  d.outside.push({
    what: 'floor',
    cls: 'step',
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    halfX: (x1 - x0) / 2,
    halfZ: (z1 - z0) / 2,
    base: low,
    top: y,
  });
}

/** A few of the roof's poles, one end on a stump: a fire leaves some black, the years hardly any. */
function fallen(d: Draft, l: Rect, y: number, burnt: boolean, most: number, r: Rng): void {
  const n = burnt ? 2 + r.int(3) : r.int(2);
  for (let i = 0; i < n; i++) {
    const deep = Math.min(l.z1 - l.z0, l.x1 - l.x0);
    const long = r.range(1.6, Math.min(3.2, deep * 0.75));
    const tilt = r.range(0.03, Math.min(0.32, (most * 0.3) / long));
    const x = r.range(l.x0 + 1.4, l.x1 - 1.4);
    const z = r.range(l.z0 + 1.2, l.z1 - 1.2);
    d.box(
      'beam',
      'post',
      [x, y + 0.07 + (exact.sin(tilt) * long) / 2, z],
      [long / 2, 0.075, 0.075],
      {
        turn: quatMul(turn(1, r.range(0, Math.PI)), turn(2, tilt)),
        chamfer: 0.03,
        ...(burnt ? { tint: '#2A2320' } : {}),
      },
    );
  }
}

/** A court's wall as it stands in part, and the gap where its gate was. */
function ruinedCourt(d: Draft, c: Court, low: number, left: number, r: Rng): MainDoor {
  const line: Rect = {
    x0: c.x0 + COURT_LINE,
    x1: c.x1 - COURT_LINE,
    z0: c.z0,
    z1: c.z1 - COURT_LINE,
  };
  floorOf(d, line, c.floor, low, 1);
  const end = c.high * r.range(0.3, 0.8);
  const { main, front } = d.shape;
  let gate: MainDoor | null = null;
  for (const q of c.walls) {
    const run = runOf(
      line,
      q.side,
      q.from + (q.corner[0] ? 0.25 : 0),
      q.to - (q.corner[1] ? 0.25 : 0),
    );
    if (run.length < 0.3) continue;
    const holes: [number, number][] = [];
    if (q.side === 'front') {
      const s = alongRun(run, c.gate);
      holes.push([s - 0.9, s + 0.9]);
      const anchor = {
        at: onRun(run, s, c.floor),
        out: run.out,
        width: 1.8,
        height: c.high,
        main: true,
        ground: -front,
        open: true,
        part: -1,
      };
      const level = { ...rectOf(main), y0: c.floor, h: c.high, kind: main.levels[0]!.kind };
      const piece: WallPiece = {
        run,
        mass: main,
        level,
        story: 0,
        bays: [],
        taken: [],
        blank: false,
        holes: [],
        inner: false,
      };
      gate = { piece, s, width: 1.8, height: c.high, anchor };
    }
    const crestOf = crest(run.length, c.high, [end, end], holes, left + 0.2, r);
    stump(d, run, crestOf, c.floor, low, COURT_THICK);
    if (q.side === 'front')
      ([0, 1] as const).forEach((i) => {
        if (q.corner[i]) pier(d, i ? q.to : q.from, line.z1, 0.28, line, c.floor, end + 0.04, r);
      });
    for (let i = 0; i < Math.round(run.length / 4); i++) {
      const s = r.range(0.6, Math.max(0.7, run.length - 0.6));
      if (holes.some(([a, b]) => s > a - 1 && s < b + 1)) continue;
      const off = -COURT_THICK - r.range(0.3, 0.6);
      heap(d, onRun(run, s, c.floor - 0.03, off), r.range(0.7, 1.1), r);
    }
  }
  return gate!;
}
