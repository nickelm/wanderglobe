/**
 * The layered ground (P-025 §3, D-103, D-111): the ground a character stands on is a set of
 * surfaces in each column, each a partial height function over its own domain, so a body can
 * stand in a tunnel under the hill as well as on the hill.
 *
 * - **The terrain**: the one height function's surface (`surface`, Rule 12), everywhere except
 *   where its point lies inside an opening (`openings.ts`): there the terrain's shader discards
 *   it, and here it is no floor and no ceiling either.
 * - **A bore** (a carved tunnel): within its half-width of the design line, its floor at the
 *   design elevation, its ceiling the bore's profile over it (walls `spring` m high under a
 *   flattened round arch); beyond its portal faces, the paved apron, open to the sky.
 * - **A cutting** (the walled cutting before a portal): its paved floor between the walls,
 *   open to the sky, and the walls themselves, each a column of masonry whose top is its only
 *   surface (nothing under it can be stood on).
 *
 * Four queries over these:
 *
 * - **Floor**: the highest surface at or below the feet plus `reach` (the step height), over
 *   every domain that holds the direction; −Infinity where there is none (the column is rock
 *   there: a wall).
 * - **Ceiling**: over a floor, the lowest of its own ceiling and any surface above it
 *   (Infinity in the open).
 * - **Wall**: whether a body of a height can stand at a place: no floor within reach, or a
 *   ceiling lower than its head.
 * - **Above**: the lowest surface over the feet, where a body in the rock is lifted to.
 *
 * Each layer stays a height field (2.5D), so the controller's rules, slope, step and fall,
 * keep their meaning on every layer. `inset` keeps a body's center that far off a bore's or a
 * cutting's walls (its radius). The interiors' records are plain data (`GroundInteriors`); the
 * world's tunnels give theirs through `tunnelInteriors` (`world/networks/tunnels.ts`). Pure:
 * no three.js; only the near records are tested, kept in a list round the last query.
 */
import { Vec3d } from '../../core/vec3d';
import { archHeight, insideOpening, NO_OPENINGS, OPENING, OPENING_FIELDS } from './openings';
import type { Openings } from './openings';

/** A bore's interior: its design line, its floor along it and its profile (m). */
export interface BoreInterior {
  /** Unit directions of the line's points, their floor elevations (m) and arc lengths (m). */
  points: readonly Readonly<Vec3d>[];
  floor: readonly number[];
  s: readonly number[];
  /** Half the bore's width at its floor, and its walls' height to the arch's springing (m). */
  halfWidth: number;
  spring: number;
  /** Arc lengths of the portal faces: the profile roofs the bore between them. */
  faces: readonly [number, number];
  /**
   * How far (m) the floor runs on past each face, open to the sky (the paved apron, or a short
   * overlap with the cutting there), `apronHalfWidths` m to either side, `pave` m over the floor.
   */
  aprons: readonly [number, number];
  apronHalfWidths: readonly [number, number];
  pave: number;
}

/** A walled cutting's floor and walls, from its face out (m). */
export interface CuttingInterior {
  points: readonly Readonly<Vec3d>[];
  floor: readonly number[];
  /** The walls' height over the floor at each point (0: none). */
  wall: readonly number[];
  /** Half the paved floor's width, and the walls' thickness (m). */
  halfWidth: number;
  thick: number;
  /** The paving stands this far over the floor (m). */
  pave: number;
}

/** Everything under or in the terrain that the ground knows of. */
export interface GroundInteriors {
  bores: readonly BoreInterior[];
  cuttings: readonly CuttingInterior[];
  /** The terrain's openings, inside which the terrain is no surface. */
  openings: Openings;
}

export const NO_INTERIORS: GroundInteriors = { bores: [], cuttings: [], openings: NO_OPENINGS };

/** A column's floor and the ceiling over it (m); floor −Infinity where none is within reach. */
export interface GroundColumn {
  floor: number;
  ceiling: number;
}

/** The layered ground's tuning (m). */
export const GROUND = {
  /** The near records are those within this of the list's center. */
  near: 2000,
  /** The list is gathered again once a query lies this far from its center. */
  refresh: 800,
  /** A record's bounding cap grows by this (m) for its walls and margins. */
  pad: 6,
} as const;

/** One surface in a column: its height, its own ceiling, and whether it is solid below. */
interface Surface {
  h: number;
  ceil: number;
  solid: boolean;
  /**
   * A bore's void (m, low and high): the terrain inside it is no surface (D-265). A column
   * within a body's inset of the bore's wall carves without a floor of its own (`h` NaN).
   */
  carve?: [number, number];
}

/** A record's bounding cap: center (unit) and the cosine of its angular radius. */
interface Cap {
  c: Vec3d;
  angle: number;
}

/** What the near list holds: a bore's segment, a cutting's segment, an opening. */
interface NearSet {
  center: Vec3d;
  bores: { b: number; i: number }[];
  cuttings: { c: number; q: number }[];
  openings: number[];
}

const scratch = { a: new Vec3d(), c: new Vec3d(), p: new Vec3d() };

/**
 * The planes that divide a line into its segments' domains: at each point, the plane through it
 * whose normal is the mean of its segments' directions (the first and last segment's own at the
 * ends), as the bore's rings stand. A point between two neighbors' planes belongs to their
 * segment, at the fraction its distances to them give, so the arc length, and the floor with
 * it, run on without a step round the inside of a bend.
 */
export function linePlanes(points: readonly Readonly<Vec3d>[]): Vec3d[] {
  const n = points.length;
  const dir = (i: number) => points[i + 1]!.clone().sub(points[i]!).normalize();
  return points.map((p, i) => {
    const v = (i === 0 ? dir(0) : i === n - 1 ? dir(n - 2) : dir(i - 1).add(dir(i))).clone();
    return v.addScaled(p, -v.dot(p)).normalize();
  });
}

/**
 * Where unit direction `d` lies on segment `i` of a line with its `planes`: the fraction along
 * it and the distance (m) to the point there; null if `d` lies outside the segment's domain.
 */
export function onLine(
  points: readonly Readonly<Vec3d>[],
  normals: readonly Readonly<Vec3d>[],
  i: number,
  d: Readonly<Vec3d>,
  R: number,
): { t: number; lateral: number } | null {
  const a = points[i]!;
  const b = points[i + 1]!;
  const d0 = scratch.a.copy(d).sub(a).dot(normals[i]!);
  const d1 = scratch.a
    .copy(d)
    .sub(b)
    .dot(normals[i + 1]!);
  if (d0 < 0 || d1 > 0) return null;
  const t = d0 - d1 > 0 ? d0 / (d0 - d1) : 0;
  const c = scratch.c.copy(b).sub(a).scale(t).add(a).normalize();
  return { t, lateral: c.distanceTo(d) * R };
}

/** The interiors and openings of a world, indexed for queries near a place. */
export class GroundLayers {
  private readonly boreCaps: Cap[][];
  private readonly cuttingCaps: Cap[][];
  private readonly openingCaps: Cap[];
  private readonly borePlanes: Vec3d[][];
  private readonly cuttingPlanes: Vec3d[][];
  private nearSet: NearSet | null = null;

  constructor(
    readonly radius: number,
    readonly interiors: GroundInteriors = NO_INTERIORS,
  ) {
    const R = radius;
    const segCap = (a: Readonly<Vec3d>, b: Readonly<Vec3d>, half: number): Cap => {
      const c = a.clone().add(b).normalize();
      return { c, angle: (a.distanceTo(b) * R) / 2 / R + (half + GROUND.pad) / R };
    };
    this.boreCaps = interiors.bores.map((b) =>
      b.points
        .slice(1)
        .map((p, i) =>
          segCap(b.points[i]!, p, Math.max(b.halfWidth, ...b.apronHalfWidths) + b.spring),
        ),
    );
    this.cuttingCaps = interiors.cuttings.map((k) =>
      k.points.slice(1).map((p, q) => segCap(k.points[q]!, p, k.halfWidth + k.thick)),
    );
    this.borePlanes = interiors.bores.map((b) => linePlanes(b.points));
    this.cuttingPlanes = interiors.cuttings.map((k) => linePlanes(k.points));
    const o = interiors.openings;
    const F = o.fields ?? OPENING_FIELDS;
    this.openingCaps = [];
    for (let i = 0; i < o.count; i++) {
      const a = new Vec3d(o.data[i * F]!, o.data[i * F + 1]!, o.data[i * F + 2]!);
      const b = new Vec3d(o.data[i * F + 3]!, o.data[i * F + 4]!, o.data[i * F + 5]!);
      const half = o.data[i * F + 6]! + OPENING.margin + OPENING.rise;
      const cap = segCap(a.clone().normalize(), b.clone().normalize(), half);
      // An upright chord (a shaft) is as tall as it is: its cap reaches its top.
      cap.angle += Math.abs(a.length() - b.length());
      this.openingCaps.push(cap);
    }
  }

  /** Whether the world has any interior or opening. */
  get empty(): boolean {
    const i = this.interiors;
    return i.bores.length === 0 && i.cuttings.length === 0 && i.openings.count === 0;
  }

  /** The records near unit direction `d`, gathered again when `d` leaves the list's reach. */
  near(d: Readonly<Vec3d>): NearSet {
    const R = this.radius;
    const n = this.nearSet;
    if (n && n.center.distanceTo(d) * R < GROUND.refresh) return n;
    const set: NearSet = { center: d.clone(), bores: [], cuttings: [], openings: [] };
    const reach = GROUND.near / R;
    const within = (cap: Cap) => Math.acos(Math.min(1, cap.c.dot(d))) < cap.angle + reach;
    this.boreCaps.forEach((caps, b) =>
      caps.forEach((cap, i) => {
        if (within(cap)) set.bores.push({ b, i });
      }),
    );
    this.cuttingCaps.forEach((caps, c) =>
      caps.forEach((cap, q) => {
        if (within(cap)) set.cuttings.push({ c, q });
      }),
    );
    this.openingCaps.forEach((cap, i) => {
      if (within(cap)) set.openings.push(i);
    });
    this.nearSet = set;
    return set;
  }

  /**
   * The interiors' surfaces in the column at unit direction `d` (pushed onto `out`), for a body
   * whose center keeps `inset` m off their walls.
   */
  interiorSurfaces(d: Readonly<Vec3d>, inset: number, out: Surface[]): void {
    const R = this.radius;
    const set = this.near(d);
    if (set.bores.length === 0 && set.cuttings.length === 0) return;
    const angle = (cap: Cap) => Math.acos(Math.min(1, cap.c.dot(d)));
    // Each bore: its nearest segment that holds the direction.
    let bore = -1;
    let best: { lateral: number; s: number; floor: number } | null = null;
    const flush = () => {
      if (bore < 0 || !best) return;
      const b = this.interiors.bores[bore]!;
      const inside = best.s >= b.faces[0] && best.s <= b.faces[1];
      const half = inside ? b.halfWidth : b.apronHalfWidths[best.s < b.faces[0] ? 0 : 1];
      const room = best.lateral + inset < half;
      if (inside) {
        const lateral = Math.min(b.halfWidth, best.lateral);
        out.push({
          h: room ? best.floor : NaN,
          ceil:
            best.floor +
            archHeight(b.halfWidth, b.spring, Math.min(b.halfWidth, best.lateral + inset)),
          solid: false,
          carve: [
            best.floor - OPENING.below,
            best.floor + archHeight(b.halfWidth, b.spring, lateral) + OPENING.margin,
          ],
        });
      } else if (room) {
        out.push({ h: best.floor + b.pave, ceil: Infinity, solid: false });
      }
    };
    for (const { b, i } of set.bores) {
      if (b !== bore) {
        flush();
        bore = b;
        best = null;
      }
      const cap = this.boreCaps[b]![i]!;
      if (angle(cap) > cap.angle) continue;
      const rec = this.interiors.bores[b]!;
      const at = onLine(rec.points, this.borePlanes[b]!, i, d, R);
      if (!at) continue;
      const { t: tc, lateral } = at;
      const s = rec.s[i]! + (rec.s[i + 1]! - rec.s[i]!) * tc;
      if (s < rec.faces[0] - rec.aprons[0] || s > rec.faces[1] + rec.aprons[1]) continue;
      const inside = s >= rec.faces[0] && s <= rec.faces[1];
      const half = inside ? rec.halfWidth : rec.apronHalfWidths[s < rec.faces[0] ? 0 : 1];
      if (lateral >= half) continue;
      if (best && best.lateral <= lateral) continue;
      best = { lateral, s, floor: rec.floor[i]! + (rec.floor[i + 1]! - rec.floor[i]!) * tc };
    }
    flush();
    // Each cutting: its nearest segment, between its face and its outer end.
    let cutting = -1;
    let near: { lateral: number; floor: number; top: number } | null = null;
    const flushCutting = () => {
      if (cutting < 0 || !near) return;
      const k = this.interiors.cuttings[cutting]!;
      if (near.lateral + inset < k.halfWidth)
        out.push({ h: near.floor + k.pave, ceil: Infinity, solid: false });
      else if (near.top > 0 && near.lateral - inset < k.halfWidth + k.thick)
        out.push({ h: near.floor + near.top, ceil: Infinity, solid: true });
    };
    for (const { c, q } of set.cuttings) {
      const k = this.interiors.cuttings[c]!;
      if (c !== cutting) {
        flushCutting();
        cutting = c;
        near = null;
      }
      const cap = this.cuttingCaps[c]![q]!;
      if (angle(cap) > cap.angle) continue;
      const at = onLine(k.points, this.cuttingPlanes[c]!, q, d, R);
      if (!at) continue;
      const { t: tc, lateral } = at;
      if (near && near.lateral <= lateral) continue;
      near = {
        lateral,
        floor: k.floor[q]! + (k.floor[q + 1]! - k.floor[q]!) * tc,
        top: Math.min(k.wall[q]!, k.wall[q + 1]!),
      };
    }
    flushCutting();
  }

  /** Whether the terrain's point `h` m high at unit direction `d` lies inside an opening. */
  cutAt(d: Readonly<Vec3d>, h: number, open: (i: number) => boolean): boolean {
    const set = this.near(d);
    if (set.openings.length === 0) return false;
    const R = this.radius;
    const p = scratch.p.copy(d).scale(R + h);
    for (const i of set.openings) {
      const cap = this.openingCaps[i]!;
      if (Math.acos(Math.min(1, cap.c.dot(d))) > cap.angle) continue;
      if (open(i) && insideOpening(this.interiors.openings, i, p, R)) return true;
    }
    return false;
  }
}

/**
 * The ground as a body meets it: the terrain's surface (`surface`, m at a unit direction, null
 * where it is not known yet) with the layers of `layers`. `inset` keeps a body's center off the
 * interiors' walls (m); `open` says which openings are open (every one by default, D-264).
 */
export class LayeredGround {
  private readonly surfaces: Surface[] = [];
  private readonly last = new Vec3d(NaN, NaN, NaN);
  private lastGround: number | null = null;

  constructor(
    readonly layers: GroundLayers,
    readonly surface: (d: Readonly<Vec3d>) => number | null,
    readonly inset = 0,
    readonly open: (i: number) => boolean = () => true,
  ) {}

  /** The column at `d`: its surfaces, highest-first, those under a solid one dropped; false if unknown. */
  private column(d: Readonly<Vec3d>): boolean {
    const g = this.surface(d);
    if (g === null) return false;
    // The same column as the last query (its floor, then its ceiling) is not gathered again.
    const l = this.last;
    if (l.x === d.x && l.y === d.y && l.z === d.z && this.lastGround === g) return true;
    l.copy(d);
    this.lastGround = g;
    const list = this.surfaces;
    list.length = 0;
    if (this.layers.empty) {
      list.push({ h: g, ceil: Infinity, solid: false });
      return true;
    }
    this.layers.interiorSurfaces(d, this.inset, list);
    // The terrain, unless an opening discards it there or a bore's void holds it (D-265).
    const carved = list.some((s) => s.carve && g > s.carve[0] && g < s.carve[1]);
    if (!carved && !this.layers.cutAt(d, g, this.open))
      list.push({ h: g, ceil: Infinity, solid: false });
    // A bore's column within the body's inset of its wall carves, but holds no floor.
    for (let k = list.length - 1; k >= 0; k--) if (Number.isNaN(list[k]!.h)) list.splice(k, 1);
    list.sort((a, b) => b.h - a.h);
    // Nothing under a solid column (a cutting's wall) is a surface.
    const solid = list.findIndex((s) => s.solid);
    if (solid >= 0) list.length = solid + 1;
    return true;
  }

  /** The ceiling over surface `k` of the column: its own, or the next surface above it. */
  private ceilingOf(k: number): number {
    const s = this.surfaces[k]!;
    let c = s.ceil;
    for (let j = k - 1; j >= 0; j--) {
      const above = this.surfaces[j]!;
      if (above.h > s.h + 1e-3) c = Math.min(c, above.h);
    }
    return c;
  }

  /** Index of the highest surface at or below `top`, or −1. */
  private under(top: number): number {
    const list = this.surfaces;
    for (let k = 0; k < list.length; k++) if (list[k]!.h <= top) return k;
    return -1;
  }

  /**
   * The floor and the ceiling over it at unit direction `d` for feet `feet` m high: the highest
   * surface at or below `feet + reach`, floor −Infinity where none is (the column is rock: a
   * wall); null where the terrain is not known yet.
   */
  at(d: Readonly<Vec3d>, feet: number, reach = 0): GroundColumn | null {
    if (!this.column(d)) return null;
    const k = this.under(feet + reach);
    if (k < 0) return { floor: -Infinity, ceiling: -Infinity };
    return { floor: this.surfaces[k]!.h, ceiling: this.ceilingOf(k) };
  }

  /** The floor (m) under feet `feet` m high within `reach` over them: see `at`. */
  floor(d: Readonly<Vec3d>, feet: number, reach = 0): number | null {
    return this.at(d, feet, reach)?.floor ?? null;
  }

  /** The ceiling (m) over the floor at `floor` m, the highest at or under it (Infinity in the open). */
  ceiling(d: Readonly<Vec3d>, floor: number): number | null {
    return this.at(d, floor, 1e-6)?.ceiling ?? null;
  }

  /**
   * The lowest surface over `feet` m at unit direction `d`: where a body found in the rock (the
   * terrain risen past its feet) is lifted to; null where there is none or the terrain is not
   * known yet.
   */
  above(d: Readonly<Vec3d>, feet: number): number | null {
    if (!this.column(d)) return null;
    const list = this.surfaces;
    for (let k = list.length - 1; k >= 0; k--) if (list[k]!.h > feet) return list[k]!.h;
    return null;
  }

  /** The highest surface at `d` (the hill over a tunnel): where a body is put down from above. */
  top(d: Readonly<Vec3d>): number | null {
    return this.floor(d, Infinity);
  }

  /**
   * Whether a wall stands at `d` for a body `height` m tall with its feet at `feet`: no floor
   * within `reach` over them, or a ceiling under its head; null where not known.
   */
  wall(d: Readonly<Vec3d>, feet: number, height: number, reach = 0): boolean | null {
    const c = this.at(d, feet, reach);
    if (!c) return null;
    return c.floor === -Infinity || c.ceiling - Math.max(c.floor, feet) < height;
  }

  /**
   * Whether the planet-centered point `p` (m) lies in the open, at least `clearance` m over
   * its floor and under its ceiling (the chase camera's test); null where not known.
   */
  clear(p: Readonly<Vec3d>, clearance: number): boolean | null {
    const r = p.length();
    const h = r - this.layers.radius;
    const c = this.at(p.clone().scale(1 / r), h);
    if (!c) return null;
    return h - c.floor >= clearance && c.ceiling - h >= clearance;
  }
}
