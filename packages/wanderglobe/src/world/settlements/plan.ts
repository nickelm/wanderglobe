/**
 * A settlement's plan: streets, blocks, parcels,
 * districts, buildings, landmarks and candidate targets, from its input alone.
 *
 * - **Cities, towns and villages** grow from an organic core (`oldCore.ts`, D-068):
 *   wards round a market square or a green, radial streets to where the roads arrive, a
 *   ring round a town's core, lanes round every built ward; blocks from the street
 *   graph's faces, districts by ward, parcels and buildings by district and style.
 *   Villages keep no ring and build plots with a house and, on farms, a barn.
 * - **Farmsteads** round villages and towns at field corners.
 *
 * - **Walls** (WP-2.39, `walls.ts`): every city and the larger towns are walled along their
 *   ring, with gatehouses where radial streets and roads cross it; buildings and standalone
 *   landmarks keep clear of it.
 *
 * Streams (each forked by the settlement's key, so plans are independent of the order
 * they are built in): `settlements/streets`, `settlements/districts`,
 * `settlements/parcels`, `settlements/buildings`, `settlements/landmarks`,
 * `settlements/farmsteads`, `settlements/walls`.
 */
import * as exact from '../../core/exact';
import { rng } from '../../core/rng';
import type { Rng, WorldSeed } from '../../core/rng';
import { blocksFromFaces } from './blocks';
import { DISTRICT_RULES, parcelBuilding, STYLE_PARCEL, boxInside } from './buildings';
import { assignDistricts, districtGround } from './districts';
import type { BlockContext } from './districts';
import { SettlementFrame } from './frame';
import {
  boxCorners,
  Lattice,
  LineSet,
  lineAngleDiff,
  minAreaBox,
  pointInPoly,
  polyArea,
  polyCentroid,
  polylineLength,
  segDist,
  segIntersect,
  SpatialHash,
} from './geom';
import type { Poly } from './geom';
import { buildGraph, faces } from './graph';
import type { GraphLine } from './graph';
import { landmarkName, placeName } from './landmarks';
import { organicCore, wardAt, WardState } from './oldCore';
import { subdivideBlock } from './parcels';
import { PALETTES } from './styles';
import { GroundCache, TensorField } from './tensorField';
import {
  BuildingKind,
  District,
  Extra,
  Ground,
  LandmarkKind,
  Roof,
  STREET_HALF_WIDTH,
  StreetKind,
  Style,
  PlaceKind,
  Tier,
} from './types';
import type {
  Block,
  Building,
  CandidatePlace,
  Landmark,
  Pad,
  Parcel,
  SiteAnchor,
  PlanMetrics,
  SettlementInput,
  SettlementPlan,
  Street,
  TownWall,
} from './types';
import { boxesOverlap, farmstead, fieldCorner, plotBuildings, VILLAGE_PLOT } from './village';
import { isWalled, planWall, WALL_TIER, WallIndex } from './walls';

/** Vehicle streets steeper than this become paths, and than STAIRS_GRADE stairs. */
export const GRADE_LIMIT = 0.1;
export const STAIRS_GRADE = 0.25;

type B = Omit<Building, 'parcel' | 'block' | 'landmark'>;

export interface PlanOptions {
  /** The world's canopy seed, for field corners; none skips farmsteads. */
  fieldSeed?: number;
  radius: number;
}

class Context {
  readonly frame: SettlementFrame;
  readonly ground: GroundCache;
  readonly palette;
  readonly outline: number[];
  private readonly rivers = new SpatialHash<[number, number, number, number, number]>(100);
  /** The small streams' pieces, for the buildings that would stand in one. */
  private readonly brooks = new SpatialHash<[number, number, number, number, number]>(50);
  readonly streets: Street[] = [];
  readonly blocks: Block[] = [];
  readonly parcels: Parcel[] = [];
  readonly buildings: Building[] = [];
  readonly landmarks: Landmark[] = [];
  readonly places: CandidatePlace[] = [];
  readonly plumes: number[] = [];
  /** Buildings given way to landmarks and sites, dropped by `compact` at the end. */
  readonly removed = new Set<number>();
  /** Original class of each street before the grade check (for the slope metric). */
  readonly traced: StreetKind[] = [];
  dropped = 0;
  coreRadius = 0;
  /** The ring's wall and its clearance index (WP-2.39), and the buildings it turned away. */
  wall: TownWall | null = null;
  wallIndex: WallIndex | null = null;
  wallDropped = 0;
  /** The ground's water on a 10 m lattice, and the lines the districts measure to. */
  private readonly wet: Lattice<boolean>;
  readonly lineSets: { water: LineSet; shore: LineSet; arterials: LineSet };
  private streetSet: LineSet | null = null;

  constructor(
    readonly input: SettlementInput,
    readonly seed: WorldSeed,
    readonly opts: PlanOptions,
  ) {
    this.frame = new SettlementFrame(input.center, opts.radius);
    this.ground = new GroundCache(input.ground, 30);
    this.palette = PALETTES[input.style]!;
    this.outline = Array.from(input.outline);
    this.wet = new Lattice(10, (x, y) => input.ground.water(x, y));
    this.lineSets = {
      water: new LineSet([...input.rivers, ...input.coasts], 250),
      shore: new LineSet(input.coasts, 250),
      arterials: new LineSet(input.arterials, 250),
    };
    for (const [lines, hash] of [
      [input.rivers, this.rivers],
      [input.brooks ?? [], this.brooks],
    ] as const)
      for (const rv of lines) {
        const p = rv.points;
        for (let i = 0; i + 3 < p.length; i += 2) {
          hash.addBox(
            Math.min(p[i]!, p[i + 2]!) - rv.halfWidth,
            Math.min(p[i + 1]!, p[i + 3]!) - rv.halfWidth,
            Math.max(p[i]!, p[i + 2]!) + rv.halfWidth,
            Math.max(p[i + 1]!, p[i + 3]!) + rv.halfWidth,
            [p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!, rv.halfWidth],
          );
        }
      }
  }

  stream(name: string): Rng {
    return rng(this.seed, `settlements/${name}`).fork(this.input.key);
  }

  /** Extent radius (m) toward bearing `a`. */
  extent(a: number): number {
    const k = this.outline.length;
    const t = ((((a / (2 * Math.PI)) % 1) + 1) % 1) * k;
    const i = Math.floor(t) % k;
    const f = t - Math.floor(t);
    return this.outline[i]! * (1 - f) + this.outline[(i + 1) % k]! * f;
  }

  share(x: number, y: number): number {
    return exact.hypot(x, y) / Math.max(1, this.extent(exact.atan2(y, x)));
  }

  water(x: number, y: number, margin = 3): boolean {
    if (this.wet.nearest(x, y)) return true;
    return this.rivers.near(
      x,
      y,
      margin + 60,
      ([ax, ay, bx, by, hw]) => segDist(x, y, ax, ay, bx, by).d < hw + margin,
    );
  }

  slope(x: number, y: number): number {
    const [gx, gy] = this.ground.gradient(x, y);
    return exact.hypot(gx, gy);
  }

  /** Whether a small stream runs through a building's box, or within a meter of it. */
  private inBrook(b: B): boolean {
    const cos = exact.cos(b.angle);
    const sin = exact.sin(b.angle);
    const reach = exact.hypot(b.halfLength, b.halfWidth) + 1;
    return this.brooks.near(b.x, b.y, reach, ([ax, ay, bx, by, hw]) => {
      // Along the piece by the meter or two, in the box's own frame.
      const n = Math.max(1, Math.ceil(exact.hypot(bx - ax, by - ay) / 2));
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n - b.x;
        const y = ay + ((by - ay) * i) / n - b.y;
        const u = Math.abs(x * cos + y * sin) - b.halfLength;
        const v = Math.abs(y * cos - x * sin) - b.halfWidth;
        if (exact.hypot(Math.max(0, u), Math.max(0, v)) < hw + 1) return true;
      }
      return false;
    });
  }

  /** Distance (m) to the nearest line of a set, up to 2 km (else 2 km). */
  distTo(set: LineSet, x: number, y: number): number {
    return Math.min(2000, set.nearest(x, y, 2000).d);
  }

  /** The streets as a line set, built once the streets are in. */
  streetLines(): LineSet {
    this.streetSet ??= new LineSet(
      this.streets.map((s) => ({ points: s.points, weight: STREET_HALF_WIDTH[s.kind]! })),
      150,
    );
    return this.streetSet;
  }

  /** Distance (m) from (x, y) to the nearest street's edge. */
  streetClearance(x: number, y: number): number {
    const n = this.streetLines().nearest(x, y, 200);
    return n.d - n.weight;
  }

  addBuilding(b: B, parcel: number, block: number, landmark = -1): number {
    // Terrain fit: no building over water, none on ground steeper than 45%.
    const c = boxCorners(b.x, b.y, b.angle, b.halfLength, b.halfWidth);
    for (let i = 0; i < 4; i++) if (this.water(c[i * 2]!, c[i * 2 + 1]!, 1)) return -1;
    if (this.slope(b.x, b.y) > 0.45 || this.inBrook(b)) return -1;
    // Nothing stands on the wall or against it (WP-2.39).
    if (this.wallIndex && !this.wallIndex.clear(b.x, b.y, b.angle, b.halfLength, b.halfWidth)) {
      this.wallDropped++;
      return -1;
    }
    this.buildings.push({ ...b, parcel, block, landmark });
    return this.buildings.length - 1;
  }

  addLandmark(l: Omit<Landmark, 'name'>, r: Rng): number {
    const name = landmarkName(l.kind, this.input.name, this.input.flavor, this.input.style, r);
    this.landmarks.push({ ...l, name });
    const i = this.landmarks.length - 1;
    if (l.kind === LandmarkKind.Kiln) this.plumes.push(i);
    return i;
  }

  /** Graph edges become streets; vehicle streets steeper than the limit become paths or stairs. */
  addStreets(edges: { kind: number; points: number[] }[]): void {
    for (const e of edges) {
      const pts = e.points;
      let grade = 0;
      let wet = false;
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const L = exact.hypot(pts[i + 2]! - pts[i]!, pts[i + 3]! - pts[i + 1]!);
        const n = Math.max(1, Math.ceil(L / 25));
        let h0 = this.ground.height(pts[i]!, pts[i + 1]!);
        for (let k = 1; k <= n; k++) {
          const x = pts[i]! + ((pts[i + 2]! - pts[i]!) * k) / n;
          const y = pts[i + 1]! + ((pts[i + 3]! - pts[i + 1]!) * k) / n;
          const h1 = this.ground.height(x, y);
          grade = Math.max(grade, Math.abs(h1 - h0) / (L / n));
          h0 = h1;
          if (e.kind !== StreetKind.Arterial && this.water(x, y, 0)) wet = true;
        }
      }
      if (wet) continue;
      let kind = e.kind as StreetKind;
      if (kind !== StreetKind.Arterial && kind <= StreetKind.Lane && grade > GRADE_LIMIT) {
        kind = grade > STAIRS_GRADE ? StreetKind.Stairs : StreetKind.Path;
      }
      this.streets.push({ kind, points: pts, grade });
      this.traced.push(e.kind as StreetKind);
    }
  }

  metrics(ms: number): PlanMetrics {
    const streetLength = [0, 0, 0, 0, 0, 0];
    let slopedMinor = 0;
    let slopedMinorAlong = 0;
    let steepVehicle = 0;
    let inWater = 0;
    // Per 250 m tile: c, s and length of the streets' pieces.
    const tiles = new Map<number, [number, number, number]>();
    this.streets.forEach((s, k) => {
      streetLength[s.kind] = (streetLength[s.kind] ?? 0) + polylineLength(s.points);
      if (s.kind >= StreetKind.Major && s.kind <= StreetKind.Lane)
        for (let i = 0; i + 3 < s.points.length; i += 2) {
          const dx = s.points[i + 2]! - s.points[i]!;
          const dy = s.points[i + 3]! - s.points[i + 1]!;
          const l = exact.hypot(dx, dy);
          const a = 4 * exact.atan2(dy, dx);
          const key =
            Math.floor((s.points[i]! + dx / 2) / 250) * 65536 +
            Math.floor((s.points[i + 1]! + dy / 2) / 250);
          const t = tiles.get(key) ?? [0, 0, 0];
          t[0] += l * exact.cos(a);
          t[1] += l * exact.sin(a);
          t[2] += l;
          tiles.set(key, t);
        }
      if (
        s.kind !== StreetKind.Arterial &&
        s.kind <= StreetKind.Lane &&
        s.grade > GRADE_LIMIT + 1e-9
      )
        steepVehicle++;
      if (this.traced[k] !== StreetKind.Minor && this.traced[k] !== StreetKind.Lane) return;
      const p = s.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const L = exact.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!);
        const n = Math.max(1, Math.ceil(L / 25));
        const angle = exact.atan2(p[i + 3]! - p[i + 1]!, p[i + 2]! - p[i]!);
        for (let q = 0; q < n; q++) {
          const x = p[i]! + ((p[i + 2]! - p[i]!) * (q + 0.5)) / n;
          const y = p[i + 1]! + ((p[i + 3]! - p[i + 1]!) * (q + 0.5)) / n;
          const [gx, gy] = this.ground.gradient(x, y);
          if (exact.hypot(gx, gy) <= 0.1) continue;
          slopedMinor += L / n;
          if (lineAngleDiff(angle, exact.atan2(gy, gx) + Math.PI / 2) < Math.PI / 6)
            slopedMinorAlong += L / n;
        }
      }
    });
    let outsideParcel = 0;
    for (const b of this.buildings) {
      const c = boxCorners(b.x, b.y, b.angle, b.halfLength, b.halfWidth);
      for (let i = 0; i < 4; i++)
        if (this.water(c[i * 2]!, c[i * 2 + 1]!, 0)) {
          inWater++;
          break;
        }
      if (b.parcel < 0) continue;
      const poly = this.parcels[b.parcel]!.polygon;
      // A hair of tolerance for corners on the parcel's own edge.
      const sh = boxCorners(b.x, b.y, b.angle, b.halfLength * 0.999, b.halfWidth * 0.999);
      for (let i = 0; i < 4; i++) {
        if (!pointInPoly(sh[i * 2]!, sh[i * 2 + 1]!, poly)) {
          outsideParcel++;
          break;
        }
      }
    }
    const noFrontage = this.parcels.filter(
      (p) => exact.hypot(p.frontage[2] - p.frontage[0], p.frontage[3] - p.frontage[1]) < 1,
    ).length;
    return {
      streetLength,
      slopedMinor,
      slopedMinorAlong,
      steepVehicle,
      outsideParcel,
      noFrontage,
      inWater,
      droppedBlocks: this.dropped,
      gridOrder: gridOrder(tiles),
      wallDropped: this.wallDropped,
      ms,
    };
  }
}

/** The grid order of per-tile sums (c, s, length): Σ |(c, s)| / Σ length. */
function gridOrder(tiles: Map<number, [number, number, number]>): number {
  let m = 0;
  let w = 0;
  for (const [c, s, l] of tiles.values()) {
    m += exact.hypot(c, s);
    w += l;
  }
  return w > 0 ? m / w : 0;
}

/** Plans one settlement. Pure and deterministic in (input, seed). */
export function planSettlement(
  input: SettlementInput,
  seed: WorldSeed,
  opts: PlanOptions,
): SettlementPlan {
  const t0 = performance.now();
  const ctx = new Context(input, seed, opts);
  if (input.tier === Tier.Hamlet) planHamlet(ctx);
  else planOrganic(ctx);
  if ((input.tier === Tier.Town || input.tier === Tier.Village) && opts.fieldSeed !== undefined)
    addFarmsteads(ctx);
  addBridges(ctx);
  placeAnchors(ctx);
  compact(ctx);
  const pads = largePads(ctx);
  const ms = performance.now() - t0;
  return {
    key: input.key,
    name: input.name,
    tier: input.tier,
    style: input.style,
    center: input.center,
    coreRadius: ctx.coreRadius,
    wall: ctx.wall,
    streets: ctx.streets,
    blocks: ctx.blocks,
    parcels: ctx.parcels,
    buildings: ctx.buildings,
    landmarks: ctx.landmarks,
    places: ctx.places,
    plumes: ctx.plumes,
    pads,
    metrics: ctx.metrics(ms),
  };
}

function meanRadius(ctx: Context): number {
  return ctx.outline.reduce((a, b) => a + b, 0) / ctx.outline.length;
}

/** The organic plan's settings by tier: ring (share of the radius, least, most), ward spacing at the center and the edge, the square's inradius, suburbs kept near the ring and at the edge, and the least number of radial streets. */
const TIER_PLAN: Record<
  number,
  {
    ring: [number, number, number] | null;
    spacing: [number, number];
    square: number;
    suburbs: [number, number];
    radials: number;
  }
> = {
  [Tier.City]: {
    ring: [0.3, 300, 900],
    spacing: [70, 180],
    square: 34,
    suburbs: [1, 0.7],
    radials: 4,
  },
  [Tier.Town]: {
    ring: [0.4, 110, 400],
    spacing: [60, 130],
    square: 28,
    suburbs: [0.95, 0.6],
    radials: 3,
  },
  [Tier.Village]: { ring: null, spacing: [42, 72], square: 22, suburbs: [1, 0.9], radials: 2 },
};

/**
 * Bearings of gates without a road: the tracks that leave the settlement first (D-140),
 * then seeded bearings away from the roads' and each other's, until the tier's count.
 */
function gateBearings(ctx: Context, want: number, r: Rng): number[] {
  const taken: number[] = [];
  // The roads' own ends, where they leave the extent.
  for (const a of ctx.input.arterials) {
    const p = a.points;
    if (p.length < 4) continue;
    for (const i of [0, p.length - 2]) {
      const d = exact.hypot(p[i]!, p[i + 1]!);
      if (d > meanRadius(ctx) * 0.8) taken.push(exact.atan2(p[i + 1]!, p[i]!));
    }
  }
  const gap = (a: number) =>
    taken.reduce((m, b) => {
      let d = Math.abs(a - b) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return Math.min(m, d);
    }, Math.PI);
  const out: number[] = [];
  for (const a of ctx.input.ways ?? []) {
    if (gap(a) < Math.PI / 5) continue;
    out.push(a);
    taken.push(a);
  }
  const base = r.nextFloat() * 2 * Math.PI;
  for (let k = 0; taken.length < want && k < 24; k++) {
    const a = base + k * 2.39996 + (r.nextFloat() - 0.5) * 0.3;
    if (gap(a) < (2 * Math.PI) / (want + 2)) continue;
    const d = ctx.extent(a) * 0.9;
    if (ctx.water(d * exact.cos(a), d * exact.sin(a), 5)) continue;
    out.push(a);
    taken.push(a);
  }
  return out;
}

/** The part of the line through (x, y) along `angle` inside convex polygon `p`, or null. */
function chordThrough(p: Poly, x: number, y: number, angle: number): number[] | null {
  const ux = exact.cos(angle);
  const uy = exact.sin(angle);
  let t0 = -Infinity;
  let t1 = Infinity;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // Inward normal of a counterclockwise edge.
    const ex = p[j * 2]! - p[i * 2]!;
    const ey = p[j * 2 + 1]! - p[i * 2 + 1]!;
    const nx = -ey;
    const ny = ex;
    const num = (x - p[i * 2]!) * nx + (y - p[i * 2 + 1]!) * ny;
    const den = ux * nx + uy * ny;
    if (Math.abs(den) < 1e-9) {
      if (num < 0) return null;
      continue;
    }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
  }
  if (!(t1 - t0 > 10)) return null;
  return [x + ux * t0, y + uy * t0, x + ux * t1, y + uy * t1];
}

/**
 * The organic plan (D-068) of a city, town or village: wards from `organicCore`, their
 * edges the streets (radials to the gates, the ring, lanes round every built ward, a
 * fifth of the core's inner lanes left out so wards merge, never into a dead end), a
 * back lane along the shore
 * or the contour through large suburb wards, then blocks, districts, parcels and buildings
 * as before. Wards left as fields stay natural ground.
 */
function planOrganic(ctx: Context): void {
  const { input, palette } = ctx;
  const tier = input.tier;
  const village = tier === Tier.Village;
  const t = TIER_PLAN[tier] ?? TIER_PLAN[Tier.Village]!;
  const R = meanRadius(ctx);
  const rs = ctx.stream('streets');
  const sp = palette.spacing;
  const ringRadius = t.ring ? Math.min(t.ring[2], Math.max(t.ring[1], t.ring[0] * R)) : 0;
  const roads = input.arterials.map((a) => a.points);
  const bearings = gateBearings(ctx, t.radials, rs.fork('gates'));
  // The square beside a road that runs through the center, not astride it: on the
  // flatter dry side.
  let center: [number, number] = [0, 0];
  let nearest = { d: Infinity, x: 0, y: 0, angle: 0 };
  for (const a of input.arterials) {
    const p = a.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const q = segDist(0, 0, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
      if (q.d < nearest.d)
        nearest = {
          d: q.d,
          x: p[i]! + (p[i + 2]! - p[i]!) * q.t,
          y: p[i + 1]! + (p[i + 3]! - p[i + 1]!) * q.t,
          angle: exact.atan2(p[i + 3]! - p[i + 1]!, p[i + 2]! - p[i]!),
        };
    }
  }
  const clear = t.square + STREET_HALF_WIDTH[StreetKind.Arterial]! + 4;
  if (nearest.d < clear) {
    let best = Infinity;
    for (const side of [1, -1]) {
      const x = nearest.x - exact.sin(nearest.angle) * clear * side;
      const y = nearest.y + exact.cos(nearest.angle) * clear * side;
      const cost = ctx.slope(x, y) + (ctx.water(x, y, t.square) ? 10 : 0) + side * 1e-6;
      if (cost < best) {
        best = cost;
        center = [x, y];
      }
    }
  }
  const core = organicCore(
    {
      extent: (a) => ctx.extent(a),
      ringRadius: Math.min(ringRadius, R * 0.6),
      spacing: [t.spacing[0] * sp, t.spacing[1] * sp],
      square: t.square,
      center,
      roads,
      bearings,
      water: (x, y) => ctx.water(x, y, 2),
      slope: (x, y) => ctx.slope(x, y),
      height: (x, y) => ctx.ground.height(x, y),
      suburbs: t.suburbs,
    },
    rs.fork('core'),
  );
  ctx.coreRadius = core.ringRadius;
  const { wards } = core;
  const built = (s: WardState) =>
    s === WardState.Square || s === WardState.Core || s === WardState.Suburb;
  const stateOf = (i: number) => (i >= 0 ? wards[i]!.state : WardState.Field);
  // The streets.
  const radialKind = village ? StreetKind.Minor : StreetKind.Major;
  const lines: GraphLine[] = input.arterials.map((a) => ({
    kind: StreetKind.Arterial,
    points: a.points,
    extend: false,
  }));
  for (const l of core.radials) lines.push({ kind: radialKind, points: l, extend: true });
  const ring = new Set(core.ring);
  // Corner degrees over the streets laid, so leaving a lane out never makes a dead end.
  const ckey = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const degree = new Map<string, number>();
  const laid: { e: (typeof core.edges)[number]; kind: StreetKind }[] = [];
  core.edges.forEach((e, ei) => {
    if (e.radial) return;
    const wa = wards[e.a]!;
    const wb = e.b >= 0 ? wards[e.b]! : null;
    // The two rows either side of a road meet on the road itself.
    if (wb && wa.road >= 0 && wa.road === wb.road && wa.side !== wb.side) return;
    const sa = wa.state;
    const sb = stateOf(e.b);
    let kind: StreetKind;
    if (ring.has(ei)) kind = village ? StreetKind.Lane : StreetKind.Major;
    else if (built(sa) || built(sb))
      kind =
        sa === WardState.Square || sb === WardState.Square ? StreetKind.Minor : StreetKind.Lane;
    else return;
    laid.push({ e, kind });
    for (const k of [ckey(e.points[0], e.points[1]), ckey(e.points[2], e.points[3])])
      degree.set(k, (degree.get(k) ?? 0) + 1);
  });
  for (const r0 of core.radials)
    for (let i = 0; i + 1 < r0.length; i += 2) {
      const k = ckey(r0[i]!, r0[i + 1]!);
      degree.set(k, (degree.get(k) ?? 0) + (i === 0 || i + 2 >= r0.length ? 1 : 2));
    }
  for (const { e, kind } of laid) {
    // Inside the core some lanes are left out so wards merge, never into a dead end.
    const ka = ckey(e.points[0], e.points[1]);
    const kb = ckey(e.points[2], e.points[3]);
    if (
      kind === StreetKind.Lane &&
      wards[e.a]!.state === WardState.Core &&
      stateOf(e.b) === WardState.Core &&
      degree.get(ka)! >= 3 &&
      degree.get(kb)! >= 3 &&
      rs.nextFloat() < 0.2
    ) {
      degree.set(ka, degree.get(ka)! - 1);
      degree.set(kb, degree.get(kb)! - 1);
      continue;
    }
    lines.push({ kind, points: [...e.points], extend: false });
  }
  // Back lanes along the shore or the contour through large suburb wards.
  const field = new TensorField(
    {
      boundaries: [
        ...input.rivers.map((rv) => ({ points: rv.points, weight: 1.2 })),
        ...input.coasts.map((c) => ({ points: c.points, weight: 1.2 })),
      ],
    },
    ctx.ground,
    { boundaryReach: 200, contourWeight: 6 },
  );
  const s0 = t.spacing[0] * sp;
  for (const w of wards) {
    if (w.state !== WardState.Suburb || polyArea(w.polygon) < 1.6 * s0 * s0) continue;
    const f = field.at(w.x, w.y);
    if (f.strength < 0.5) continue;
    const chord = chordThrough(w.polygon, w.x, w.y, f.angle);
    if (chord) lines.push({ kind: StreetKind.Lane, points: chord, extend: true });
  }
  const graph = buildGraph(lines, 8);
  ctx.addStreets(graph.edges);
  // The wall on the ring of a city or a larger town (WP-2.39), before anything is built.
  if (!village && core.ring.length && isWalled(tier, input.population)) {
    const half = (WALL_TIER[tier] ?? WALL_TIER[Tier.Town]!).thickness / 2;
    ctx.wall = planWall(
      {
        core,
        tier,
        style: input.style,
        ways: [
          ...core.radials.map((points) => ({ points, road: false })),
          ...input.arterials.map((a) => ({ points: a.points, road: true })),
        ],
        lanes: ctx.streets.filter((st) => st.kind >= StreetKind.Minor).map((st) => st.points),
        water: (x, y) => ctx.water(x, y, half + 1),
        slope: (x, y) => ctx.slope(x, y),
      },
      ctx.stream('walls'),
    );
    if (ctx.wall) ctx.wallIndex = new WallIndex(ctx.wall);
  }
  // Blocks: the faces of built wards; faces in fields are natural ground.
  const { polygons, dropped } = blocksFromFaces(faces(graph));
  ctx.dropped = dropped;
  const contexts: BlockContext[] = [];
  const kept: Poly[] = [];
  const radialSet = new LineSet(
    core.radials.map((points) => ({ points })),
    150,
  );
  for (const poly of polygons) {
    const [cx, cy] = polyCentroid(poly);
    if (ctx.water(cx, cy, 0) || ctx.share(cx, cy) > 1.1) {
      ctx.dropped++;
      continue;
    }
    // The ward: a vote of the centroid and the corners drawn a third of the way in.
    const votes = new Map<WardState, number>();
    const vote = (x: number, y: number) => {
      const s = wards[wardAt(core, x, y)]!.state;
      votes.set(s, (votes.get(s) ?? 0) + 1);
    };
    vote(cx, cy);
    vote(cx, cy);
    for (let i = 0; i < poly.length; i += 2)
      vote(cx + (poly[i]! - cx) * 0.66, cy + (poly[i + 1]! - cy) * 0.66);
    let ward: WardState = WardState.Field;
    let most = -1;
    for (const [s, n] of votes)
      if (n > most || (n === most && built(s))) {
        most = n;
        ward = s as WardState;
      }
    if (!built(ward)) continue;
    let slope = ctx.slope(cx, cy);
    for (let i = 0; i < poly.length; i += 2)
      slope = Math.max(slope, ctx.slope(poly[i]!, poly[i + 1]!));
    kept.push(poly);
    contexts.push({
      cx,
      cy,
      share: ctx.share(cx, cy),
      water: ctx.distTo(ctx.lineSets.water, cx, cy),
      shore: input.port ? edgeDistance(ctx, ctx.lineSets.shore, poly) : 2000,
      center: exact.hypot(cx, cy),
      arterial: ctx.distTo(ctx.lineSets.arterials, cx, cy),
      slope,
      area: polyArea(poly),
      ward,
      beyondRing: exact.hypot(cx, cy) - core.ringRadius,
      radial: Math.min(2000, radialSet.nearest(cx, cy, 2000).d),
    });
  }
  const rd = ctx.stream('districts');
  const districts = assignDistricts(contexts, tier, input.style, input.port, rd);
  const rp = ctx.stream('parcels');
  const rb = ctx.stream('buildings');
  const green = village && rs.nextFloat() < palette.green;
  let squareAt: [number, number] | null = null;
  const [pw, pd] = VILLAGE_PLOT[input.style] ?? VILLAGE_PLOT[0]!;
  kept.forEach((poly, bi) => {
    const c = contexts[bi]!;
    const district = districts[bi]!;
    let ground = districtGround(district, rd);
    if (c.ward === WardState.Square) {
      ground = green ? Ground.Park : Ground.Square;
      if (!squareAt || exact.hypot(c.cx, c.cy) < exact.hypot(...squareAt)) squareAt = [c.cx, c.cy];
    }
    ctx.blocks.push({
      polygon: poly,
      district,
      ground,
      area: polyArea(poly),
      height: 0,
      slope: c.slope,
    });
    if (district === District.Civic) {
      ctx.parcels.push({ polygon: poly, block: bi, frontage: longestEdge(poly) });
      return;
    }
    // Villages: plots with a house at the front and, on farms, a barn behind.
    if (village && district === District.Detached) {
      for (const p of subdivideBlock(poly, pw * pd * 0.6, pw * 0.5, rp)) {
        const pi = ctx.parcels.length;
        ctx.parcels.push({ polygon: p.polygon, block: bi, frontage: p.frontage });
        const plot = { polygon: p.polygon, frontage: p.frontage, street: 0 };
        for (const b of plotBuildings(
          plot,
          input.style,
          palette,
          rb.nextFloat() < palette.farms,
          rb,
        ))
          ctx.addBuilding(b, pi, bi);
      }
      return;
    }
    const rule = DISTRICT_RULES[district]!;
    const target = rule.parcelArea * (STYLE_PARCEL[input.style] ?? 1);
    for (const p of subdivideBlock(poly, target, rule.frontage, rp)) {
      const pi = ctx.parcels.length;
      ctx.parcels.push({ polygon: p.polygon, block: bi, frontage: p.frontage });
      const b = parcelBuilding(p.polygon, p.frontage, district, input.style, palette, c.share, rb);
      if (b) ctx.addBuilding(b, pi, bi);
    }
  });
  // A square or green the streets left too small for a block keeps its ward, drawn in.
  if (!squareAt) {
    const w0 = wards[0]!;
    const poly = w0.polygon.map(
      (v, k) => (k % 2 ? w0.y : w0.x) + (v - (k % 2 ? w0.y : w0.x)) * 0.6,
    );
    if (poly.length >= 6 && !ctx.water(w0.x, w0.y, 4)) {
      ctx.blocks.push({
        polygon: poly,
        district: District.Civic,
        ground: green ? Ground.Park : Ground.Square,
        area: polyArea(poly),
        height: 0,
        slope: ctx.slope(w0.x, w0.y),
      });
      squareAt = [w0.x, w0.y];
    }
  }
  if (village) addVillageLandmarks(ctx, squareAt);
  else addTownLandmarks(ctx, squareAt);
  finishBlocks(ctx);
}

/** Distance (m) from a block's edge, at its corners and halfway between them, to the lines. */
function edgeDistance(ctx: Context, lines: LineSet, p: Poly): number {
  let d = Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    d = Math.min(
      d,
      ctx.distTo(lines, p[i]!, p[i + 1]!),
      ctx.distTo(lines, (p[i]! + p[j]!) / 2, (p[i + 1]! + p[j + 1]!) / 2),
    );
  }
  return d;
}

function longestEdge(p: Poly): [number, number, number, number] {
  const n = p.length / 2;
  let best = -1;
  let e: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const l = exact.hypot(p[j * 2]! - p[i * 2]!, p[j * 2 + 1]! - p[i * 2 + 1]!);
    if (l > best) {
      best = l;
      e = [p[i * 2]!, p[i * 2 + 1]!, p[j * 2]!, p[j * 2 + 1]!];
    }
  }
  return e;
}

/** Mean building height per block, for the far prisms. */
function finishBlocks(ctx: Context): void {
  const sum = new Float64Array(ctx.blocks.length);
  const area = new Float64Array(ctx.blocks.length);
  for (const b of ctx.buildings) {
    if (b.block < 0) continue;
    const a = 4 * b.halfLength * b.halfWidth;
    sum[b.block]! += (b.height + b.roofHeight * 0.5) * a;
    area[b.block]! += a;
  }
  ctx.blocks.forEach((bl, i) => (bl.height = area[i]! > 0 ? sum[i]! / area[i]! : 0));
}

/** Replaces the building on the parcel nearest (x, y) in `districts` with a landmark building. */
function landmarkOnParcel(
  ctx: Context,
  x: number,
  y: number,
  districts: District[],
  kind: LandmarkKind,
  size: [number, number, number],
  r: Rng,
  taken: Set<number>,
): number {
  let best = -1;
  let bestD = Infinity;
  ctx.parcels.forEach((p, i) => {
    if (taken.has(i)) return;
    const bl = ctx.blocks[p.block]!;
    if (!districts.includes(bl.district) || bl.ground === Ground.Square) return;
    const [cx, cy] = polyCentroid(p.polygon);
    const d = exact.hypot(cx - x, cy - y);
    if (d < bestD && polyArea(p.polygon) > size[0] * size[1] * 1.2) {
      bestD = d;
      best = i;
    }
  });
  if (best < 0) return -1;
  taken.add(best);
  const p = ctx.parcels[best]!;
  const [ax, ay, bx, by] = p.frontage;
  const angle = exact.atan2(by - ay, bx - ax);
  const [cx, cy] = polyCentroid(p.polygon);
  let hl = size[0] / 2;
  let hw = size[1] / 2;
  for (let k = 0; k < 6 && !boxInside(p.polygon, cx, cy, angle, hl, hw); k++) {
    hl *= 0.85;
    hw *= 0.85;
  }
  if (!boxInside(p.polygon, cx, cy, angle, hl, hw)) return -1;
  // The parcel's own building gives way.
  // (Marked, not spliced: indices that landmarks and targets hold stay valid until compaction.)
  ctx.buildings.forEach((b, i) => b.parcel === best && ctx.removed.add(i));
  const li = ctx.addLandmark(
    { kind, x: cx, y: cy, size: Math.max(hl, hw), height: size[2], building: -1 },
    r,
  );
  const bi = ctx.addBuilding(
    {
      kind: BuildingKind.Landmark,
      x: cx,
      y: cy,
      angle,
      halfLength: hl,
      halfWidth: hw,
      height: size[2],
      floors: Math.max(1, Math.round(size[2] / 4)),
      roof: kind === LandmarkKind.Hall ? Roof.Hip : Roof.Gable,
      roofHeight: hw * 0.9,
      wall: kind === LandmarkKind.Hall ? 0xe4ddd0 : 0xd8d0c0,
      roofColor: kind === LandmarkKind.Hall ? 0x6e7275 : 0x5e5e62,
      extras: 0,
    },
    best,
    p.block,
    li,
  );
  ctx.landmarks[li]!.building = bi;
  return li;
}

/** The highest dry point on a lattice within the shares given, off the streets and buildings. */
function highPoint(ctx: Context, lo: number, hi: number, step: number): [number, number] | null {
  const R = meanRadius(ctx);
  const built = new SpatialHash<number>(60);
  ctx.buildings.forEach((b, i) => built.add(b.x, b.y, i));
  let best: [number, number] | null = null;
  let bh = -Infinity;
  for (let y = -R; y <= R; y += step) {
    for (let x = -R; x <= R; x += step) {
      const s = ctx.share(x, y);
      if (s < lo || s > hi || ctx.water(x, y, 10)) continue;
      const h = ctx.ground.height(x, y);
      if (h <= bh) continue;
      if (ctx.streetClearance(x, y) < 12) continue;
      const b = ctx.buildings;
      if (
        built.near(
          x,
          y,
          60,
          (i) =>
            exact.hypot(b[i]!.x - x, b[i]!.y - y) <
            Math.max(b[i]!.halfLength, b[i]!.halfWidth) + 10,
        )
      )
        continue;
      bh = h;
      best = [x, y];
    }
  }
  return best;
}

/**
 * The nearest spot to (x, y) within `reach` m where a standalone structure of radius
 * `size` fits: dry, under 25% slope, off the streets and buildings; or null.
 */
function freeSpot(
  ctx: Context,
  x: number,
  y: number,
  size: number,
  reach: number,
  step = 5,
): [number, number] | null {
  const built = new SpatialHash<number>(40);
  const b = ctx.buildings;
  b.forEach((q, i) => !ctx.removed.has(i) && built.add(q.x, q.y, i));
  const spots: [number, number, number][] = [];
  for (let j = -reach; j <= reach; j += step)
    for (let i = -reach; i <= reach; i += step) {
      const d = exact.hypot(i, j);
      if (d <= reach) spots.push([d, x + i, y + j]);
    }
  spots.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  for (const [, px, py] of spots) {
    if (ctx.water(px, py, size + 2) || ctx.slope(px, py) > 0.25) continue;
    if (ctx.streetClearance(px, py) < size + 1.5) continue;
    if (ctx.wallIndex && ctx.wallIndex.clearance(px, py, size + 10) < size + 3) continue;
    if (
      built.near(
        px,
        py,
        size + 40,
        (i) =>
          !ctx.removed.has(i) &&
          exact.hypot(b[i]!.x - px, b[i]!.y - py) <
            size + exact.hypot(b[i]!.halfLength, b[i]!.halfWidth) + 1.5,
      )
    )
      continue;
    if (
      ctx.landmarks.some(
        (l) => l.building < 0 && exact.hypot(l.x - px, l.y - py) < l.size + size + 2,
      )
    )
      continue;
    return [px, py];
  }
  return null;
}

/** A place's footprint: a box round (x, y). */
function placeBox(x: number, y: number, hl: number, hw: number, angle = 0): Poly {
  return boxCorners(x, y, angle, hl, hw);
}

/** A standalone landmark at a free spot near (x, y), and its place if one is given. */
function standalone(
  ctx: Context,
  kind: LandmarkKind,
  x: number,
  y: number,
  size: number,
  height: number,
  reach: number,
  r: Rng,
  place?: PlaceKind,
): number {
  const at = freeSpot(ctx, x, y, size, reach);
  if (!at) return -1;
  const li = ctx.addLandmark({ kind, x: at[0], y: at[1], size, height, building: -1 }, r);
  if (place !== undefined)
    ctx.places.push({
      kind: place,
      x: at[0],
      y: at[1],
      footprint: placeBox(at[0], at[1], size + 8, size + 8),
      name:
        place === PlaceKind.Mill
          ? ctx.landmarks[li]!.name
          : placeName(place, ctx.input.name, ctx.input.flavor, r),
    });
  return li;
}

/** A mill by water where a river runs through the extent (a watermill), else a windmill on high ground. */
function addMill(ctx: Context, lo: number, hi: number, r: Rng): void {
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (const rv of ctx.input.rivers) {
    const p = rv.points;
    for (let i = 0; i + 1 < p.length; i += 2) {
      const s = ctx.share(p[i]!, p[i + 1]!);
      if (s < lo || s > hi) continue;
      const d = exact.hypot(p[i]!, p[i + 1]!);
      if (d < bd) {
        bd = d;
        best = [p[i]!, p[i + 1]!];
      }
    }
  }
  if (best) {
    // A watermill: a mill house on the bank (its wheel is the kit's).
    const at = freeSpot(ctx, best[0], best[1], 9, 60);
    if (at) {
      const angle = exact.atan2(best[1] - at[1], best[0] - at[0]) + Math.PI / 2;
      const bi = ctx.blocks.length;
      const yard = boxCorners(at[0], at[1], angle, 12, 9);
      ctx.blocks.push({
        polygon: yard,
        district: District.Crafts,
        ground: Ground.Yard,
        area: polyArea(yard),
        height: 0,
        slope: ctx.slope(at[0], at[1]),
      });
      const pi = ctx.parcels.length;
      ctx.parcels.push({
        polygon: yard,
        block: bi,
        frontage: [yard[0]!, yard[1]!, yard[2]!, yard[3]!],
      });
      const b = ctx.addBuilding(
        {
          kind: BuildingKind.Workshop,
          x: at[0],
          y: at[1],
          angle,
          halfLength: 7,
          halfWidth: 5,
          height: 6.5,
          floors: 2,
          roof: Roof.Gable,
          roofHeight: 5 * ctx.palette.pitch,
          wall: ctx.palette.walls[0]!,
          roofColor: ctx.palette.roofs[0]!,
          extras: 0,
        },
        pi,
        bi,
      );
      if (b >= 0) {
        ctx.places.push({
          kind: PlaceKind.Mill,
          x: at[0],
          y: at[1],
          footprint: yard,
          name: placeName(PlaceKind.Mill, ctx.input.name, ctx.input.flavor, r),
          buildings: [b],
        });
        return;
      }
    }
  }
  const p = highPoint(ctx, lo, hi, 40);
  if (p) standalone(ctx, LandmarkKind.Windmill, p[0], p[1], 5, 16, 40, r, PlaceKind.Mill);
}

function addTownLandmarks(ctx: Context, square: [number, number] | null): void {
  const { input } = ctx;
  const city = input.tier === Tier.City;
  const r = ctx.stream('landmarks');
  const taken = new Set<number>();
  const at = square ?? [0, 0];
  const central = [District.OldCore, District.Terraced, District.Detached];
  landmarkOnParcel(
    ctx,
    at[0],
    at[1],
    central,
    city ? LandmarkKind.GreatTemple : LandmarkKind.Temple,
    city ? [52, 24, 22] : [32, 15, 16],
    r,
    taken,
  );
  landmarkOnParcel(
    ctx,
    at[0],
    at[1],
    central,
    LandmarkKind.Hall,
    city ? [34, 20, 14] : [24, 14, 11],
    r,
    taken,
  );
  // On the square: a city's monument, a town's market stalls, and a well.
  if (square) {
    if (city) standalone(ctx, LandmarkKind.Monument, at[0], at[1], 3, 12, 30, r);
    else standalone(ctx, LandmarkKind.Market, at[0], at[1], 7, 4.5, 30, r, PlaceKind.Market);
    standalone(ctx, LandmarkKind.Well, at[0], at[1], 1.8, 3.5, 40, r);
  }
  // A keep on the core's high ground (every city, a town where the core rises).
  const ring = ctx.coreRadius;
  const R = meanRadius(ctx);
  const keepAt = highPoint(ctx, 0.05, Math.max(0.2, ring / Math.max(1, R)), city ? 50 : 30);
  if (keepAt) {
    const rise = ctx.ground.height(keepAt[0], keepAt[1]) - ctx.ground.height(at[0], at[1]);
    if (city || rise > 8 || r.nextFloat() < 0.3)
      standalone(
        ctx,
        LandmarkKind.Keep,
        keepAt[0],
        keepAt[1],
        city ? 11 : 8,
        city ? 26 : 19,
        40,
        r,
      );
  }
  // A watchtower on the high ground toward the edge.
  const tower = highPoint(ctx, 0.35, 1, city ? 150 : 80);
  if (tower) standalone(ctx, LandmarkKind.Tower, tower[0], tower[1], 4, city ? 24 : 18, 40, r);
  // Mills at the edge: two in a city, one in a town.
  for (let k = 0; k < (city ? 2 : 1); k++) addMill(ctx, 0.7, 1.15, r);
  // An arena in a city's largest civic block.
  if (city) {
    let best = -1;
    ctx.blocks.forEach((b, i) => {
      if (b.district !== District.Civic || b.ground === Ground.Square || b.area < 9_000) return;
      if (best < 0 || b.area > ctx.blocks[best]!.area) best = i;
    });
    if (best >= 0) {
      const b = ctx.blocks[best]!;
      const box = minAreaBox(b.polygon);
      const angle = exact.atan2(box.uy, box.ux);
      const hl = Math.min(55, box.hu - 8);
      const hw = Math.min(38, box.hv - 8);
      if (
        hl > 22 &&
        hw > 16 &&
        boxInside(b.polygon, box.cx, box.cy, angle, hl, hw) &&
        (!ctx.wallIndex || ctx.wallIndex.clear(box.cx, box.cy, angle, hl, hw))
      ) {
        b.ground = Ground.Green;
        const li = ctx.addLandmark(
          { kind: LandmarkKind.Arena, x: box.cx, y: box.cy, size: hl, height: 11, building: -1 },
          r,
        );
        // The arena's oval: its long axis and half width, kept with the landmark.
        ctx.landmarks[li]!.angle = angle;
        ctx.landmarks[li]!.width = hw;
      }
    }
  }
  // Crafts: a forge in the first crafts block, a kiln beside the largest workshop of some.
  const byBlock = new Map<number, number[]>();
  ctx.buildings.forEach((b, i) => {
    if (ctx.removed.has(i)) return;
    let l = byBlock.get(b.block);
    if (!l) byBlock.set(b.block, (l = []));
    l.push(i);
  });
  let forges = 0;
  let kilns = 0;
  let port = false;
  let warehouses = false;
  ctx.blocks.forEach((b, bi) => {
    const own = (byBlock.get(bi) ?? []).sort(
      (p, q) =>
        ctx.buildings[q]!.halfLength * ctx.buildings[q]!.halfWidth -
          ctx.buildings[p]!.halfLength * ctx.buildings[p]!.halfWidth || p - q,
    );
    const [cx, cy] = polyCentroid(b.polygon);
    if (b.district === District.Crafts && own.length) {
      const big = ctx.buildings[own[0]!]!;
      if (forges < (city ? 4 : 1)) {
        forges++;
        ctx.places.push({
          kind: PlaceKind.Forge,
          x: big.x,
          y: big.y,
          footprint: boxCorners(big.x, big.y, big.angle, big.halfLength + 4, big.halfWidth + 4),
          name: placeName(PlaceKind.Forge, input.name, input.flavor, r),
          buildings: [own[0]!],
        });
      }
      if (kilns < (city ? 3 : 1) && r.nextFloat() < 0.7) {
        const li = standalone(ctx, LandmarkKind.Kiln, big.x, big.y, 3.5, 10, 50, r);
        if (li >= 0) {
          kilns++;
          const l = ctx.landmarks[li]!;
          ctx.places.push({
            kind: PlaceKind.Kiln,
            x: l.x,
            y: l.y,
            footprint: b.polygon,
            name: placeName(PlaceKind.Kiln, input.name, input.flavor, r),
            buildings: own.slice(0, 2),
          });
        }
      }
    } else if (b.district === District.Waterfront) {
      if (!port) {
        port = true;
        ctx.places.push({
          kind: PlaceKind.Port,
          x: cx,
          y: cy,
          footprint: b.polygon,
          name: placeName(PlaceKind.Port, input.name, input.flavor, r),
        });
      } else if (!warehouses && own.length) {
        warehouses = true;
        ctx.places.push({
          kind: PlaceKind.Warehouse,
          x: cx,
          y: cy,
          footprint: b.polygon,
          name: placeName(PlaceKind.Warehouse, input.name, input.flavor, r),
          buildings: own.slice(0, 4),
        });
      }
      // A treadwheel crane on the quay, toward the water.
      if (own.length) {
        const q = ctx.buildings[own[0]!]!;
        const c = boxCorners(q.x, q.y, q.angle, q.halfLength, q.halfWidth + 6);
        const x = (c[0]! + c[2]!) / 2;
        const y = (c[1]! + c[3]!) / 2;
        if (pointInPoly(x, y, b.polygon))
          ctx.addLandmark({ kind: LandmarkKind.Crane, x, y, size: 4, height: 12, building: -1 }, r);
      }
    }
  });
  addQuarry(ctx, r);
}

/** A quarry on the steepest dry ground just beyond the extent, where it is steep enough. */
function addQuarry(ctx: Context, r: Rng): void {
  let best: [number, number, number] | null = null;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI;
    for (const f of [1.05, 1.25, 1.45]) {
      const d = ctx.extent(a) * f;
      const x = d * exact.cos(a);
      const y = d * exact.sin(a);
      const s = ctx.slope(x, y);
      if (s < 0.25 || ctx.water(x, y, 30)) continue;
      if (!best || s > best[2]) best = [x, y, s];
    }
  }
  if (!best) return;
  const [x, y] = best;
  const [gx, gy] = ctx.ground.gradient(x, y);
  const angle = exact.atan2(gy, gx) + Math.PI / 2;
  const yard = boxCorners(x, y, angle, 40, 25);
  const bi = ctx.blocks.length;
  ctx.blocks.push({
    polygon: yard,
    district: District.Crafts,
    ground: Ground.Gravel,
    area: polyArea(yard),
    height: 0,
    slope: best[2],
  });
  ctx.places.push({
    kind: PlaceKind.Quarry,
    x,
    y,
    footprint: yard,
    name: placeName(PlaceKind.Quarry, ctx.input.name, ctx.input.flavor, r),
  });
  void bi;
}

/**
 * A hamlet (D-142, WP-2.4c): 3 to 10 plots within about 100 m, round a green or along the
 * arms of a crossroads, each with a house at its front and, on farms, a barn behind; a
 * lane out along each road or track that leaves it. One block of gardens round the
 * plots, and the green its own.
 */
function planHamlet(ctx: Context): void {
  const { input, palette } = ctx;
  const r = ctx.stream('streets');
  const rb = ctx.stream('buildings');
  const R = Math.max(40, meanRadius(ctx));
  const want = Math.max(3, Math.min(10, Math.round(input.population / 10) + 2));
  // The main way: a road, else a track, else along the contour.
  let way: number;
  const road = input.arterials.find((a) => a.points.length >= 4);
  if (road) {
    const p = road.points;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const q = segDist(0, 0, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!);
      if (q.d < bd) {
        bd = q.d;
        best = exact.atan2(p[i + 3]! - p[i + 1]!, p[i + 2]! - p[i]!);
      }
    }
    way = best;
  } else if (input.ways && input.ways.length) way = input.ways[0]!;
  else {
    const [gx, gy] = ctx.ground.gradient(0, 0);
    way = exact.hypot(gx, gy) > 0.02 ? exact.atan2(gy, gx) + Math.PI / 2 : r.nextFloat() * Math.PI;
  }
  const green = r.nextFloat() < palette.green;
  const [pw, pd] = VILLAGE_PLOT[input.style] ?? VILLAGE_PLOT[0]!;
  const w = Math.min(pw, 24);
  const d = Math.min(pd, 34);
  const streets: { kind: number; points: number[] }[] = [];
  const plots: { x: number; y: number; angle: number }[] = [];
  let greenPoly: Poly | null = null;
  // Lanes out to the edge along the ways that leave it.
  const arms: number[] = [way, way + Math.PI];
  for (const a of input.ways ?? [])
    if (arms.every((b) => lineAngleDiff(a, b) > 0.6 || exact.cos(a - b) < 0)) arms.push(a);
  if (green) {
    const g = 12 + r.nextFloat() * 8;
    greenPoly = [];
    const ring: number[] = [];
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * 2 * Math.PI;
      ring.push((g + 3) * exact.cos(a), (g + 3) * exact.sin(a));
      if (k < 10) greenPoly.push(g * exact.cos(a), g * exact.sin(a));
    }
    streets.push({ kind: StreetKind.Lane, points: ring });
    for (const a of arms)
      streets.push({
        kind: StreetKind.Lane,
        points: [
          (g + 3) * exact.cos(a),
          (g + 3) * exact.sin(a),
          R * exact.cos(a),
          R * exact.sin(a),
        ],
      });
    // Plots round the green, fronting it.
    const a0 = r.nextFloat() * 2 * Math.PI;
    const n = 12;
    const off = g + 3 + STREET_HALF_WIDTH[StreetKind.Lane]! + 2 + d / 2;
    for (let k = 0; k < n; k++) {
      const a = a0 + ((k + (r.nextFloat() - 0.5) * 0.4) / n) * 2 * Math.PI;
      plots.push({ x: off * exact.cos(a), y: off * exact.sin(a), angle: a - Math.PI / 2 });
    }
    // More along the lanes out, where the ring is full.
    for (let j = 0; j < 3; j++)
      for (const a of arms)
        for (const side of [1, -1]) {
          const along = g + 3 + d + w / 2 + j * (w + 2);
          const o = STREET_HALF_WIDTH[StreetKind.Lane]! + 2 + d / 2;
          plots.push({
            x: along * exact.cos(a) - side * o * exact.sin(a),
            y: along * exact.sin(a) + side * o * exact.cos(a),
            angle: side > 0 ? a + Math.PI : a,
          });
        }
  } else {
    // A crossroads: the way and a lane across it.
    const across = way + Math.PI / 2 + (r.nextFloat() - 0.5) * 1.2;
    arms.push(across, across + Math.PI);
    for (const a of arms)
      streets.push({ kind: StreetKind.Lane, points: [0, 0, R * exact.cos(a), R * exact.sin(a)] });
    // Plots along the arms, both sides, nearest the crossing first.
    for (let j = 0; plots.length < Math.max(want * 3, 16) && j < 4; j++)
      for (const a of arms)
        for (const side of [1, -1]) {
          const along = 12 + w / 2 + j * (w + 2);
          const off = STREET_HALF_WIDTH[StreetKind.Lane]! + 2 + d / 2;
          plots.push({
            x: along * exact.cos(a) - side * off * exact.sin(a),
            y: along * exact.sin(a) + side * off * exact.cos(a),
            angle: side > 0 ? a + Math.PI : a,
          });
        }
  }
  ctx.addStreets(streets);
  // One block of gardens round the plots (filled in below), and the green.
  const bi = ctx.blocks.length;
  ctx.blocks.push({
    polygon: [],
    district: District.Detached,
    ground: Ground.Garden,
    area: 0,
    height: 0,
    slope: ctx.slope(0, 0),
  });
  const placed: [number, number, number, number, number][] = [];
  const order = plots
    .map((p, k) => ({ p, k, u: r.nextFloat() }))
    .sort((a, b) => exact.hypot(a.p.x, a.p.y) - exact.hypot(b.p.x, b.p.y) + (a.u - b.u) * 8);
  // Street pieces with their half-widths, to keep plots off them.
  const pieces: number[][] = [];
  for (const st of ctx.streets)
    for (let i = 0; i + 3 < st.points.length; i += 2)
      pieces.push([
        st.points[i]!,
        st.points[i + 1]!,
        st.points[i + 2]!,
        st.points[i + 3]!,
        STREET_HALF_WIDTH[st.kind]! + 0.5,
      ]);
  const offStreets = (poly: Poly) =>
    pieces.every(([ax, ay, bx, by, hw]) => {
      if (pointInPoly(ax!, ay!, poly) || pointInPoly(bx!, by!, poly)) return false;
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const px = poly[i * 2]!;
        const py = poly[i * 2 + 1]!;
        if (segIntersect(ax!, ay!, bx!, by!, px, py, poly[j * 2]!, poly[j * 2 + 1]!)) return false;
        if (segDist(px, py, ax!, ay!, bx!, by!).d < hw!) return false;
      }
      return true;
    });
  let built = 0;
  for (const { p } of order) {
    if ((placed.length >= want && built >= 3) || built >= 9) break;
    const box: [number, number, number, number, number] = [p.x, p.y, p.angle, w / 2 - 0.5, d / 2];
    const poly = boxCorners(p.x, p.y, p.angle, box[3], box[4]);
    let ok = true;
    for (let i = 0; i < 4 && ok; i++) {
      const x = poly[i * 2]!;
      const y = poly[i * 2 + 1]!;
      ok = !ctx.water(x, y, 2) && ctx.slope(x, y) < 0.35;
    }
    if (!ok || !offStreets(poly) || placed.some((q) => boxesOverlap(q, box))) continue;
    placed.push(box);
    // The frontage: the plot's edge toward its lane (local −v side), run so the plot lies on its left.
    const c = exact.cos(p.angle);
    const s = exact.sin(p.angle);
    const fx = p.x + s * (d / 2);
    const fy = p.y - c * (d / 2);
    const hw = w / 2 - 0.5;
    const frontage: [number, number, number, number] = [
      fx - c * hw,
      fy - s * hw,
      fx + c * hw,
      fy + s * hw,
    ];
    const pi = ctx.parcels.length;
    ctx.parcels.push({ polygon: poly, block: bi, frontage });
    const plot = { polygon: poly, frontage, street: 0 };
    for (const b of plotBuildings(
      plot,
      input.style,
      palette,
      rb.nextFloat() < Math.max(0.5, palette.farms),
      rb,
    ))
      if (ctx.addBuilding(b, pi, bi) >= 0) built++;
  }
  const pts: number[] = [];
  for (const p of ctx.parcels) pts.push(...p.polygon);
  if (pts.length >= 6) {
    const box = minAreaBox(pts);
    const poly = boxCorners(box.cx, box.cy, exact.atan2(box.uy, box.ux), box.hu, box.hv);
    const bl = ctx.blocks[bi]!;
    bl.polygon = poly;
    bl.area = polyArea(poly);
  } else ctx.blocks.pop();
  // A well on the green or by the crossing, in most hamlets.
  const rl = ctx.stream('landmarks');
  if (rl.nextFloat() < 0.7) standalone(ctx, LandmarkKind.Well, 0, 0, 1.4, 3, 30, rl);
  if (greenPoly)
    ctx.blocks.push({
      polygon: greenPoly,
      district: District.Civic,
      ground: Ground.Park,
      area: polyArea(greenPoly),
      height: 0,
      slope: ctx.slope(0, 0),
    });
  finishBlocks(ctx);
}

/** A village's temple by its square or green, a well on it, and a mill at the edge. */
function addVillageLandmarks(ctx: Context, square: [number, number] | null): void {
  const r = ctx.stream('landmarks');
  const at = square ?? [0, 0];
  if (ctx.input.style !== Style.Arid || r.nextFloat() < 0.5)
    landmarkOnParcel(
      ctx,
      at[0],
      at[1],
      [District.Detached, District.Terraced],
      LandmarkKind.Temple,
      [24, 11, 12],
      r,
      new Set(),
    );
  standalone(ctx, LandmarkKind.Well, at[0], at[1], 1.6, 3.2, 40, r);
  if (r.nextFloat() < 0.6) addMill(ctx, 0.5, 1.2, r);
  // The smithy: the house nearest the square becomes a workshop with its chimney.
  let best = -1;
  let bd = Infinity;
  ctx.buildings.forEach((b, i) => {
    if (b.landmark >= 0 || ctx.removed.has(i) || b.kind === BuildingKind.Barn) return;
    const d = exact.hypot(b.x - at[0], b.y - at[1]);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  if (best >= 0) {
    const b = ctx.buildings[best]!;
    b.kind = BuildingKind.Workshop;
    b.extras |= Extra.Chimney;
    ctx.places.push({
      kind: PlaceKind.Forge,
      x: b.x,
      y: b.y,
      footprint: boxCorners(b.x, b.y, b.angle, b.halfLength + 3, b.halfWidth + 3),
      name: placeName(PlaceKind.Forge, ctx.input.name, ctx.input.flavor, r),
      buildings: [best],
    });
  }
}

/** Farmsteads on the farmland round a village or town, at field corners. */
function addFarmsteads(ctx: Context): void {
  const { input, palette, frame } = ctx;
  const R = meanRadius(ctx);
  const r = ctx.stream('farmsteads');
  const n =
    input.tier === Tier.Town
      ? 3 + Math.floor(r.nextFloat() * 5)
      : 2 + Math.floor(r.nextFloat() * 4);
  const Rp = frame.radius;
  const toSea = (x: number, y: number): [number, number, number] => {
    const d = frame.toSphere(x, y);
    return [d[0] * Rp, d[1] * Rp, d[2] * Rp];
  };
  const placed: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const a = r.nextFloat() * 2 * Math.PI;
    const dist = R * (1.25 + r.nextFloat()) + 150;
    const x0 = dist * exact.cos(a);
    const y0 = dist * exact.sin(a);
    const corner = fieldCorner(x0, y0, 120, toSea, ctx.opts.fieldSeed!);
    if (!corner) continue;
    const { x, y } = corner;
    if (ctx.water(x, y, 40) || ctx.slope(x, y) > 0.2) continue;
    if (placed.some(([px, py]) => exact.hypot(px - x, py - y) < 300)) continue;
    if (ctx.streetClearance(x, y) < 35) continue;
    placed.push([x, y]);
    // The yard is its own block and parcel.
    const bi = ctx.blocks.length;
    const yard = boxCorners(x, y, corner.angle, 30, 34);
    ctx.blocks.push({
      polygon: yard,
      district: District.Detached,
      ground: Ground.Gravel,
      area: polyArea(yard),
      height: 0,
      slope: ctx.slope(x, y),
    });
    const pi = ctx.parcels.length;
    ctx.parcels.push({
      polygon: yard,
      block: bi,
      frontage: [yard[0]!, yard[1]!, yard[2]!, yard[3]!],
    });
    for (const b of farmstead(x, y, corner.angle, palette, input.style, r))
      ctx.addBuilding(b, pi, bi);
  }
}

/**
 * Drops the buildings marked removed and renumbers what refers to buildings: landmarks
 * and targets.
 */
function compact(ctx: Context): void {
  if (ctx.removed.size === 0) return;
  const map = new Int32Array(ctx.buildings.length).fill(-1);
  const kept: Building[] = [];
  ctx.buildings.forEach((b, i) => {
    if (ctx.removed.has(i)) return;
    map[i] = kept.length;
    kept.push(b);
  });
  ctx.buildings.length = 0;
  ctx.buildings.push(...kept);
  for (const l of ctx.landmarks) if (l.building >= 0) l.building = map[l.building]!;
  for (const t of ctx.places)
    if (t.buildings) t.buildings = t.buildings.map((b) => map[b]!).filter((b) => b >= 0);
  ctx.removed.clear();
}

/** What each site kind wants: preferred districts, its place kind, the size of a compound (m). */
const SITE_RULES: Record<
  SiteAnchor['kind'],
  { districts: District[]; target: PlaceKind; size: [number, number]; ground: Ground }
> = {
  mill: {
    districts: [District.Crafts],
    target: PlaceKind.Mill,
    size: [70, 50],
    ground: Ground.Yard,
  },
  forge: {
    districts: [District.Crafts],
    target: PlaceKind.Forge,
    size: [50, 40],
    ground: Ground.Yard,
  },
  kiln: {
    districts: [District.Crafts],
    target: PlaceKind.Kiln,
    size: [70, 50],
    ground: Ground.Yard,
  },
  quarry: {
    districts: [District.Crafts],
    target: PlaceKind.Quarry,
    size: [110, 70],
    ground: Ground.Gravel,
  },
  market: {
    districts: [District.Civic],
    target: PlaceKind.Market,
    size: [70, 60],
    ground: Ground.Square,
  },
  warehouse: {
    districts: [District.Waterfront, District.Crafts],
    target: PlaceKind.Warehouse,
    size: [80, 50],
    ground: Ground.Paving,
  },
};

/**
 * Realizes the caller's sites: each takes an unused block of its preferred
 * district (the nearest to a road for markets and warehouses, the largest
 * otherwise), else a compound of its own just outside the extent along a road, and is
 * filled with its kind's structures (`fillSite`). Each becomes a place carrying the
 * site's id and its buildings, in place of any place the plan had made of that block.
 */
function placeAnchors(ctx: Context): void {
  const anchors = ctx.input.anchors ?? [];
  if (anchors.length === 0) return;
  const r = ctx.stream('sites');
  const used = new Set<number>();
  for (const a of anchors) {
    const rule = SITE_RULES[a.kind];
    let best = -1;
    let score = Infinity;
    for (const d of rule.districts) {
      ctx.blocks.forEach((b, i) => {
        if (used.has(i) || b.district !== d || b.area < 2500) return;
        const [cx, cy] = polyCentroid(b.polygon);
        const s =
          a.kind === 'market' || a.kind === 'warehouse'
            ? ctx.distTo(ctx.lineSets.arterials, cx, cy)
            : -b.area;
        if (s < score) {
          score = s;
          best = i;
        }
      });
      if (best >= 0) break;
    }
    if (best < 0) best = siteCompound(ctx, rule.size, rule.ground, r);
    if (best < 0) continue;
    used.add(best);
    const block = ctx.blocks[best]!;
    fillSite(ctx, best, a.kind, r);
    const [cx, cy] = polyCentroid(block.polygon);
    // The site replaces whatever place the plan made of its block.
    for (let t = ctx.places.length - 1; t >= 0; t--) {
      const tg = ctx.places[t]!;
      if (
        tg.anchor === undefined &&
        tg.kind !== PlaceKind.Bridge &&
        pointInPoly(tg.x, tg.y, block.polygon)
      )
        ctx.places.splice(t, 1);
    }
    const buildings: number[] = [];
    ctx.buildings.forEach((b, i) => b.block === best && !ctx.removed.has(i) && buildings.push(i));
    ctx.places.push({
      kind: rule.target,
      x: cx,
      y: cy,
      footprint: block.polygon,
      name: a.name,
      anchor: a.id,
      buildings,
    });
  }
}

/** A compound block just outside the extent, along a road where one leaves; its index or −1. */
function siteCompound(ctx: Context, size: [number, number], ground: Ground, r: Rng): number {
  const base = r.nextFloat() * 2 * Math.PI;
  for (let k = 0; k < 16; k++) {
    const theta = base + (k * 2 * Math.PI) / 16;
    const d = ctx.extent(theta) + size[1] / 2 + 60;
    const x = d * exact.cos(theta);
    const y = d * exact.sin(theta);
    // Turned to the nearest road, else across the bearing.
    const road = ctx.lineSets.arterials.nearest(x, y, 600);
    const angle = road.d < 600 ? road.angle : theta + Math.PI / 2;
    const poly = boxCorners(x, y, angle, size[0] / 2, size[1] / 2);
    let ok = ctx.slope(x, y) < 0.15;
    for (let i = 0; i < 4 && ok; i++) {
      const px = poly[i * 2]!;
      const py = poly[i * 2 + 1]!;
      ok = !ctx.water(px, py, 10) && ctx.streetClearance(px, py) > 6 && ctx.slope(px, py) < 0.25;
    }
    if (ok && ctx.water(x, y, 10)) ok = false;
    if (!ok) continue;
    const bi = ctx.blocks.length;
    ctx.blocks.push({
      polygon: poly,
      district: ground === Ground.Square ? District.Civic : District.Crafts,
      ground,
      area: polyArea(poly),
      height: 0,
      slope: ctx.slope(x, y),
    });
    return bi;
  }
  return -1;
}

/**
 * Fills a site's block with its kind's structures, the block's own buildings giving way:
 * workshops or warehouses in a row and the kind's landmarks (a windmill, kilns, a crane,
 * market stalls and a well).
 */
function fillSite(ctx: Context, bi: number, kind: SiteAnchor['kind'], r: Rng): void {
  const block = ctx.blocks[bi]!;
  ctx.buildings.forEach((b, i) => b.block === bi && ctx.removed.add(i));
  for (const l of ctx.landmarks)
    if (l.building >= 0 && ctx.removed.has(l.building)) l.building = -1;
  const box = minAreaBox(block.polygon);
  const angle = exact.atan2(box.uy, box.ux);
  // One parcel over the whole block, so the site's structures stand inside their parcel.
  const pi = ctx.parcels.length;
  ctx.parcels.push({ polygon: block.polygon, block: bi, frontage: longestEdge(block.polygon) });
  const at = (u: number, v: number): [number, number] => [
    box.cx + box.ux * u - box.uy * v,
    box.cy + box.uy * u + box.ux * v,
  ];
  const hall = (u: number, v: number, hl: number, hw: number, warehouse: boolean) => {
    const [x, y] = at(u, v);
    if (!boxInside(block.polygon, x, y, angle, hl, hw)) return -1;
    return ctx.addBuilding(
      {
        kind: warehouse ? BuildingKind.Warehouse : BuildingKind.Workshop,
        x,
        y,
        angle,
        halfLength: hl,
        halfWidth: hw,
        height: warehouse ? 8 : 5.5,
        floors: warehouse ? 2 : 1,
        roof: ctx.input.style === Style.Arid ? Roof.Flat : Roof.Gable,
        roofHeight: ctx.input.style === Style.Arid ? 0 : hw * ctx.palette.pitch,
        wall: ctx.palette.walls[0]!,
        roofColor: ctx.palette.roofs[0]!,
        extras: warehouse ? 0 : Extra.Chimney,
      },
      pi,
      bi,
    );
  };
  const mark = (k: LandmarkKind, u: number, v: number, size: number, height: number) => {
    const [x, y] = at(u, v);
    if (pointInPoly(x, y, block.polygon) && !ctx.water(x, y, size))
      ctx.addLandmark({ kind: k, x, y, size, height, building: -1 }, r);
  };
  const warehouse = kind === 'warehouse';
  if (kind === 'market') {
    mark(LandmarkKind.Market, 0, 0, Math.min(9, box.hv * 0.4), 4.5);
    mark(LandmarkKind.Well, box.hu * 0.6, 0, 1.8, 3.5);
    return;
  }
  const halls = warehouse ? 3 : 2;
  for (let k = 0; k < halls; k++) {
    const u = -box.hu + ((k + 0.5) * 2 * box.hu) / halls;
    hall(
      u,
      -box.hv * 0.35,
      Math.min(12, (box.hu / halls) * 0.8),
      Math.min(7, box.hv * 0.3),
      warehouse,
    );
  }
  const v = box.hv * 0.45;
  if (kind === 'mill') mark(LandmarkKind.Windmill, 0, v, 5, 16);
  else if (kind === 'kiln')
    for (const u of [-0.4, 0.4]) mark(LandmarkKind.Kiln, box.hu * u, v, 3.5, 10);
  else if (kind === 'forge') mark(LandmarkKind.Kiln, -box.hu * 0.5, v, 2.5, 8);
  else if (kind === 'quarry' || kind === 'warehouse') mark(LandmarkKind.Crane, 0, v, 4, 12);
}

/** Footprint (m²) from which a structure is large enough for a pad. */
const PAD_AREA = 1500;
/** Ground relief under a footprint (m) from which it gets a pad rather than a plinth alone. */
const PAD_RELIEF = 3;

/**
 * Pads: large sheds, warehouses, halls and landmarks whose footprint spans
 * more than PAD_RELIEF m of ground get a level platform at the mean of their corners.
 */
function largePads(ctx: Context): Pad[] {
  const out: Pad[] = [];
  ctx.buildings.forEach((b, i) => {
    if (4 * b.halfLength * b.halfWidth < PAD_AREA) return;
    const c = boxCorners(b.x, b.y, b.angle, b.halfLength, b.halfWidth);
    let lo = Infinity;
    let hi = -Infinity;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const h = ctx.ground.height(c[k * 2]!, c[k * 2 + 1]!);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      sum += h;
    }
    if (hi - lo < PAD_RELIEF) return;
    out.push({
      x: b.x,
      y: b.y,
      angle: b.angle,
      halfLength: b.halfLength + 6,
      halfWidth: b.halfWidth + 6,
      height: sum / 4,
      building: i,
    });
  });
  return out;
}

/** Bridges: where an arterial crosses a river inside the extent. */
function addBridges(ctx: Context): void {
  const { input } = ctx;
  let n = 0;
  for (const a of input.arterials) {
    for (const rv of input.rivers) {
      const p = a.points;
      const q = rv.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        for (let j = 0; j + 3 < q.length; j += 2) {
          const hit = segIntersect(
            p[i]!,
            p[i + 1]!,
            p[i + 2]!,
            p[i + 3]!,
            q[j]!,
            q[j + 1]!,
            q[j + 2]!,
            q[j + 3]!,
          );
          if (!hit) continue;
          const x = p[i]! + (p[i + 2]! - p[i]!) * hit[0];
          const y = p[i + 1]! + (p[i + 3]! - p[i + 1]!) * hit[0];
          if (ctx.share(x, y) > 1.1) continue;
          const angle = exact.atan2(p[i + 3]! - p[i + 1]!, p[i + 2]! - p[i]!);
          ctx.places.push({
            kind: PlaceKind.Bridge,
            x,
            y,
            footprint: boxCorners(x, y, angle, rv.halfWidth + 15, STREET_HALF_WIDTH[0]! + 2),
            name: `${input.name} Bridge${n ? ` ${n + 1}` : ''}`,
          });
          n++;
        }
      }
    }
  }
}
