/**
 * What the wind and the rain do to the water's skin (docs/water/water-surface.md): small ripples
 * that grow with the wind and with its gusts, lie across it, and are nearly gone in calm air; and
 * the rings that spread where drops fall. Functions of the weather at the camera, of the clock and
 * of the place, in TypeScript for the tests and in TSL. Nothing reads a texture.
 */
import type { Node } from 'three/webgpu';
import { abs, clamp, float, floor, fract, length, max, smoothstep, vec2, vec3 } from 'three/tsl';
import { latticeHash, latticeHashNode } from '../../../common/latticeHash';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;

export const RIPPLES = {
  /** The winds (m/s) at which the water is smooth and at which the ripples are at their height. */
  wind: [0.4, 11] as const,
  /** Their slopes in calm air and in a full wind: on standing water, on rivers, more at sea. */
  still: [0.02, 0.24] as const,
  river: [0.045, 0.16] as const,
  sea: [0.006, 0.07] as const,
  /** How much a gust adds or a lull takes, per unit of the patches' tone (about ± 0.25). */
  gust: 2.6,
  /** Winds (m/s) from which crests break out at sea, and where they are at their most. */
  caps: [8, 17] as const,
};

export const RAIN_RINGS = {
  /** The cells of the two layers (m): one ring at a time in each. They divide the period. */
  cells: [0.5, 0.8] as const,
  /** A ring's life (s), and its radius at the end as a share of its cell. */
  life: 0.85,
  radius: 0.27,
  /** The ring's half width (m) and its slope when it is new. */
  width: 0.035,
  slope: 0.5,
  /** The share of the cells with a ring in them: in a drizzle, in a skyfall. */
  share: [0.05, 0.95] as const,
  /** Pixels (m) over which the rings fade: what they leave is a rougher skin. */
  seen: [0.045, 0.13] as const,
  /** How light a new ring's crest is: from most angles its slopes alone would hardly show. */
  light: 0.42,
  /** The slope a skyfall gives water whose rings are too small to see. */
  rough: 0.06,
};

const step01 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How far the wind (m/s) has roughened the water, 0 to 1. */
export const breeze = (wind: number): number => step01(RIPPLES.wind[0], RIPPLES.wind[1], wind);

/** The ripples' slope by the wind (m/s), for the sea's, the still water's and the river's shares. */
export function rippleSlope(wind: number, sea: number, still: number, gust = 0): number {
  const b = breeze(wind);
  const r = RIPPLES;
  const of = ([lo, hi]: readonly [number, number]) => lo + (hi - lo) * b;
  const standing = Math.min(1, sea + still);
  const base = of(r.still) * standing + of(r.river) * (1 - standing) + of(r.sea) * sea;
  return base * Math.min(1.8, Math.max(0.35, 1 + r.gust * gust * standing));
}

export function rippleSlopeNode(breezeNow: F, sea: F, still: F, gust: F): F {
  const r = RIPPLES;
  const of = ([lo, hi]: readonly [number, number]) => breezeNow.mul(hi - lo).add(lo);
  const standing = clamp(sea.add(still), 0, 1);
  return of(r.still)
    .mul(standing)
    .add(of(r.river).mul(float(1).sub(standing)))
    .add(of(r.sea).mul(sea))
    .mul(clamp(gust.mul(standing).mul(r.gust).add(1), 0.35, 1.8)) as F;
}

/** One ring: the slope toward its middle's far side at (x, y) m from its cell's middle. */
interface Ring {
  /** Its middle (m from the cell's), its age 0 to 1; null where the cell has none now. */
  x: number;
  y: number;
  age: number;
}

/** The ring in cell (i, j) of a layer at `clock` s, in rain of an intensity 0 to 1. */
export function rainRing(
  i: number,
  j: number,
  layer: 0 | 1,
  clock: number,
  rain: number,
): Ring | null {
  const r = RAIN_RINGS;
  const turn = clock / r.life + latticeHash(i, j, 7 + layer);
  const life = Math.floor(turn);
  const h = latticeHash(i, j, 16 + 2 * life + layer);
  if (h >= rain * (r.share[0] + (r.share[1] - r.share[0]) * rain)) return null;
  const spare = 0.5 - r.radius - 0.02;
  const part = (x: number) => x - Math.floor(x);
  const c = r.cells[layer];
  return {
    x: (part(h * 61.7) * 2 - 1) * spare * c,
    y: (part(h * 397.3) * 2 - 1) * spare * c,
    age: turn - life,
  };
}

/**
 * The slopes along s and t that the rings give the water at `st` (m), and how light their crests are
 * there, for a pixel `footprint` m wide.
 */
export function rainRingsNode(st: V2, clock: F, rain: F, footprint: F): V3 {
  const r = RAIN_RINGS;
  let sum = vec3(0) as unknown as V3;
  const width = max(footprint.mul(0.6), r.width);
  const share = rain.mul(rain.mul(r.share[1] - r.share[0]).add(r.share[0]));
  r.cells.forEach((cell, layer) => {
    const g = st.div(cell).toVar();
    const i = floor(g).toVar();
    const turn = clock
      .div(r.life)
      .add(latticeHashNode(vec3(i, 7 + layer)))
      .toVar();
    const life = floor(turn);
    const age = fract(turn).toVar();
    const h = latticeHashNode(vec3(i, life.mul(2).add(16 + layer))).toVar();
    const spare = 0.5 - r.radius - 0.02;
    const middle = vec2(fract(h.mul(61.7)), fract(h.mul(397.3)))
      .mul(2)
      .sub(1)
      .mul(spare);
    const from = g.sub(i).sub(0.5).sub(middle).mul(cell).toVar();
    const far = length(from).toVar();
    const over = far.sub(age.mul(r.radius * cell)).div(width);
    // A crest with a trough to each side of it, spent as it widens.
    const ridge = float(1).sub(smoothstep(0, 1, abs(over)));
    const hump = ridge.mul(over.negate()).mul(2.6);
    const fresh = float(1).sub(age);
    const strength = h.lessThan(share).select(fresh.mul(fresh), 0);
    sum = sum.add(
      vec3(from.div(max(far, 1e-3)).mul(hump).mul(r.slope), ridge.mul(r.light)).mul(strength),
    ) as V3;
  });
  return sum;
}
