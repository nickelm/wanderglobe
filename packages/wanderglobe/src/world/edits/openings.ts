/**
 * Openings in the terrain (P-025, D-110): where a tunnel, a cave or a shaft goes underground,
 * the terrain's fragment shader discards the ground inside a small volume, so the interior
 * behind it shows and can be entered. The volume is a pure function of a point, so the GPU's
 * test (`RoadShading.openingHole`), the CPU's (`insideOpening`) and anything headless agree.
 *
 * **One formula for every kind.** An opening is a chord between two floor points (a, b), a
 * half-width and a roof:
 *
 * - With a roof above zero (a *spring*), the volume is an arched passage along the chord:
 *   within its span, over its floor less `OPENING.below`, under walls `spring` m high and an
 *   arch rising min(`OPENING.rise`, half-width) over them, all grown by `OPENING.margin`.
 *   A bore's mouth and a mouth in a slope are such chords, level or nearly so.
 * - With a roof below zero, the volume is a box: within the chord's span and half-width, from
 *   `OPENING.frontFloor` over the floor up to −roof. The open cutting before a portal and
 *   the apron before a mouth are such boxes.
 * - A chord that stands upright (b straight over a) is a shaft: the passage's test, whose
 *   lateral distance is then horizontal and whose height over the axis is zero, becomes a
 *   cylinder of the half-width (plus the margin) from the floor to the top.
 *
 * **Open and closed** (D-110). An opening opens only while what plugs it is drawn (a bore's
 * chunk with its portal, an entrance's throat), and an opening into the hill only where the
 * drawn surface lies within the entrance's collar (`OPENING.collar`). Each opening names its
 * plug, the entrance it belongs to; the renderer closes an opening by setting its half-width
 * to zero in the GPU's copy, which no point is within.
 *
 * Pure: no three.js. The renderer's tables pack `data` as two vec4 per opening.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { localFrame } from './frame';

/** The openings' shared proportions (m). */
export const OPENING = {
  /** The volume is this much larger than the passage all round (not the boxes). */
  margin: 0.3,
  /** A chord's span reaches this share of its length past its ends, so joints leave no gap. */
  overlap: 0.02,
  /** A box opens from this far over its floor (under a cutting's paving, 0.05 m). */
  frontFloor: 0.02,
  /** A passage opens down to this far under its floor. */
  below: 1,
  /** An arch rises at most this far over the walls' springing. */
  rise: 2.8,
  /**
   * An opening into the hill opens only where the drawn surface lies within this of the true
   * one (the entrance's collar, P-025 §1): the drawn leaf's error under it.
   */
  collar: 1.5,
  /**
   * An opening that was open stays open while the drawn surface stays within this multiple of
   * `collar` of the true one (WP-2.83): a moving camera's tile churn crosses the collar for a
   * few frames at a time, and a mouth that toggled with it flickered its plug against the
   * recess. The collar alone still opens a closed one; the margin only holds an open one.
   */
  collarStay: 2,
  /** The updates an open opening may hold beyond `collarStay` before it closes again. */
  collarFrames: 10,
  /**
   * A cutting's box past the face opens only where the drawn surface's error at its ends reaches
   * this (m, WP-2.97a, D-637): the finest level draws the cutting's banks, and a box there cuts
   * the bank's drawn foot into a slot onto the terrain's backfaces; a coarser level's chords
   * hump over the road, and the box clears them. The box at the face always opens.
   */
  cuttingCoarse: 0.25,
} as const;

/** Values per opening in `Openings.data`. */
export const OPENING_FIELDS = 8;

/**
 * What an opening is, for the CPU's rules (the GPU sees only the formula): a bore's mouth (and
 * its apron), the open cutting before a portal, a mouth in a slope (and its apron), a shaft.
 * Only openings into the hill follow the collar's rule; a cutting is open to the sky and opens
 * while its portal is drawn.
 */
export const OPENING_KIND = { bore: 0, cutting: 1, slope: 2, shaft: 3 } as const;
export type OpeningKind = (typeof OPENING_KIND)[keyof typeof OPENING_KIND];

export interface Openings {
  count: number;
  /**
   * Per opening (OPENING_FIELDS values): a.xyz, b.xyz (the floor's planet-centered points over
   * the radius: unit directions scaled by 1 + elevation / R), half-width (m), roof (m: the
   * spring above zero, −the box's top below).
   */
  data: Float64Array;
  fields?: number;
  /** Per opening, its `OPENING_KIND`. */
  kind: Uint8Array;
  /** Per opening, the entrance that plugs it: openings of one plug open and close together. */
  plug: Int32Array;
}

/** No openings. */
export const NO_OPENINGS: Openings = {
  count: 0,
  data: new Float64Array(0),
  fields: OPENING_FIELDS,
  kind: new Uint8Array(0),
  plug: new Int32Array(0),
};

/** Collects openings in order. */
export class OpeningList {
  private readonly data: number[] = [];
  private readonly kinds: number[] = [];
  private readonly plugs: number[] = [];

  /** Appends the openings of `o` with their plugs shifted by `plugOffset`. */
  append(o: Openings, plugOffset = 0): this {
    const F = o.fields ?? OPENING_FIELDS;
    for (let i = 0; i < o.count; i++) {
      for (let k = 0; k < OPENING_FIELDS; k++) this.data.push(o.data[i * F + k]!);
      this.kinds.push(o.kind[i]!);
      this.plugs.push(o.plug[i]! + plugOffset);
    }
    return this;
  }

  /** An opening along floor points a and b (unit directions scaled by 1 + elevation / R). */
  push(
    kind: OpeningKind,
    a: Readonly<Vec3d>,
    b: Readonly<Vec3d>,
    halfWidth: number,
    roof: number,
    plug: number,
  ): this {
    this.data.push(a.x, a.y, a.z, b.x, b.y, b.z, halfWidth, roof);
    this.kinds.push(kind);
    this.plugs.push(plug);
    return this;
  }

  get count(): number {
    return this.kinds.length;
  }

  build(): Openings {
    return {
      count: this.kinds.length,
      data: Float64Array.from(this.data),
      fields: OPENING_FIELDS,
      kind: Uint8Array.from(this.kinds),
      plug: Int32Array.from(this.plugs),
    };
  }
}

/** The height of an arched passage's profile over its floor at `lateral` m from its axis; −1 beyond its wall. */
export function archHeight(halfWidth: number, spring: number, lateral: number): number {
  const x = Math.abs(lateral) / halfWidth;
  if (x > 1) return -1;
  return spring + Math.min(OPENING.rise, halfWidth) * Math.sqrt(1 - x * x);
}

/**
 * Whether a planet-centered point (m) lies in opening `i` (open or not): the CPU twin of
 * `RoadShading.openingHole`, by the formula above.
 */
export function insideOpening(o: Openings, i: number, p: Readonly<Vec3d>, R: number): boolean {
  const f = i * (o.fields ?? OPENING_FIELDS);
  const d = o.data;
  const A = new Vec3d(d[f]!, d[f + 1]!, d[f + 2]!).scale(R);
  const B = new Vec3d(d[f + 3]!, d[f + 4]!, d[f + 5]!).scale(R);
  const half = d[f + 6]!;
  const roof = d[f + 7]!;
  const ab = B.clone().sub(A);
  const t = p.clone().sub(A).dot(ab) / Math.max(ab.lengthSq(), 1e-9);
  if (t < -OPENING.overlap || t > 1 + OPENING.overlap) return false;
  const c = A.clone().addScaled(ab, t);
  const r = p.clone().sub(c);
  const up = c.clone().normalize();
  const v = r.dot(up);
  const lateral = r.addScaled(up, -v).length();
  // A box: between its walls, from just over the floor to its top.
  if (roof < 0) return lateral < half && v > OPENING.frontFloor && v < -roof;
  const m = OPENING.margin;
  if (lateral > half + m || v < -OPENING.below) return false;
  return v < archHeight(half, roof, Math.min(lateral, half)) + m;
}

/**
 * The first opening of `o` that holds the point (m), among those `open` allows (every one by
 * default), or −1.
 */
export function openingAt(
  o: Openings,
  p: Readonly<Vec3d>,
  R: number,
  open: (i: number) => boolean = () => true,
): number {
  for (let i = 0; i < o.count; i++) if (open(i) && insideOpening(o, i, p, R)) return i;
  return -1;
}

/**
 * A mouth in a slope (a cave's, an adit's): at unit direction `at` on its floor, facing into the
 * hill along `axis` (a unit vector tangent to the sphere there), a level passage `depth` m long,
 * `halfWidth` m to each wall, the walls `spring` m to the arch, with an apron of `apron` m
 * before it over which the ground opens up to the springing.
 */
export interface SlopeMouth {
  kind: 'slope';
  at: Vec3d;
  axis: Vec3d;
  floor: number;
  halfWidth: number;
  spring: number;
  depth: number;
  apron: number;
}

/**
 * A shaft in level ground (a sinkhole, a skylight, a stair down): a cylinder `radius` m wide
 * around unit direction `at`, from its floor up to `top`, which stands over the ground all
 * round it.
 */
export interface Shaft {
  kind: 'shaft';
  at: Vec3d;
  floor: number;
  top: number;
  radius: number;
}

export type OpeningSite = SlopeMouth | Shaft;

/** The planet-centered point over the radius at `at` moved `along` m on `axis`, `z` m high. */
function sitePoint(
  at: Readonly<Vec3d>,
  axis: Readonly<Vec3d>,
  along: number,
  z: number,
  R: number,
) {
  return at
    .clone()
    .addScaled(axis, along / R)
    .normalize()
    .scale(1 + z / R);
}

/** The openings of one site, all plugged by `plug`. */
export function siteOpenings(site: OpeningSite, R: number, plug: number, out: OpeningList): void {
  if (site.kind === 'shaft') {
    const a = site.at.clone().scale(1 + site.floor / R);
    const b = site.at.clone().scale(1 + site.top / R);
    out.push(OPENING_KIND.shaft, a, b, site.radius, 1, plug);
    return;
  }
  const { at, axis, floor } = site;
  if (site.apron > 0) {
    out.push(
      OPENING_KIND.slope,
      sitePoint(at, axis, -site.apron, floor, R),
      sitePoint(at, axis, 0, floor, R),
      site.halfWidth,
      -site.spring,
      plug,
    );
  }
  // In pieces of at most 8 m, so the chord bends with the sphere no more than a millimeter.
  const n = Math.max(1, Math.ceil(site.depth / 8));
  for (let k = 0; k < n; k++) {
    out.push(
      OPENING_KIND.slope,
      sitePoint(at, axis, (k * site.depth) / n + (k === 0 ? 0.02 : 0), floor, R),
      sitePoint(at, axis, ((k + 1) * site.depth) / n, floor, R),
      site.halfWidth,
      site.spring,
      plug,
    );
  }
}

/** A unit tangent at `at` on compass heading `heading` (rad, clockwise from north). */
export function headingAxis(at: Readonly<Vec3d>, heading: number): Vec3d {
  const { east, north } = localFrame(at);
  return east.scale(exact.sin(heading)).addScaled(north, exact.cos(heading)).normalize();
}

/**
 * A mouth in the slope near `at`: facing uphill on the ground `height` gives (the drawn
 * surface), with its floor `sink` m under the ground at the face, so the face stands where
 * the hill rises over the passage. Returns null where the ground does not rise over the
 * passage's crown plus `cover` m within its depth (too gentle a slope).
 */
export function slopeMouthAt(
  height: (dir: Readonly<Vec3d>) => number,
  at: Readonly<Vec3d>,
  R: number,
  shape: { halfWidth: number; spring: number; depth: number; apron: number; cover: number },
  sink = 0.3,
): SlopeMouth | null {
  // Uphill: the heading of steepest ascent from a ring of samples 6 m out.
  const h0 = height(at);
  let best = -Infinity;
  let heading = 0;
  for (let k = 0; k < 16; k++) {
    const hd = (k / 16) * 2 * Math.PI;
    const rise = height(sitePoint(at, headingAxis(at, hd), 6, 0, R).normalize()) - h0;
    if (rise > best) {
      best = rise;
      heading = hd;
    }
  }
  const axis = headingAxis(at, heading);
  const floor = h0 - sink;
  const crown = floor + shape.spring + Math.min(OPENING.rise, shape.halfWidth);
  const back = height(sitePoint(at, axis, shape.depth, 0, R).normalize());
  if (back < crown + shape.cover) return null;
  return { kind: 'slope', at: at.clone(), axis, floor, ...shape };
}

/**
 * A shaft at `at`: `radius` m wide, its floor `depth` m under the lowest ground round its rim,
 * its top `rim` m over the highest (on the ground `height` gives).
 */
export function shaftAt(
  height: (dir: Readonly<Vec3d>) => number,
  at: Readonly<Vec3d>,
  R: number,
  radius: number,
  depth: number,
  rim: number,
): Shaft {
  const { east, north } = localFrame(at);
  let lo = height(at);
  let hi = lo;
  for (let k = 0; k < 16; k++) {
    const ang = (k / 16) * 2 * Math.PI;
    for (const r of [radius * 0.5, radius + OPENING.margin + 0.3]) {
      const d = at
        .clone()
        .addScaled(east, (r * exact.cos(ang)) / R)
        .addScaled(north, (r * exact.sin(ang)) / R)
        .normalize();
      const h = height(d);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return { kind: 'shaft', at: at.clone(), floor: lo - depth, top: hi + rim, radius };
}
