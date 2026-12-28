/**
 * `WorldQuery` (WP-2.118, P-047, D-703): what a game asks of the ground, in one place and
 * headless — the height and the slope over a footprint, what the surface is, the water, whether a
 * body can stand, a ray against the ground, and whether two eyes see each other.
 *
 * It adds no source of truth (Rule 12). Every height comes from the `GroundSource`s the host
 * passes in (`ground.ts`), asked in order; the floors and ceilings under the hills from the layered
 * ground (`edits/ground.ts`); a river's water from the drawn ground and the river index
 * (`river.ts`), and with a tide its level at the world's time (`tide.ts`). Where no source knows the
 * ground an answer is null (`known` false on a ray), never a guess, and each answer carries the tile
 * level it was read at: `MAX_TILE_LEVEL` is the drawn ground itself.
 *
 * Directions `d` are unit vectors from the planet's center, positions are planet-centered (m, Rule 3),
 * heights are meters above sea level.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { Biome, TileCover } from '../biomes';
import type { BodyGround } from '../body/kinematicBody';
import type { BodyObstacles, BodyShape, BodySupport } from '../body/obstacles';
import type { ChannelSource } from '../edits/channels';
import { localFrame } from '../edits/frame';
import { LayeredGround } from '../edits/ground';
import type { GroundColumn, GroundLayers } from '../edits/ground';
import { lineOfSight } from '../edits/lineOfSight';
import type { GeologyRecord } from '../geology/record';
import { newRockSample, RockFunction } from '../geology/rockAt';
import { RockKind } from '../geology/rocks';
import { CLASS_PRIORITY } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { plannedSource } from '../water/plannedWater';
import { newGroundRead } from './ground';
import type { GroundRead, GroundSource } from './ground';
import { RiverWater } from './river';
import { RoadLines } from './roads';
import type { RoadClass } from './roads';
import { plannedCoast, TideWater } from './tide';
import type { QueryTide } from './tide';

/** Half the footprint a slope is read over (m): three samples across 1 m (D-700). */
export const QUERY_FOOTPRINT = 0.5;

/** The ray's and the sight line's tuning (m). */
export const RAY = {
  /** The step grows with the room round the ray, as this share of it. */
  share: 0.25,
  /** The least and the most a ray steps. */
  min: 0.75,
  max: 50,
  /** A hit is found to within this. */
  precision: 1e-3,
  /** `sight` samples a line shorter than `direct` in pieces of `piece`, 32 samples each. */
  direct: 256,
  piece: 32,
} as const;

/** The ground at a direction. */
export interface GroundAnswer {
  /** What a body's feet reach there: the ground, or the bed under water (m). */
  height: number;
  /**
   * The surface the world draws there: the ground, or the water's (m). At a shore a facet runs
   * from the water up the bank, over the level `water` gives.
   */
  surface: number;
  /** The tile level it was read at. */
  level: number;
}

export type WaterKind = 'sea' | 'lake' | 'river';

/** The water at a direction (D-702). */
export interface WaterAnswer {
  /** What holds it, null where it is dry. */
  kind: WaterKind | null;
  /** The water's surface (m); on dry ground, the ground. */
  surface: number;
  /** The bed under it (m); on dry ground, the ground. */
  bed: number;
  /** `surface − bed` (m): 0 where it is dry. */
  depth: number;
  level: number;
}

/** The slope over a footprint. */
export interface SlopeAnswer {
  /** Rise over run of the full gradient, and the same as an angle (rad). */
  slope: number;
  angle: number;
  /** The ground's unit normal, planet-centered. */
  normal: Vec3d;
  /** The fall line: the unit tangent downhill; zero on flat ground. */
  down: Vec3d;
  level: number;
}

export type GroundCoverKind = 'beach' | 'marsh' | 'gravel';

/** What the surface is made of at a direction. */
export interface SurfaceAnswer {
  /** The biome (`Biome`'s code), null where the tile's samples near name none. */
  biome: Biome | null;
  /** What lies over the biome's own ground, null for nothing. */
  cover: GroundCoverKind | null;
  /** The rock under the feet (`RockKind`: a cover such as till, else the bedrock), null without geology. */
  rock: RockKind | null;
  /** The road or path the point lies on, null off every one. */
  road: RoadClass | null;
  /** The water there, as `water` names it. */
  water: WaterKind | null;
  /** The forest's density, 0 to 1. */
  forest: number;
  level: number;
}

/** A body for `walkable`: its size, and the limits its game sets (D-700). */
export interface WalkerShape {
  /** The capsule's height and radius (m). */
  height: number;
  radius: number;
  /** The steepest ground it stands on (rise over run); any where absent. */
  stand?: number;
  /** The deepest water it wades (m); any where absent. */
  wade?: number;
}

/** Why a body cannot stand: `rock` where the column has no floor within reach. */
export type StandBlock = 'rock' | 'ceiling' | 'slope' | 'water' | 'obstacle';

export interface WalkableAnswer {
  /** Whether the body can stand there, and the first thing against it. */
  ok: boolean;
  blocked: StandBlock | null;
  /** The floor (−Infinity in the rock), the room over it, the slope (rise over run) and the water's depth. */
  floor: number;
  room: number;
  slope: number;
  depth: number;
  level: number;
}

/** What a ray met. */
export interface RayHit {
  /** From the ray's origin (m). */
  distance: number;
  point: Vec3d;
  /** The surface's unit normal; a tunnel's wall or roof, and the rock, give the ray's reverse. */
  normal: Vec3d;
  /** `ground`, `interior` (a tunnel's inside), `water`, or an obstacle's own name. */
  what: string;
}

export interface RayAnswer {
  /** The nearest hit within the reach, or null. */
  hit: RayHit | null;
  /** False where part of the way before the hit crossed ground no source knows. */
  known: boolean;
}

/**
 * What stands on the ground, for rays (WP-2.119's trees, walls and buildings): the nearest hit of
 * a ray within `reach` m, or null.
 */
export interface RayObstacles {
  raycast(origin: Readonly<Vec3d>, dir: Readonly<Vec3d>, reach: number): RayHit | null;
}

/** The obstacles as the queries read them: an `ObstacleField` answers all, a stand-in rays alone. */
export type QueryObstacles = RayObstacles & Partial<Pick<BodyObstacles, 'push' | 'support'>>;

export interface RayOptions {
  /** Whether the water's surface stops the ray (it passes through by default). */
  water?: boolean;
  /** Whether the obstacles stop it (they do by default). */
  obstacles?: boolean;
}

export interface WorldQueryOptions {
  /** The planet's radius (m). */
  radius: number;
  /** Where the ground is read, the first that knows it. */
  ground: GroundSource | readonly GroundSource[];
  /** The tunnels, cuttings and openings (`TerrainEdits.layers`). */
  layers?: GroundLayers | null;
  /** The river index; without it no river has water. */
  rivers?: ChannelSource | null;
  /**
   * The aligned roads and paths, for `surface`; or what gives the records there are, where paths come
   * later (`PathLayer.inView`): a record given once is given again, the new ones behind it.
   */
  roads?: Alignments | null | (() => readonly Alignments[]);
  /** The world's geology, for `surface`. */
  geology?: GeologyRecord | null;
  /** What stands on the ground; `WorldQuery.obstacles` sets it later. */
  obstacles?: QueryObstacles | null;
  /**
   * The tide the water follows, with the world's clock (`tide.ts`). Without it, or without a coast
   * to read it from, the water stands at its mean level.
   */
  tide?: QueryTide | null;
}

const COVER: Record<number, GroundCoverKind> = {
  [TileCover.Beach]: 'beach',
  [TileCover.Marsh]: 'marsh',
  [TileCover.Gravel]: 'gravel',
};
/** How far over the feet it asks for `walkable` finds a deck (m). */
const STAND_REACH = 0.1;
/** What a standing body has under a step of its feet is not in its way (m; D-700). */
const STAND_STEP = 0.35;
/** A river's banks read the ground's slope this far to either side (m), as the fords do. */
const BANK_SLOPE = 3;
/** Standing water no more than this over a planned river's level (m) is the river's. */
const RIVER_LEVEL = 1;

/** One column as the queries read it. */
interface Column extends GroundRead {
  /** The level of the water over the floor (standing or a river's), null where dry. */
  top: number | null;
  /** What a body's feet reach: the drawn ground, or the bed. */
  floor: number;
  kind: WaterKind | null;
}

export class WorldQuery {
  readonly radius: number;
  /** What stands on the ground, for rays, sight, floors and standing (WP-2.119): an `ObstacleField`. */
  obstacles: QueryObstacles | null;
  /** The ground as `KinematicBody` reads it: floors, ceilings and the water (D-702). */
  readonly body: BodyGround;
  private readonly sources: readonly GroundSource[];
  private readonly layers: GroundLayers | null;
  private readonly rivers: RiverWater | null;
  private readonly tide: TideWater | null;
  private readonly records: () => readonly Alignments[];
  private readonly roads: RoadLines[] = [];
  private readonly rocks: RockFunction | null;
  private readonly rock = newRockSample();
  private readonly read = newGroundRead();
  private readonly river = { depth: 0, width: 0, surface: 0 };
  private readonly at0: Column = { ...newGroundRead(), top: null, floor: 0, kind: null };
  /** The layered ground per body radius: its center keeps that far off a tunnel's walls. */
  private readonly layered = new Map<number, LayeredGround>();
  /** The layered ground under the water's surface, for what the water stops. */
  private readonly overWater: LayeredGround | null;
  private readonly p = new Vec3d();
  private readonly q = new Vec3d();

  constructor(opts: WorldQueryOptions) {
    this.radius = opts.radius;
    this.sources = Array.isArray(opts.ground) ? opts.ground : [opts.ground as GroundSource];
    this.layers = opts.layers && !opts.layers.empty ? opts.layers : null;
    this.rivers = opts.rivers ? new RiverWater(opts.rivers, opts.radius) : null;
    const coast = opts.tide ? (opts.tide.coast ?? plannedCoast(opts.rivers)) : null;
    this.tide = coast
      ? new TideWater(
          opts.tide!,
          coast,
          opts.rivers ? plannedSource(opts.rivers) : null,
          opts.radius,
          (d, out) => this.readInto(d, out),
        )
      : null;
    const roads = opts.roads ?? null;
    const list = roads === null || typeof roads === 'function' ? [] : [roads];
    this.records = typeof roads === 'function' ? roads : () => list;
    this.rocks = opts.geology ? new RockFunction(opts.geology) : null;
    this.obstacles = opts.obstacles ?? null;
    this.overWater = this.layers
      ? new LayeredGround(this.layers, (d) => {
          const c = this.column(d);
          return c && c.surface;
        })
      : null;
    this.body = this.bodyGround(0);
  }

  /**
   * The ground as a body of radius `inset` reads it (`BodyGround`): its center keeps off the walls.
   * The bare ground: a body takes what stands on it by itself (`KinematicBody.obstacles`).
   */
  bodyGround(inset: number): BodyGround {
    return {
      height: (d) => this.column(d)?.floor ?? null,
      layers: (d, feet, reach) => this.groundFloor(d, feet, reach, inset),
      above: (d, feet) => {
        if (this.layers) return this.layeredFor(inset).above(d, feet);
        const c = this.column(d);
        return c && c.floor > feet ? c.floor : null;
      },
      waterLevel: (d) => this.column(d)?.top ?? null,
    };
  }

  /** The highest class of road or path at `d`; null off every one. */
  private roadAt(d: Readonly<Vec3d>): RoadClass | null {
    const records = this.records();
    while (this.roads.length < records.length)
      this.roads.push(new RoadLines(records[this.roads.length]!));
    let best: RoadClass | null = null;
    for (const lines of this.roads) {
      const key = lines.at(d);
      if (key && (best === null || CLASS_PRIORITY[key] > CLASS_PRIORITY[best])) best = key;
    }
    return best;
  }

  /** The drawn ground at `d`, null where it is not known. */
  ground(d: Readonly<Vec3d>): GroundAnswer | null {
    const c = this.column(d);
    return c && { height: c.floor, surface: c.surface, level: c.level };
  }

  /**
   * The highest floor at or under `feet + reach` and the ceiling over it, tunnels included
   * (`LayeredGround.at`), and with `obstacles` in place the decks, landings and tops over `d`;
   * null where the ground is not known. Feet at Infinity ask for the top ground, whatever stands
   * on it.
   */
  floorAt(d: Readonly<Vec3d>, feet: number, reach = 0, inset = 0): GroundColumn | null {
    const f = this.groundFloor(d, feet, reach, inset);
    if (!f || feet === Infinity || !this.obstacles?.support) return f;
    const o = this.obstacles.support(d, feet, this.shape(0, 0, reach), this.under);
    if (o.floor === -Infinity && o.ceiling === Infinity) return f;
    return { floor: Math.max(f.floor, o.floor), ceiling: Math.min(f.ceiling, o.ceiling) };
  }

  private readonly under: BodySupport = { floor: -Infinity, slope: 0, ceiling: Infinity };
  private readonly body0: BodyShape = { radius: 0, height: 0, step: 0 };
  private shape(radius: number, height: number, step: number): BodyShape {
    const s = this.body0;
    s.radius = radius;
    s.height = height;
    s.step = step;
    return s;
  }

  /** `floorAt` of the ground alone. */
  private groundFloor(
    d: Readonly<Vec3d>,
    feet: number,
    reach: number,
    inset: number,
  ): GroundColumn | null {
    if (this.layers) return this.layeredFor(inset).at(d, feet, reach);
    const c = this.column(d);
    if (!c) return null;
    return c.floor <= feet + reach
      ? { floor: c.floor, ceiling: Infinity }
      : { floor: -Infinity, ceiling: -Infinity };
  }

  /** The water at `d`: its kind, its surface and its bed; null where the ground is not known. */
  water(d: Readonly<Vec3d>): WaterAnswer | null {
    const c = this.column(d);
    if (!c) return null;
    const surface = c.top ?? c.floor;
    return { kind: c.kind, surface, bed: c.floor, depth: surface - c.floor, level: c.level };
  }

  /**
   * The slope over a footprint: three samples across `2 · footprint` m, east and north, as a
   * `KinematicBody` reads it (D-700), so a stone or a crease under the feet is not a slope. With
   * `feet` (m) the floors at that height are read, in a tunnel its own; beside a wall the
   * gradient is the free side's. Null where the ground is not known or there is no floor.
   */
  slope(d: Readonly<Vec3d>, opts: { footprint?: number; feet?: number } = {}): SlopeAnswer | null {
    const r = opts.footprint ?? QUERY_FOOTPRINT;
    const c = this.column(d);
    if (!c) return null;
    const { level } = c;
    let here = c.floor;
    if (opts.feet !== undefined) {
      const f = this.groundFloor(d, opts.feet, 2 * r, 0);
      if (!f || f.floor === -Infinity) return null;
      here = f.floor;
    }
    const { east, north } = localFrame(d);
    const g = [0, 0];
    for (let a = 0; a < 2; a++) {
      const axis = a === 0 ? east : north;
      const plus = this.beside(d, axis, r, here, opts.feet !== undefined);
      const minus = this.beside(d, axis, -r, here, opts.feet !== undefined);
      if (plus === null || minus === null) return null;
      const span = (Number.isNaN(plus) ? 0 : r) + (Number.isNaN(minus) ? 0 : r);
      if (span > 0)
        g[a] = ((Number.isNaN(plus) ? here : plus) - (Number.isNaN(minus) ? here : minus)) / span;
    }
    const slope = exact.hypot(g[0]!, g[1]!);
    const down = new Vec3d();
    if (slope > 0) down.addScaled(east, -g[0]! / slope).addScaled(north, -g[1]! / slope);
    const normal = new Vec3d().copy(d).addScaled(east, -g[0]!).addScaled(north, -g[1]!).normalize();
    return { slope, angle: exact.atan(slope), normal, down, level };
  }

  /** The floor `k` m along `axis` from `d`; NaN for a wall there, null where it is not known. */
  private beside(
    d: Readonly<Vec3d>,
    axis: Readonly<Vec3d>,
    k: number,
    here: number,
    layered: boolean,
  ): number | null {
    this.q
      .copy(d)
      .addScaled(axis, k / this.radius)
      .normalize();
    if (!layered) return this.column(this.q)?.floor ?? null;
    // A rise of up to 80° over the footprint is a slope; beyond it, a wall.
    const f = this.groundFloor(this.q, here, Math.abs(k) * 5.7, 0);
    return f && (f.floor === -Infinity ? NaN : f.floor);
  }

  /** What the surface is made of at `d`, null where the ground is not known. */
  surface(d: Readonly<Vec3d>): SurfaceAnswer | null {
    const c = this.column(d);
    if (!c) return null;
    const out: SurfaceAnswer = {
      biome: null,
      cover: null,
      rock: null,
      road: this.roadAt(d),
      water: c.kind,
      forest: 0,
      level: c.level,
    };
    const { floor } = c;
    const m = this.materialAt(d);
    if (m !== null) {
      const code = m & 0xff;
      out.cover = COVER[code] ?? null;
      out.biome = out.cover === null ? (code as Biome) : this.biomeBeside(d);
      out.forest = (m >>> 24) / 255;
    }
    if (this.rocks) out.rock = this.rocks.sample(d, floor, this.rock, floor).rock;
    return out;
  }

  /**
   * Whether a body can stand at `d`: a floor within reach of `feet` (the top ground where none is
   * given), room for its height, ground no steeper than it stands on and water no deeper than it
   * wades. With `obstacles` in place, clear of them too, and on a deck or a stone within a hand's
   * breadth of `feet`. Null where the ground is not known.
   */
  walkable(d: Readonly<Vec3d>, body: WalkerShape, feet?: number): WalkableAnswer | null {
    const c = this.column(d);
    if (!c) return null;
    const { level, top } = c;
    const at = feet ?? c.floor;
    const f = this.groundFloor(d, at, 1e-6, body.radius);
    if (!f) return null;
    // A deck over the ground, for feet that are asked for on it.
    const o =
      feet !== undefined && this.obstacles?.support
        ? this.obstacles.support(d, at, this.shape(0, 0, STAND_REACH), this.under)
        : null;
    const deck = o !== null && o.floor > f.floor;
    const out: WalkableAnswer = {
      ok: false,
      blocked: null,
      floor: deck ? o.floor : f.floor,
      room: 0,
      slope: 0,
      depth: 0,
      level,
    };
    if (out.floor === -Infinity) {
      out.blocked = 'rock';
      return out;
    }
    // The water lies on the top ground, not in a tunnel under it.
    if (top !== null && f.ceiling === Infinity) out.depth = Math.max(0, top - out.floor);
    if (deck) out.slope = o.slope;
    else {
      const s = this.slope(d, { feet: f.floor });
      if (!s) return null;
      out.slope = s.slope;
    }
    out.room = Math.min(f.ceiling, o?.ceiling ?? Infinity) - out.floor;
    if (out.room < body.height) out.blocked = 'ceiling';
    else if (
      this.obstacles?.push &&
      this.obstacles.push(d, out.floor, this.shape(body.radius, body.height, STAND_STEP), this.p) >
        0
    )
      out.blocked = 'obstacle';
    else if (body.stand !== undefined && out.slope > body.stand) out.blocked = 'slope';
    else if (body.wade !== undefined && out.depth > body.wade) out.blocked = 'water';
    out.ok = out.blocked === null;
    return out;
  }

  /**
   * The first thing a ray from `origin` along unit vector `dir` meets within `reach` m: the
   * ground, a tunnel's inside, the water where asked for, or an obstacle. The ray steps by a
   * share of the room round it (`RAY`), so it can pass over a spire taller than four times its
   * own thickness and thinner than the step; within 3 m of the ground it steps by 0.75 m.
   */
  raycast(
    origin: Readonly<Vec3d>,
    dir: Readonly<Vec3d>,
    reach: number,
    opts: RayOptions = {},
  ): RayAnswer {
    const other =
      opts.obstacles === false ? null : (this.obstacles?.raycast(origin, dir, reach) ?? null);
    const end = other ? Math.min(reach, other.distance) : reach;
    const water = opts.water ?? false;
    const p = this.p;
    const at = (s: number) =>
      p.set(origin.x + dir.x * s, origin.y + dir.y * s, origin.z + dir.z * s);
    // The room round the ray at `s`: negative inside the ground, null where it is not known.
    const room = (s: number): number | null => {
      const r = at(s).length();
      const h = r - this.radius;
      const c = this.freeAt(p.scale(1 / r), h, water);
      if (!c) return null;
      if (c.floor === -Infinity || h > c.ceiling) return -1;
      return Math.min(h - c.floor, c.ceiling - h);
    };
    let known = true;
    let free = 0;
    let s = 0;
    let hit = -1;
    let inside = false;
    for (;;) {
      const m = room(s);
      if (m === null) known = false;
      else if (m < 0) {
        hit = s;
        break;
      }
      free = s;
      inside = m !== null && this.roofed;
      if (s >= end) break;
      s = Math.min(end, s + Math.min(RAY.max, Math.max(RAY.min, RAY.share * (m ?? 0))));
    }
    if (hit < 0) return { hit: other, known };
    let lo = free;
    let hi = hit;
    while (hi - lo > RAY.precision) {
      const mid = (lo + hi) / 2;
      const m = room(mid);
      if (m !== null && m < 0) hi = mid;
      else {
        lo = mid;
        if (m !== null) inside = this.roofed;
      }
    }
    const point = at(hi).clone();
    const d = point.clone().normalize();
    let what = inside ? 'interior' : 'ground';
    const normal = new Vec3d(-dir.x, -dir.y, -dir.z);
    if (!inside) {
      const top = this.column(d);
      if (water && top && top.top !== null && top.surface - (point.length() - this.radius) < 0.01) {
        what = 'water';
        normal.copy(d);
      } else {
        const g = this.slope(d);
        if (g) normal.copy(g.normal);
      }
    }
    return { hit: { distance: hi, point, normal, what }, known };
  }

  /**
   * Whether the eyes at `a` and `b` (planet-centered positions) see each other over the drawn
   * ground, the water's surface and the hills' rock: `lineOfSight`'s test in short pieces, so no
   * facet between them is missed, and a ray where the line is long or a tunnel is near. Null where the ground
   * between them is not known, a view a game may take as clear (`?? true`). With `obstacles` in
   * place they block it too.
   */
  sight(
    a: Readonly<Vec3d>,
    b: Readonly<Vec3d>,
    opts: { obstacles?: boolean } = {},
  ): boolean | null {
    const long = exact.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (long < 1e-6) return true;
    const dir = new Vec3d((b.x - a.x) / long, (b.y - a.y) / long, (b.z - a.z) / long);
    if (long > RAY.direct || this.interiorsNear(a)) {
      const r = this.raycast(a, dir, long, { ...opts, water: true });
      return r.hit ? false : r.known ? true : null;
    }
    if (opts.obstacles !== false && this.obstacles?.raycast(a, dir, long)) return false;
    let known = true;
    const ground = {
      height: (d: Readonly<Vec3d>): number => {
        const c = this.column(d);
        if (c) return c.surface;
        known = false;
        return -Infinity;
      },
    };
    const pieces = Math.ceil(long / RAY.piece);
    const from = new Vec3d().copy(a);
    const to = new Vec3d();
    for (let k = 1; k <= pieces; k++) {
      to.copy(a).addScaled(dir, (k / pieces) * long);
      if (!lineOfSight(from, to, this.radius, ground)) return false;
      from.copy(to);
    }
    return known ? true : null;
  }

  /** Asks the sources for the ground at `d` where they load tiles. */
  request(d: Readonly<Vec3d>): void {
    for (const s of this.sources) s.request?.(d);
  }

  /** Whether `freeAt` last answered from under a roof: the inside of a tunnel. */
  private roofed = false;

  private freeAt(d: Readonly<Vec3d>, h: number, water: boolean): GroundColumn | null {
    this.roofed = false;
    if (this.layers) {
      const c = (water ? this.overWater! : this.layeredFor(0)).at(d, h, 0);
      this.roofed = c !== null && c.ceiling < Infinity && c.floor > -Infinity;
      return c;
    }
    const c = this.column(d);
    if (!c) return null;
    const floor = water ? c.surface : c.floor;
    return floor <= h ? { floor, ceiling: Infinity } : { floor: -Infinity, ceiling: -Infinity };
  }

  private interiorsNear(p: Readonly<Vec3d>): boolean {
    if (!this.layers) return false;
    const n = this.layers.near(this.q.copy(p).normalize());
    return n.bores.length + n.cuttings.length + n.openings.length > 0;
  }

  private layeredFor(inset: number): LayeredGround {
    let g = this.layered.get(inset);
    if (!g) {
      g = new LayeredGround(this.layers!, (d) => this.column(d)?.floor ?? null, inset);
      this.layered.set(inset, g);
    }
    return g;
  }

  /** The first source's read of `d` into `out`. */
  private readInto(d: Readonly<Vec3d>, out: GroundRead): boolean {
    for (const s of this.sources) if (s.read(d, out)) return true;
    return false;
  }

  /**
   * How far the open sea stands over its mean level at `d` now (m): the tide, 0 without one. For
   * what follows the sea wherever it is, as a camera's height over the water does.
   */
  seaLevel(d: Readonly<Vec3d>): number {
    return this.tide?.sea(d) ?? 0;
  }

  /** The column at `d`, its water at the tide's level; the object is reused by the next call. */
  private column(d: Readonly<Vec3d>): Column | null {
    const c = this.meanColumn(d);
    if (c && this.tide) this.tide.move(d, c);
    return c;
  }

  /** The column with its water at the mean level. */
  private meanColumn(d: Readonly<Vec3d>): Column | null {
    const c = this.at0;
    if (!this.readInto(d, c)) return null;
    if (c.water !== null) {
      c.kind = c.bed <= 0 && c.water <= 0 ? 'sea' : 'lake';
      c.top = c.water;
      c.floor = c.bed;
      // With a water plan the mesh is lifted to a river's level over its carved channel, as it is
      // over a lake: the plan knows whose water it is.
      if (
        c.kind === 'lake' &&
        this.rivers?.planned &&
        this.rivers.at(d, c.bed, () => 0, this.river) &&
        c.water < this.river.surface + RIVER_LEVEL
      )
        c.kind = 'river';
      return c;
    }
    c.kind = null;
    c.top = null;
    c.floor = c.surface;
    if (this.rivers?.at(d, c.surface, () => this.steepness(d, c.surface), this.river)) {
      c.kind = 'river';
      // A planned stream the mesh is too coarse to carry is painted on the ground, over its level.
      c.surface = Math.max(c.surface, this.river.surface);
      c.top = c.surface;
      c.floor = c.surface - this.river.depth;
    }
    return c;
  }

  /** The drawn ground's rise per meter at `d`, as the banks read it. */
  private steepness(d: Readonly<Vec3d>, here: number): number {
    const { east, north } = localFrame(d);
    const step = (axis: Readonly<Vec3d>, k: number): number => {
      this.steep
        .copy(d)
        .addScaled(axis, k / this.radius)
        .normalize();
      return this.readInto(this.steep, this.read) ? this.read.surface : here;
    };
    return (
      exact.hypot(
        step(east, BANK_SLOPE) - step(east, -BANK_SLOPE),
        step(north, BANK_SLOPE) - step(north, -BANK_SLOPE),
      ) /
      (2 * BANK_SLOPE)
    );
  }
  private readonly steep = new Vec3d();

  private materialAt(d: Readonly<Vec3d>): number | null {
    for (const s of this.sources) {
      const m = s.material?.(d) ?? null;
      if (m !== null) return m;
    }
    return null;
  }

  /** The biome a beach, a marsh or a gravel bank lies in: the nearest that names one, to 200 m. */
  private biomeBeside(d: Readonly<Vec3d>): Biome | null {
    const { east, north } = localFrame(d);
    const p = new Vec3d();
    for (let r = 50; r <= 200; r += 50)
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        p.copy(d)
          .addScaled(east, (r * exact.sin(a)) / this.radius)
          .addScaled(north, (r * exact.cos(a)) / this.radius)
          .normalize();
        const m = this.materialAt(p);
        if (m !== null && COVER[m & 0xff] === undefined) return (m & 0xff) as Biome;
      }
    return null;
  }
}
