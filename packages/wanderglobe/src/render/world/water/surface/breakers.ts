/**
 * The waves that break on a shore (docs/water/water-surface.md), as functions of the clock and of
 * the place: how far off the tide's own shoreline lies (`shoreField.ts`), how deep the water is and
 * how strong the sea's waves run on that coast.
 *
 * A wave is a row along the shore. Rows follow each other every `period` seconds; each one shortens
 * and slows as it comes in, steepens, breaks where the water is about as deep as it is high, and
 * runs up the beach as a thin tongue that drains back before the next. The tongues go by the
 * phase at the shore itself, one part of it from the shallows to their rim. Rows are numbered by the
 * whole part of their phase, and the number gives each its own strength: it stands along stretches
 * of some 40 to 120 m, tapers to nothing at their ends, and leaves gaps where the water stays low,
 * each row's stretches beside those of the row before. A row keeps its number all the way in, and between two rows every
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
  period: 8.5,
  /** A row's length (m) at the shore, and what it is longer by per meter off it. */
  length: [15, 0.24] as const,
  /** The rows rise from nothing at the first distance (m) and are whole at the second. */
  far: [SHEET.rows, 130] as const,
  /** A row's height at the break (m) per meter of the coast's own waves, and the most. */
  height: 1,
  most: 3.2,
  /** The share of it in calm air, what wind adds, and the winds (m/s) from which and up to which. */
  calm: 0.5,
  windy: 0.5,
  wind: [3, 14] as const,
  /** No wave stands higher over the water than this share of its depth. */
  limit: 1.05,
  /** Height over depth from which a row's crest spills, and where white water covers its front. */
  spills: [0.35, 0.7] as const,
  breaks: [0.9, 1.9] as const,
  /** Where in its phase a row's crest stands: a flat trough and the front before it, then its back. */
  crest: 0.42,
  /**
   * The front's width: meters, and meters per meter of the row's height; at least so many meters,
   * and more per meter from the eye, as the mesh's cells grow: a steeper one would jump from vertex
   * to vertex. And the most of a row's length it takes.
   */
  front: [0.8, 1.9] as const,
  frontLeast: [2.2, 0.024] as const,
  frontMost: 0.36,
  /** The mesh carries the rows' height to the first distance from the eye (m), none past the second. */
  raised: [280, 560] as const,
  /** The water runs up the beach by this share of the rows' height, over at most so many meters. */
  runUp: 0.24,
  tongue: 9,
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
  { n: [18, 25], share: 0.3 },
  { n: [29, -21], share: 0.27 },
] as const;
/** The sum of them, from 0 to 1, under which a row is flat, and from which it stands in full. */
const STANDS = [0.22, 0.86] as const;
/** The tongues' own lobes. */
export const ROW_LOBES = [{ n: [211, 157], share: 0.25 }] as const;
/** From one row to the next its strength and its stretches go on by these parts of a turn. */
const TURNS = [0.754878, 0.618034, 0.43016] as const;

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
  const own = 0.75 + 0.25 * part(row * TURNS[0]);
  return own * step01(STANDS[0], STANDS[1], 0.5 + along(ROW_STRETCHES, row, s, t));
}

/** The share of its length that the front of a row `height` m high takes, `away` m from the eye. */
export function rowFront(height: number, x: number, away: number): number {
  const b = BREAKERS;
  const wide = Math.max(b.front[0] + b.front[1] * height, b.frontLeast[0] + b.frontLeast[1] * away);
  return Math.min(b.frontMost, wide / (b.length[0] + b.length[1] * Math.max(x, 0)));
}

/** The shape of a row over the parts of its phase, 0 to 1: flat, up its `front`, and down its back. */
export function rowShape(u: number, front: number): number {
  const { crest } = BREAKERS;
  return u < crest ? step01(crest - front, crest, u) : 1 - step01(crest, 1, u);
}

/** How a row of height `height` (m) stands in water `depth` m deep, `x` m off the shore. */
export function rowIn(
  height: number,
  depth: number,
  x: number,
): { height: number; broken: number; spilling: number } {
  const b = BREAKERS;
  const h = height * step01(-b.far[0], -b.far[1], -x);
  return {
    height: Math.min(h, b.limit * Math.max(0, depth)),
    broken: step01(b.breaks[0], b.breaks[1], h / (Math.max(0, depth) + 0.05)),
    spilling: step01(b.spills[0], b.spills[1], h / (Math.max(0, depth) + 0.05)),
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

/** What bends the rows here, in rows: the same at every distance, so a stage needs it once. */
export function rowBendsNode(st: V2): F {
  let p = float(0) as F;
  for (const { n, share, phase } of ROW_BENDS)
    p = p.add(sin(row2(n, st).add(phase)).mul(share)) as F;
  return p;
}

export function rowPhaseNode(x: F, bends: F, clock: F): F {
  const [a, b] = BREAKERS.length;
  const rows = log(
    max(x, 0)
      .mul(b / a)
      .add(1),
  )
    .div(b)
    .add(min(x, 0).div(a));
  return clock.div(BREAKERS.period).add(rows).add(bends) as F;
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
    .mul(0.25)
    .add(0.75)
    .mul(smoothstep(...STANDS, alongNode(ROW_STRETCHES, row, st).add(0.5))) as F;

export const tongueStrengthNode = (strength: F, row: F, st: V2): F =>
  strength.mul(alongNode(ROW_LOBES, row, st).add(0.75)) as F;

export function rowFrontNode(height: F, x: F, away: F): F {
  const b = BREAKERS;
  const wide = max(
    height.mul(b.front[1]).add(b.front[0]),
    away.mul(b.frontLeast[1]).add(b.frontLeast[0]),
  );
  return min(wide.div(rowLengthNode(x)), b.frontMost) as F;
}

/** A row's shape and its slope over the phase. */
export function rowShapeNode(u: F, front: F): { shape: F; slope: F } {
  const { crest } = BREAKERS;
  const rise = clamp(u.sub(crest).div(front).add(1), 0, 1);
  const fall = clamp(
    float(1)
      .sub(u)
      .div(1 - crest),
    0,
    1,
  );
  const before = u.lessThan(crest);
  const part = before.select(rise, fall).toVar();
  const long = before.select(front, crest - 1);
  return {
    shape: part.mul(part).mul(part.mul(-2).add(3)) as F,
    slope: part.mul(float(1).sub(part)).mul(6).div(long) as F,
  };
}

export function rowInNode(height: F, depth: F, x: F): { height: F; broken: F; spilling: F } {
  const b = BREAKERS;
  const h = height.mul(smoothstep(-b.far[0], -b.far[1], x.negate()));
  const deep = max(depth, 0);
  const over = h.div(deep.add(0.05));
  return {
    height: min(h, deep.mul(b.limit)) as F,
    broken: smoothstep(b.breaks[0], b.breaks[1], over) as F,
    spilling: smoothstep(b.spills[0], b.spills[1], over) as F,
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

/** How far up its front a place on a row lies: 0 at the foot, 1 at the crest and behind it. */
export const rowClimbNode = (u: F, front: F): F =>
  clamp(u.sub(BREAKERS.crest).div(front).add(1), 0, 1) as F;

/**
 * White water on a row, 0 to 1, over the brush's tone there (0 to 1). It spills from a lip along the
 * crest while the front below stands dark and clear, comes down the front as the row breaks, and
 * opens into lace on its back. Its edge is as ragged as the strokes. Toward the ends of a stretch it
 * draws back to the crest and is gone before the row is.
 */
export function rowFoamNode(u: F, front: F, spilling: F, broken: F, strength: F, tone: F): F {
  const { crest } = BREAKERS;
  const back = clamp(u.sub(crest).div(1 - crest), 0, 1).toVar();
  const climb = rowClimbNode(u, front).add(tone.sub(0.5).mul(0.3));
  const full = smoothstep(0.1, 0.7, strength).toVar();
  const from = mix(float(0.8), float(0.12), broken.mul(full)).toVar();
  const lip = smoothstep(from, from.add(0.12), climb).mul(
    float(1).sub(
      smoothstep(
        0.05,
        broken.mul(0.12).add(0.16).mul(full).add(0.06),
        back.add(tone.sub(0.5).mul(0.12)),
      ),
    ),
  );
  // Behind the crest the foam opens and is gone before the next row's trough.
  const open = mix(float(0.42), float(0.9), back);
  const lace = smoothstep(open, open.add(0.28), tone)
    .mul(smoothstep(0, 0.04, back))
    .mul(float(1).sub(back.mul(back)))
    .mul(broken.mul(0.5).add(0.5));
  return clamp(
    max(lip, lace.mul(0.75))
      .mul(spilling)
      .mul(smoothstep(0.1, 0.35, strength)),
    0,
    1,
  ) as F;
}
