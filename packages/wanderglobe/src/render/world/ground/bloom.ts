/**
 * Where the land flowers, with what and when (WP-2.160b): one rule for the heads that stand in the
 * grass near the camera (`flowerLayer.ts`) and for the color a flowering meadow has from afar
 * (`LandShading.surface`), so the two agree.
 *
 * - **Meadows.** A smooth noise of `MEADOW_CELL` m decides which open ground flowers at all: about
 *   a sixth of it richly, a sixth thinly, the rest not. Woods have a pattern of their own on the
 *   same noise, about half of the floor where a sort of the woods grows.
 * - **Drifts.** Inside a meadow a noise of `DRIFT_CELL` m leaves gaps and turns from one sort to the
 *   next, so that one or two lead in a place and the next drift has others; a second value of the
 *   meadow's own noise leans the whole meadow to some of them.
 * - **Sorts** (`FLOWER_SORTS`) each have the climate they grow in (the year's mean temperature at
 *   that height, the moisture) and their weeks.
 * - **The season** is the place's own: the part of the year its ground is warmer than
 *   `GROWING_FROM` °C, −1 where that begins and 1 where it ends. High land and cold land flower
 *   later and more briefly than low land, the southern half at the other end of the year; where no
 *   month is cold something always flowers, and nothing where no month is warm.
 * - **Spots** (`BloomSpots`) add flowers by place, over what the pattern gives: an old ruin's court.
 *
 * The rule is written once over `BloomOps`, in numbers (`NUMBER_OPS`, for the tests and the tools)
 * and in the shader's nodes (`NODE_OPS`).
 */
import { Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  acos,
  exp,
  exp2,
  float,
  floor,
  fract,
  If,
  length,
  log2,
  Loop,
  max,
  min,
  mix,
  select,
  smoothstep,
  sqrt,
  step,
  uint,
  uniform,
  uniformArray,
  vec2,
  vec3,
} from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { latticeHashBits, latticeHashBitsNode } from '../../common/latticeHash';
import { WARMEST_PHASE } from '../../common/seasons';
import { WAVE_PERIOD } from '../water/waterShading';
import { srgbToLinear } from '../../common/palette';
import { FLOWER_SORTS, sortIndex } from '../../../world/placement/flowerSorts';
import type { FlowerShape, FlowerSort } from '../../../world/placement/flowerSorts';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

/** The ground is warm enough to grow above this (°C, the year's curve). */
export const GROWING_FROM = 6;
/** The noises' cells (m): the meadows', the drifts' and, near the camera alone, the clusters'. */
export const MEADOW_CELL = 256;
export const DRIFT_CELL = 16;
export const CLUSTER_CELL = 4;

/**
 * The patterns on the noises (0..1). The smooth noise lies over 0.58 on a third of the ground and
 * over 0.69 on a sixth, which a meadow's edge crosses in 20 to 40 m.
 */
export const BLOOM_PATTERN = {
  rich: [0.655, 0.715],
  thin: [0.56, 0.6],
  thinShare: 0.14,
  /** The woods' floor: on about half of it. */
  woods: [0.45, 0.58],
  /** The land's detail noise (−1..1) wanders the meadows' edges by this much of the noise. */
  wander: 0.07,
  /** A drift's gaps: full above, `gapShare` below. */
  gap: [0.3, 0.52],
  gapShare: 0.16,
  /** The drifts' share of what picks the sort; the rest is the meadow's. */
  driftLean: 0.62,
  /** Half of what a place mixes of the sorts' order (0..1). */
  spread: 0.16,
} as const;

/**
 * How much of the ground the heads of a full meadow hide seen from straight above, and the least
 * sine of the angle the eye looks along it that counts: the flatter, the more heads stand one
 * before another (`bloomCoverNode`).
 */
export const BLOOM_COVER = 0.17;
const FLATTEST = 0.13;
/** How the color comes in with the distance as the heads go, and where it ends (m). */
export const BLOOM_NEAR = [14, 44] as const;
export const BLOOM_FAR = [3000, 1800] as const;

/** What the rule is written in: numbers or shader nodes. */
export interface BloomOps<T> {
  of(x: number): T;
  add(a: T, b: T | number): T;
  sub(a: T, b: T | number): T;
  mul(a: T, b: T | number): T;
  div(a: T, b: T | number): T;
  min(a: T, b: T | number): T;
  max(a: T, b: T | number): T;
  abs(a: T): T;
  acos(a: T): T;
  mix(a: T, b: T, t: T): T;
  smooth(e0: number, e1: number, x: T): T;
  /** 1 where x ≥ edge. */
  step(edge: T, x: T): T;
  /** A value used more than once. */
  keep(x: T): T;
}

const smoothNumber = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export const NUMBER_OPS: BloomOps<number> = {
  of: (x) => x,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  abs: (a) => Math.abs(a),
  acos: (a) => Math.acos(a),
  mix: (a, b, t) => a + (b - a) * t,
  smooth: smoothNumber,
  step: (edge, x) => (x >= edge ? 1 : 0),
  keep: (x) => x,
};

export const NODE_OPS: BloomOps<F> = {
  of: (x) => float(x) as F,
  add: (a, b) => a.add(b) as F,
  sub: (a, b) => a.sub(b) as F,
  mul: (a, b) => a.mul(b) as F,
  div: (a, b) => a.div(b) as F,
  min: (a, b) => min(a, b) as F,
  max: (a, b) => max(a, b) as F,
  abs: (a) => abs(a) as F,
  acos: (a) => acos(a) as F,
  mix: (a, b, t) => mix(a, b, t) as F,
  smooth: (e0, e1, x) => smoothstep(e0, e1, x) as F,
  step: (edge, x) => step(edge, x) as F,
  keep: (x) => x.toVar() as unknown as F,
};

/** The place and the day, for `growingSeason`. */
export interface BloomClimate<T> {
  /** The year's mean temperature there (°C) and the half of its range (K) today's preview adds. */
  mean: T;
  half: T;
  /** The moisture, 0..1. */
  moisture: T;
  /** The time of year there: 0 on the warmest day, −1 and 1 on the coldest (`localYear`). */
  year: T;
}

/** The time of year at a place: 0 on its warmest day, −1 to 1, the southern half turned round. */
export function localYear(seasonPhase: number, upY: number): number {
  const x = seasonPhase - WARMEST_PHASE + (upY < 0 ? 0.5 : 0) + 0.5;
  return (x - Math.floor(x)) * 2 - 1;
}

/** `localYear` in the shader. */
export function localYearNode(seasonPhase: F, upY: F): F {
  return fract(seasonPhase.sub(WARMEST_PHASE).add(select(upY.lessThan(0), float(1), float(0.5))))
    .mul(2)
    .sub(1) as F;
}

/** The half range (K) a place at `upY` (the sine of its latitude) has: none on the equator. */
const range = (upY: number) => Math.min(1, Math.abs(upY) * 20);
export const localHalf = (half: number, upY: number): number => half * range(upY);
export const localHalfNode = (half: F, upY: F): F => half.mul(min(abs(upY).mul(20), 1)) as F;

/** The growing season at a place today. */
export interface Growing<T> {
  /** How much grows at all (0 through a year that never warms), winter 0. */
  on: T;
  /** Where in it today lies, −1 to 1. */
  at: T;
  /** How little the year changes, 0..1: there something always flowers. */
  even: T;
}

export function growingSeason<T>(o: BloomOps<T>, c: BloomClimate<T>): Growing<T> {
  const half = o.keep(o.max(c.half, 0.3));
  // The share of the year it is warm enough: the curve is a cosine round the warmest day.
  const cut = o.max(o.min(o.div(o.sub(o.of(GROWING_FROM), c.mean), half), 1), -1);
  const share = o.keep(o.div(o.acos(cut), Math.PI));
  const at = o.keep(o.div(c.year, o.max(share, 0.05)));
  const even = o.keep(o.smooth(5, 1.5, half));
  // By the last weeks of the season the last of them goes over.
  const inside = o.mix(o.smooth(1.02, 0.86, o.abs(at)), o.of(1), even);
  return { on: o.keep(o.mul(o.smooth(0.04, 0.2, share), inside)), at, even };
}

/** How much of sort `s` grows and flowers in a climate today, 0..1 (its `share` not in it). */
export function sortBloom<T>(o: BloomOps<T>, s: FlowerSort, c: BloomClimate<T>, g: Growing<T>): T {
  const [m0, m1] = s.mean;
  const [w0, w1] = s.moisture;
  let grows = o.mul(o.smooth(m0 - 1.5, m0 + 1.5, c.mean), o.smooth(m1 + 1.5, m1 - 1.5, c.mean));
  grows = o.mul(grows, o.smooth(w0 - 0.05, w0 + 0.05, c.moisture));
  if (w1 < 1) grows = o.mul(grows, o.smooth(w1 + 0.05, w1 - 0.05, c.moisture));
  return o.mul(grows, inWeeks(o, s.weeks, g));
}

/** Whether today lies in the weeks a sort flowers, 0..1; where the year is even always a little. */
function inWeeks<T>(o: BloomOps<T>, weeks: FlowerSort['weeks'], g: Growing<T>): T {
  const off = o.abs(o.sub(g.at, weeks[0]));
  return o.mul(o.mix(o.smooth(weeks[1] * 1.15, weeks[1] * 0.7, off), o.of(0.45), g.even), g.on);
}

/** An old ruin's daisies flower from spring to fall. */
const SPOT_WEEKS = [-0.05, 0.85] as const;

/** What a place gives the rule. */
export interface BloomPlace<T> {
  climate: BloomClimate<T>;
  /** Open ground where plants grow (meadow whole, bare soil in part), wet hollows of it, leafy
   * woods' floor: 0..1. */
  open: T;
  wet: T;
  woods: T;
  /** The noises (0..1): the meadows' two values, the drifts' two; the clusters' one or none. */
  meadow: readonly [T, T];
  drift: readonly [T, T];
  cluster?: T;
  /** The land's detail noise, −1..1. */
  detail: T;
  /** What a spot adds here (0..1) and its sort's index. */
  spot?: { amount: T; sort: T };
}

/** What flowers at a place. */
export interface Bloom<T> {
  /** How full the ground is of flowers, 0..1. */
  density: T;
  /** Each sort's share of them, adding up to 1. */
  shares: T[];
  /** The two that lead here and a third, scattered: indices into `FLOWER_SORTS`. */
  sorts: readonly [T, T, T];
}

/** How much of the meadow pattern a place has, 0..1, before its climate (`open`) and woods. */
export function meadowShare<T>(o: BloomOps<T>, noise: T, detail: T): T {
  const p = BLOOM_PATTERN;
  const x = o.keep(o.add(noise, o.mul(detail, p.wander)));
  return o.max(
    o.smooth(p.rich[0], p.rich[1], x),
    o.mul(o.smooth(p.thin[0], p.thin[1], x), p.thinShare),
  );
}

/** The rule: what flowers at a place today. */
export function bloomAt<T>(o: BloomOps<T>, place: BloomPlace<T>): Bloom<T> {
  const p = BLOOM_PATTERN;
  const g = growingSeason(o, place.climate);
  const spot = place.spot;
  const spotOn = spot ? o.keep(o.mul(spot.amount, inWeeks(o, SPOT_WEEKS, g))) : null;
  const on = { open: place.open, wet: place.wet, woods: place.woods };
  // How much of each sort grows here.
  const grows = FLOWER_SORTS.map((s, k) => {
    let w = o.mul(o.mul(sortBloom(o, s, place.climate, g), s.share), on[s.ground]);
    if (spot && spotOn) {
      // A spot's own sort leads on it, and the others stand between.
      const own = o.mul(o.step(o.abs(o.sub(spot.sort, k)), o.of(0.5)), 2);
      w = o.add(o.mul(w, o.sub(o.of(1), o.mul(spotOn, 0.8))), o.mul(own, spotOn));
    }
    return o.keep(w);
  });
  const ends: T[] = [];
  let sum = o.of(0);
  for (const w of grows) ends.push((sum = o.keep(o.add(sum, w))));
  const total = o.keep(o.max(sum, 1e-4));
  // How full: the meadow's pattern or the wood's, the drifts' gaps in it.
  const woods = o.mul(
    place.woods,
    o.smooth(p.woods[0], p.woods[1], o.add(place.meadow[0], o.mul(place.detail, p.wander))),
  );
  let patch = o.max(
    o.mul(o.max(place.open, place.wet), meadowShare(o, place.meadow[0], place.detail)),
    woods,
  );
  if (spotOn) patch = o.max(patch, spotOn);
  const body = place.cluster
    ? o.add(o.mul(place.drift[0], 0.72), o.mul(place.cluster, 0.28))
    : place.drift[0];
  const gaps = o.mix(o.of(p.gapShare), o.of(1), o.smooth(p.gap[0], p.gap[1], body));
  const density = o.mul(o.mul(patch, gaps), o.min(o.mul(sum, 1.4), 1));
  // Which: a place on the sorts' order, by the drift and the meadow.
  const even = (x: T) => o.smooth(0.2, 0.8, x);
  let q = o.mix(even(place.meadow[1]), even(place.drift[1]), o.of(p.driftLean));
  if (place.cluster) q = o.add(q, o.mul(o.sub(place.cluster, 0.5), 0.3));
  const from = o.keep(o.mul(o.max(o.min(q, 1 - p.spread), p.spread), 1));
  const lo = o.keep(o.mul(o.sub(from, p.spread), total));
  const hi = o.keep(o.mul(o.add(from, p.spread), total));
  const shares = ends.map((end, k) => {
    const begin = k === 0 ? o.of(0) : ends[k - 1]!;
    const over = o.max(o.sub(o.min(end, hi), o.max(begin, lo)), 0);
    return o.div(over, o.max(o.sub(hi, lo), 1e-4));
  });
  const last = FLOWER_SORTS.length - 1;
  const pick = (x: T) => {
    let k = o.of(0);
    for (const end of ends) k = o.add(k, o.step(end, x));
    return o.min(k, last);
  };
  const at = (f: number) => o.mul(o.add(from, f), total);
  // The third from anywhere in the order, by the cluster's or the drift's noise.
  const far = o.mul(even(place.cluster ?? place.drift[0]), 0.999);
  return {
    density,
    shares,
    sorts: [pick(at(-p.spread * 0.5)), pick(at(p.spread * 0.5)), pick(o.mul(far, total))],
  };
}

/** Two smooth values 0..1 of the noise of `cell` m at a wrapped place, from one lattice. */
export function bloomNoise(x: number, y: number, z: number, cell: number): [number, number] {
  const period = WAVE_PERIOD / cell;
  const q = [x / cell, y / cell, z / cell];
  const i = q.map(Math.floor);
  const u = q.map((v, k) => smoothNumber(0, 1, v - i[k]!));
  let a = 0;
  let b = 0;
  for (let c = 0; c < 8; c++) {
    let w = 1;
    const at = [0, 1, 2].map((k) => {
      const d = (c >> k) & 1;
      w *= d ? u[k]! : 1 - u[k]!;
      const n = i[k]! + d;
      return n - Math.floor(n / period) * period;
    });
    const h = latticeHashBits(at[0]!, at[1]!, at[2]! + cell * 64);
    a += (w * (h >>> 16)) / 65535;
    b += (w * (h & 0xffff)) / 65535;
  }
  return [a, b];
}

/** `bloomNoise` in the shader: eight hashes. */
export function bloomNoiseNode(p: V3, cell: number): V2 {
  const period = WAVE_PERIOD / cell;
  const q = p.div(cell);
  const i = floor(q).toVar();
  const f = fract(q);
  const u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const at = (dx: number, dy: number, dz: number) => {
    const c = i.add(vec3(dx, dy, dz));
    const wrapped = c.sub(floor(c.div(period)).mul(period)).add(vec3(0, 0, cell * 64));
    const h = latticeHashBitsNode(wrapped as V3).toVar();
    return vec2(float(h.shiftRight(uint(16))), float(h.bitAnd(uint(0xffff)))).div(65535);
  };
  const row = (dy: number, dz: number) => mix(at(0, dy, dz), at(1, dy, dz), u.x);
  const sheet = (dz: number) => mix(row(0, dz), row(1, dz), u.y);
  return mix(sheet(0), sheet(1), u.z).toVar() as unknown as V2;
}

/** Three sorts in one float, and how they come out again. */
export const packSorts = ([a, b, c]: readonly [F, F, F]): F =>
  a.add(b.mul(16)).add(c.mul(256)) as F;

/** A place that flowers more than its meadow: an old ruin's court (`BloomSpots`). */
export interface BloomSpot {
  /** Its middle, a unit direction from the planet's center, and how far it reaches (m). */
  readonly at: Readonly<Vec3d>;
  readonly radius: number;
  /** How full it is of flowers, 0..1. */
  readonly strength: number;
  /** Its sort; the climate's own stand between. */
  readonly sort: FlowerShape;
}

/** The most spots drawn at once: the nearest of those given. */
export const SPOTS_DRAWN = 6;
/** Beyond this a spot does not show (m). */
const SPOT_RANGE = 3000;

/** The bloom's switch and its spots, shared by the terrain's shader and the carpet's roots. */
export class BloomField {
  /** 1 on, 0 off: nothing flowers, near or far. */
  readonly strength = uniform(0);
  private readonly spotAt = Array.from({ length: SPOTS_DRAWN }, () => new Vector4());
  private readonly spotOf = Array.from({ length: SPOTS_DRAWN }, () => new Vector4());
  private readonly at = uniformArray(this.spotAt, 'vec4');
  private readonly of = uniformArray(this.spotOf, 'vec4');
  private readonly count = uniform(0, 'int');
  private readonly spots = new Map<string, BloomSpot>();
  private chosen: Vec3d | null = null;

  /** Adds a place that flowers more than its meadow, by a key of its own; null takes it away. */
  setSpot(key: string, spot: BloomSpot | null): void {
    if (spot) this.spots.set(key, spot);
    else this.spots.delete(key);
    this.chosen = null;
  }

  /** Forgets every such place (another world). */
  clearSpots(): void {
    this.spots.clear();
    this.chosen = null;
  }

  /** Takes the spots nearest the eye (planet-centered, m), when it has moved far enough. */
  choose(eye: Readonly<Vec3d>, planetRadius: number): void {
    if (this.chosen && this.chosen.distanceTo(eye) < 50) return;
    this.chosen = (this.chosen ?? new Vec3d()).copy(eye);
    if (this.spots.size === 0) {
      this.count.value = 0;
      return;
    }
    const ground = eye.clone().normalize();
    const near = [...this.spots.values()]
      .map((s) => ({ s, d: s.at.distanceTo(ground) * planetRadius - s.radius }))
      .filter(({ d }) => d < SPOT_RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, SPOTS_DRAWN);
    near.forEach(({ s }, k) => {
      const d = s.at.clone().normalize().scale(planetRadius);
      this.spotAt[k]!.set(d.x, d.y, d.z, s.radius);
      this.spotOf[k]!.set(s.strength, Math.max(0, sortIndex(s.sort)), 0, 0);
    });
    this.count.value = near.length;
  }

  /** What the spots add at a point of the sea-level sphere (m): how much, and which sort. */
  spotNode(point: V3, detail: F) {
    const amount = float(0).toVar();
    const sort = float(0).toVar();
    Loop({ start: 0, end: this.count, type: 'int' }, ({ i }: { i: Node<'int'> }) => {
      const s = this.at.element(i) as unknown as Node<'vec4'>;
      const o = this.of.element(i) as unknown as Node<'vec4'>;
      const d = length(point.sub(s.xyz)).div(s.w).add(detail.mul(0.25));
      const here = smoothstep(1, 0.6, d).mul(o.x);
      If(here.greaterThan(amount), () => {
        amount.assign(here);
        sort.assign(o.y);
      });
    });
    return { amount, sort };
  }
}

/** The sorts' colors, linear. */
const FLOWER_COLORS = FLOWER_SORTS.map(
  (s) =>
    [16, 8, 0].map((k) => srgbToLinear(((s.color >> k) & 255) / 255)) as [number, number, number],
);

/** The colors of `shares`, linear. */
export function bloomColorNode(shares: readonly F[]): V3 {
  let c: V3 = vec3(0);
  shares.forEach((s, k) => (c = c.add(vec3(...FLOWER_COLORS[k]!).mul(s)) as V3));
  return c;
}

/** The color of the sort that `pick` (0..1) falls on in `shares`. */
function sortColorNode(shares: readonly F[], pick: F): V3 {
  let c: V3 = vec3(0);
  let end: F = float(0);
  for (const [k, s] of shares.entries()) {
    const begin = end;
    end = end.add(s).toVar() as unknown as F;
    const here = step(begin, pick).sub(step(end, pick));
    c = c.add(vec3(...FLOWER_COLORS[k]!).mul(here)) as V3;
  }
  return c;
}

/** The share of a pixel that flowers fill where they stand `density` full, looked at under `sine`. */
export const bloomCoverNode = (density: F, sine: F): F =>
  float(1).sub(exp(density.mul(-BLOOM_COVER).div(max(sine, FLATTEST)))) as F;

/** The flecks' cells (m), each twice the one before; a cell is this many pixels at least. */
const FLECK_CELLS = [0.5, 8] as const;
const FLECK_PIXELS = 6;

/**
 * The flowers from afar: soft flecks, each of one sort, over the tint of them all. A fleck is a ball
 * in a cell of the wrapped lattice, wholly inside it, so a fragment asks for one hash for it; a
 * second lattice lies half a cell off the first, and their sizes, their places and the cells left empty
 * vary, so they stand close and in no rows. Two sizes, each
 * twice as coarse as the last, cross over with the distance: the flecks keep their size on the
 * screen and none falls under a few pixels. `across` and `along` are the meters a pixel covers in
 * its two directions.
 */
export function bloomFlecksNode(
  wrapped: V3,
  across: F,
  along: F,
  density: F,
  shares: readonly F[],
): { color: V3; cover: F } {
  const held = shares.map((s) => s.toVar() as unknown as F);
  const color = vec3(0).toVar();
  const sum = float(0).toVar();
  const layer = (cell: F, aside: number, weight: F) => {
    const q = wrapped.div(cell).add(aside);
    const c = floor(q).add(vec3(0, 0, cell.mul(20000).add(aside * 14)));
    const h = latticeHashBitsNode(c as V3).toVar();
    const bits = (from: number, n: number) =>
      float(h.shiftRight(uint(from)).bitAnd(uint(2 ** n - 1))).div(2 ** n - 1) as F;
    const r = mix(0.2, 0.5, bits(15, 4));
    const middle = vec3(bits(0, 5), bits(5, 5), bits(10, 5))
      .sub(0.5)
      .mul(float(1).sub(r.mul(2)))
      .add(0.5);
    const d = length(fract(q).sub(middle)).div(r);
    const rank = bits(19, 6).mul(1.25);
    const a = smoothstep(1, 0.4, d)
      .mul(smoothstep(rank, rank.add(0.3), density.mul(1.2)))
      .mul(weight);
    const on = a.toVar() as unknown as F;
    color.addAssign(sortColorNode(held, bits(25, 7).mul(0.998) as F).mul(on));
    sum.addAssign(on);
  };
  const long = max(across, along).toVar();
  const size = log2(
    max(max(sqrt(across.mul(along)).mul(FLECK_PIXELS), long.mul(2.2)), FLECK_CELLS[0]).div(
      FLECK_CELLS[0],
    ),
  );
  const level = min(size, Math.log2(FLECK_CELLS[1] / FLECK_CELLS[0])).toVar();
  const cell = exp2(floor(level)).mul(FLECK_CELLS[0]).toVar();
  const t = smoothstep(0.3, 1, fract(level)).toVar();
  for (const aside of [0, 0.5]) {
    layer(cell as unknown as F, aside, t.oneMinus() as F);
    layer(cell.mul(2) as F, aside, t as unknown as F);
  }
  // Seen along the ground a pixel may be longer than a fleck: there its mean.
  const clear = smoothstep(0.95, 0.5, long.div(cell.mul(t.add(1)))).toVar();
  const fleck = min(sum, 1).mul(clear).toVar();
  const whole = bloomCoverNode(density, min(across, along).div(max(long, 1e-5)) as F);
  const cover = min(whole.mul(mix(float(1), fleck.mul(2).add(0.45), clear)), 0.9);
  return {
    color: mix(bloomColorNode(held), color.div(max(sum, 1e-3)), fleck) as V3,
    cover: cover.toVar() as unknown as F,
  };
}
