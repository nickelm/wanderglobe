/**
 * The waves that break on a shore (docs/water/water-surface.md), as functions of the clock and of
 * the place: how far off the tide's own shoreline lies (`shoreField.ts`), how deep the water is and
 * how strong the sea's waves run on that coast.
 *
 * A wave is a row along the shore. Rows follow each other every `period` seconds; each one shortens
 * and slows as it comes in, steepens, breaks where the water is about as deep as it is high, and
 * runs up the beach as a thin tongue that drains back before the next. The tongues go by the
 * phase at the shore itself, one part of it from the shallows to their rim. Rows are numbered by the
 * whole part of their phase, and the number gives each its own strength, higher along some stretches
 * of the shore than along others. A row keeps its number all the way in, and between two rows every
 * height is 0: nothing jumps where the number changes.
 *
 * All of it is written twice, in TypeScript for the tests and in TSL for both stages of the sheet's
 * material. Nothing reads a texture.
 */
import type { Node } from 'three/webgpu';
import { clamp, float, floor, fract, log, max, min, mix, sin, smoothstep } from 'three/tsl';
import { SHEET } from './sheetMesh';

type F = Node<'float'>;
type V2 = Node<'vec2'>;

export const BREAKERS = {
  /** Seconds from one row to the next. */
  period: 6.5,
  /** A row's length (m) at the shore, and what it is longer by per meter off it. */
  length: [8.5, 0.16] as const,
  /** The rows rise from nothing at the first distance (m) and are whole at the second. */
  far: [112, 45] as const,
  /** A row's height at the break (m) per meter of the coast's own waves, and the most. */
  height: 0.17,
  most: 0.75,
  /** The share of it in calm air, what wind adds, and the winds (m/s) from which and up to which. */
  calm: 0.7,
  windy: 0.6,
  wind: [3, 14] as const,
  /** No wave stands higher over the water than this share of its depth. */
  limit: 0.7,
  /** Height over depth from which a row breaks, and where it is all white. */
  breaks: [0.3, 0.8] as const,
  /** The share of a row's length its front takes: far out, and where it breaks. */
  front: [0.38, 0.24] as const,
  /** The mesh's own front: too steep a one would jump from vertex to vertex. */
  meshFront: 0.38,
  /** The mesh carries the rows' height to the first distance from the eye (m), none past the second. */
  raised: [90, 240] as const,
  /** The water runs up the beach by this share of the rows' height, over at most so many meters. */
  runUp: 0.6,
  tongue: 6,
  /** The part of the period it runs up in. */
  up: 0.42,
  /** Water within the first distance (m) of the shore rises with the tongue, none past the second. */
  shallows: [2, 14] as const,
  /** A pixel longer than the first share of a row's length begins to lose it. */
  seen: [0.12, 0.34] as const,
};

/**
 * What bends the rows and parts them into stretches: long waves along the texture coordinates, in
 * whole numbers per period, as the swell's (`SWELLS`). `share` is in rows for the bends.
 */
export const ROW_BENDS = [
  { n: [13, -19], share: 0.3, phase: 0.7 },
  { n: [47, 31], share: 0.1, phase: 3.9 },
] as const;
export const ROW_STRETCHES = [
  { n: [17, 23], share: 0.32 },
  { n: [41, -31], share: 0.18 },
] as const;
/** The tongues' own lobes. */
export const ROW_LOBES = [{ n: [211, 157], share: 0.25 }] as const;
/** From one row to the next its strength and its stretches go on by these parts of a turn. */
const TURNS = [0.618034, 0.754878, 0.56984] as const;

interface Along {
  n: readonly [number, number];
  share: number;
}
const PER = (2 * Math.PI) / SHEET.period;
const step01 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const part = (x: number) => x - Math.floor(x);

/** A row's height at the break (m) on a coast with waves of `coast` m, at a wind (m/s). */
export function rowHeight(coast: number, wind: number): number {
  const b = BREAKERS;
  const gain = b.calm + b.windy * step01(b.wind[0], b.wind[1], wind);
  return Math.min(b.most, b.height * coast * gain);
}

/**
 * How many rows lie between a place `x` m off the shore and the shore. Past it they go on evenly:
 * the shore is known to a few meters only, and water that stands behind it has its rows too.
 */
export function rowsTo(x: number): number {
  const [a, b] = BREAKERS.length;
  return x > 0 ? Math.log(1 + (b * x) / a) / b : x / a;
}

/** A row's phase: its whole part is the row's number, 0 its foot on the shore's side. */
export function rowPhase(x: number, s: number, t: number, clock: number): number {
  let p = clock / BREAKERS.period + rowsTo(x);
  for (const { n, share, phase } of ROW_BENDS)
    p += share * Math.sin((n[0] * s + n[1] * t) * PER + phase);
  return p;
}

const along = (list: readonly Along[], row: number, s: number, t: number) => {
  let h = 0;
  list.forEach(({ n, share }, i) => {
    const turn = part(row * TURNS[i + 1]!) * 2 * Math.PI;
    h += share * Math.sin((n[0] * s + n[1] * t) * PER + turn);
  });
  return h;
};

/** How strong row number `row` is at (s, t), 0 to 1. */
export function rowStrength(row: number, s: number, t: number): number {
  const own = 0.6 + 0.4 * part(row * TURNS[0]);
  return own * (0.3 + 0.7 * step01(0.1, 0.8, 0.5 + along(ROW_STRETCHES, row, s, t)));
}

/** The shape of a row over the parts of its phase, 0 to 1, with its crest at `front`. */
export function rowShape(u: number, front: number): number {
  return u < front ? step01(0, front, u) : 1 - step01(front, 1, u);
}

/** How a row of height `height` (m) stands in water `depth` m deep, `x` m off the shore. */
export function rowIn(
  height: number,
  depth: number,
  x: number,
): { height: number; broken: number } {
  const b = BREAKERS;
  const h = height * step01(-b.far[0], -b.far[1], -x);
  return {
    height: Math.min(h, b.limit * Math.max(0, depth)),
    broken: step01(b.breaks[0], b.breaks[1], h / (Math.max(0, depth) + 0.05)),
  };
}

/** The highest the water runs up the beach (m) for rows `height` m high; `run` m per m of rise. */
export function runUpMost(height: number, run: number): number {
  return Math.min(BREAKERS.runUp * height, BREAKERS.tongue / Math.max(run, 1));
}

/** How far up the tongue of a row has got, 0 to 1. */
export function runUpShape(u: number): number {
  const { up } = BREAKERS;
  if (u < up) return (u / up) * (2 - u / up);
  return 1 - step01(up, 1, u);
}

/** The share of `runUpMost` a row's tongue reaches at (s, t). */
export function tongueStrength(row: number, s: number, t: number): number {
  return rowStrength(row, s, t) * (0.75 + along(ROW_LOBES, row, s, t));
}

// The same in TSL.

const PERN = float(PER);
const row2 = (n: readonly [number, number], st: V2): F =>
  st.x.mul(n[0]).add(st.y.mul(n[1])).mul(PERN) as F;

export function rowHeightNode(coast: F, wind: F): F {
  const b = BREAKERS;
  const gain = smoothstep(b.wind[0], b.wind[1], wind).mul(b.windy).add(b.calm);
  return min(coast.mul(gain).mul(b.height), b.most) as F;
}

/** A row's length (m) at `x` m off the shore. */
export const rowLengthNode = (x: F): F =>
  max(x, 0).mul(BREAKERS.length[1]).add(BREAKERS.length[0]) as F;

export function rowPhaseNode(x: F, st: V2, clock: F): F {
  const [a, b] = BREAKERS.length;
  const rows = log(
    max(x, 0)
      .mul(b / a)
      .add(1),
  )
    .div(b)
    .add(min(x, 0).div(a));
  let p = clock.div(BREAKERS.period).add(rows) as F;
  for (const { n, share, phase } of ROW_BENDS)
    p = p.add(sin(row2(n, st).add(phase)).mul(share)) as F;
  return p;
}

const alongNode = (list: readonly Along[], row: F, st: V2): F => {
  let h = float(0) as F;
  list.forEach(({ n, share }, i) => {
    const turn = fract(row.mul(TURNS[i + 1]!)).mul(2 * Math.PI);
    h = h.add(sin(row2(n, st).add(turn)).mul(share)) as F;
  });
  return h;
};

export const rowStrengthNode = (row: F, st: V2): F =>
  fract(row.mul(TURNS[0]))
    .mul(0.4)
    .add(0.6)
    .mul(
      smoothstep(0.1, 0.8, alongNode(ROW_STRETCHES, row, st).add(0.5))
        .mul(0.7)
        .add(0.3),
    ) as F;

export const tongueStrengthNode = (strength: F, row: F, st: V2): F =>
  strength.mul(alongNode(ROW_LOBES, row, st).add(0.75)) as F;

/** A row's shape and its slope over the phase. */
export function rowShapeNode(u: F, front: F): { shape: F; slope: F } {
  const rise = clamp(u.div(front), 0, 1);
  const fall = clamp(float(1).sub(u).div(float(1).sub(front)), 0, 1);
  const before = u.lessThan(front);
  const part = before.select(rise, fall).toVar();
  const long = before.select(front, front.sub(1));
  return {
    shape: part.mul(part).mul(part.mul(-2).add(3)) as F,
    slope: part.mul(float(1).sub(part)).mul(6).div(long) as F,
  };
}

export function rowInNode(height: F, depth: F, x: F): { height: F; broken: F } {
  const b = BREAKERS;
  const h = height.mul(smoothstep(-b.far[0], -b.far[1], x.negate()));
  const deep = max(depth, 0);
  return {
    height: min(h, deep.mul(b.limit)) as F,
    broken: smoothstep(b.breaks[0], b.breaks[1], h.div(deep.add(0.05))) as F,
  };
}

export const runUpMostNode = (height: F, run: F): F =>
  min(height.mul(BREAKERS.runUp), float(BREAKERS.tongue).div(max(run, 1))) as F;

export function runUpShapeNode(u: F): F {
  const { up } = BREAKERS;
  const r = u.div(up);
  return u.lessThan(up).select(r.mul(float(2).sub(r)), float(1).sub(smoothstep(up, 1, u))) as F;
}

/** A row's number and the part of its phase. */
export const rowOf = (phase: F): { row: F; u: F } => ({
  row: floor(phase) as F,
  u: fract(phase) as F,
});

/**
 * White water on a row, 0 to 1, over the brush's tone there (0 to 1): its front, wider and whole
 * where the row is strong, with an edge as ragged as the strokes, and the lace it leaves.
 */
export function rowFoamNode(u: F, front: F, broken: F, strength: F, tone: F): F {
  const ragged = u.add(tone.sub(0.5).mul(0.16)).toVar();
  const crest = smoothstep(0.04, front.mul(0.7), ragged)
    .mul(float(1).sub(smoothstep(front.mul(0.85), front.add(strength.mul(0.2).add(0.03)), ragged)))
    .mul(smoothstep(0.18, 0.55, strength))
    .toVar();
  const torn = smoothstep(0.4, 1, crest.mul(0.62).add(tone.mul(0.45)));
  // Behind the front the foam opens and is gone before the next row's foot.
  const gone = clamp(u.sub(front).div(float(1).sub(front)), 0, 1);
  const from = mix(float(0.36), float(0.85), gone);
  const lace = smoothstep(from, from.add(0.3), tone)
    .mul(smoothstep(0.15, 0.5, strength))
    .mul(smoothstep(front.mul(0.8), front, u))
    .mul(float(1).sub(gone.mul(gone)));
  return clamp(max(crest.mul(torn), lace.mul(0.75)).mul(broken), 0, 1) as F;
}
