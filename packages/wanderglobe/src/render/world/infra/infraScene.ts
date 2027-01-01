/**
 * What the renderer draws of settlements and roads, derived on the CPU from the
 * world graph:
 *
 * - `segments`: roads smoothed like rivers, or along their alignments where the
 *   world has them, off bridges and tunnels. Same 8-field layout as
 *   RiverSegments, with each segment's code in `codes`: its RoadSurface and, on a
 *   causeway, the fill whose banks the terrain faces in stone (`roadCode`).
 * - `lights`: night lights per settlement, 8 floats each (direction xyz,
 *   radius; intensity, built-up radius, kind, outline). The terrain draws the
 *   built-up area as a patch by day: kind BUILT_TOWN or BUILT_INDUSTRY; radius 0
 *   for none. A town's last float is 1 + its index in `outlines` (0: none), whose
 *   urban extent polygon then shapes the patch instead of the disk.
 * - `sites`: footprints for building clusters (towns, industry).
 * - `clearings`: where trees must not stand (urban cores, roads, tunnel portals).
 * - `openings`: where the terrain opens (`world/edits/openings.ts`): each carved tunnel's
 *   mouths (`tunnelMouthSegments`), then any sites added (`addSites`), for the terrain
 *   shader (`TunnelTables`).
 *
 * Nothing here touches the GPU, so tests run it in Node.
 */
import { tileNumber, tileNumberAt, tileNumberWithin } from '../../../core/tileNumber';
import { parseTileKey, tileForDirection } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { chaikin } from '../../../world/riverIndex';
import type { RiverSegments } from '../../../world/riverIndex';
import { tileCap } from '../../../world/edits/stack';
import type { SiteClearing } from '../../../world/sites/site';
import { OpeningList, siteOpenings } from '../../../world/edits/openings';
import type { Openings, OpeningSite } from '../../../world/edits/openings';
import {
  ROAD_WIDTH,
  hamletStart,
  roadStart,
  RoadSurface,
  SETTLEMENT_PILES,
  SETTLEMENT_PORT,
  settlementKind,
  URBAN_VERTICES,
} from '../../../world/graph/graph';
import type { RoadNetwork, WorldGraph } from '../../../world/graph/graph';
import { PILE_REACH } from '../../../world/settlements/grown/piles/sites';
import { STRUCTURE } from '../../../world/networks/alignment';
import { alignedPoint, linksByLine } from '../../../world/networks/alignments';
import type { Alignments } from '../../../world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../../../world/networks/link';
import { tracksAtSettlements } from '../../../world/networks/trackEnds';
import { FORMATION_HALF_WIDTH } from '../../../world/networks/pieces';
import { BRIDGE_KIT, STONE } from './bridgeKit';
import { bridgeRecords } from './bridgeRecords';
import type { PathRoom } from './pathTables';
import {
  causewayFill,
  decodeRoadCode,
  OLD_CODE,
  roadCode,
  segmentFill,
  TRACK_CODE,
} from './causeways';
import { profileKeepsOff, TRACK_PROFILE } from './roadProfile';
import type { CoverClass } from '../../../world/groundCover';
import { blockHash, foldGridAngle, urbanSpacing } from './urbanPattern';
import {
  cuttingPoints,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
  type TunnelRecord,
} from '../../../world/networks/tunnels';
import type { UrbanInfo } from './urbanPattern';

/** How far from a town's or a city's center its roads are cobbled (m). */
export const COBBLE_RANGE = { town: 1500, city: 3000 } as const;
/**
 * The bearing (rad, counterclockwise from east) of the busiest road leaving each
 * settlement cell, by cell: the urban grid turns to it.
 */
function mainRoadBearings(graph: WorldGraph): Map<number, number> {
  const roads = graph.roads;
  const c3 = graph.settlements.points;
  const cellIndex = new Map<number, number>();
  // Settlements on the roads only: those are on cell centers, one to a cell. Where roads were
  // given (P-059) a small village may stand on one too.
  const { settlements } = graph;
  const onRoads = settlements.given ? hamletStart(settlements) : roadStart(settlements);
  for (let i = 0; i < onRoads; i++) cellIndex.set(graph.settlements.cells[i]!, i);
  const best = new Map<number, { cls: number; bearing: number }>();
  const p = new Vec3d();
  for (let k = 0; k < roads.count; k++) {
    const o = roads.offsets[k]!;
    const e = roads.offsets[k + 1]! - 1;
    if (e <= o) continue;
    const cls = roads.roadClass[k]!;
    for (const [at, next] of [
      [o, o + 1],
      [e, e - 1],
    ] as const) {
      const cell = roads.cells[at]!;
      const i = cellIndex.get(cell);
      if (i === undefined) continue;
      const prev = best.get(cell);
      if (prev && prev.cls <= cls) continue;
      p.set(c3[i * 3]!, c3[i * 3 + 1]!, c3[i * 3 + 2]!);
      const { east, north } = localFrame(p);
      const dx = roads.points[next * 3]! - p.x;
      const dy = roads.points[next * 3 + 1]! - p.y;
      const dz = roads.points[next * 3 + 2]! - p.z;
      const bearing = Math.atan2(
        dx * north.x + dy * north.y + dz * north.z,
        dx * east.x + dy * east.y + dz * east.z,
      );
      best.set(cell, { cls, bearing });
    }
  }
  return new Map([...best].map(([c, b]) => [c, b.bearing]));
}

export type SiteKind = 'town' | 'industry';

/** Tile level of the road index (the trees' tiles). */
export const ROAD_TILE_LEVEL = 9;

/** A stretch of road, as the preview's road views place their poses along it. */
export interface RoadStretch {
  /** Unit directions of its ends. */
  a: Vec3d;
  b: Vec3d;
  /** The road's index, the same for all its stretches. */
  road: number;
  /** Road class (RoadClass: 0 main, 1 local). */
  roadClass: number;
}

export interface BuiltSite {
  kind: SiteKind;
  /** Unit direction. */
  point: Vec3d;
  /** Radius of the built-up area (m). */
  radius: number;
  population: number;
  /** The site's orientation (rad clockwise from north). */
  heading: number;
  /** Stable key for the site's random stream. */
  key: string;
  /**
   * Towns: the urban extent's radius (m) at URBAN_VERTICES evenly spaced bearings,
   * counterclockwise from east; `radius` is their maximum.
   */
  outline?: Float32Array;
  /** Towns and industry: the urban ground's street pattern. */
  grid?: UrbanInfo;
}

/** A town's built-up radius (m) toward unit direction `d`: its outline, or its radius. */
export function townRadiusToward(site: BuiltSite, d: Readonly<Vec3d>): number {
  const o = site.outline;
  if (!o) return site.radius;
  const { east, north } = localFrame(site.point);
  const dx = d.x - site.point.x;
  const dy = d.y - site.point.y;
  const dz = d.z - site.point.z;
  const e = dx * east.x + dy * east.y + dz * east.z;
  const n = dx * north.x + dy * north.y + dz * north.z;
  if (e === 0 && n === 0) return o[0]!;
  const k = o.length;
  const t = ((Math.atan2(n, e) / (2 * Math.PI) + 1) % 1) * k;
  const i = Math.floor(t) % k;
  const f = t - Math.floor(t);
  return o[i]! * (1 - f) + o[(i + 1) % k]! * f;
}

/** Trees stay this far beyond a road's edge (m); rows of trees stand just outside. */
export const ROAD_CLEARING = 8;
/** Trees, cover and buildings stay this far beyond a tunnel's walls at its portals (m)... */
export const PORTAL_CLEARING = 7;
/** ...from the approach to this far into the hill, over the portal's headwall (m). */
export const PORTAL_CLEARING_DEPTH = 16;
import { localFrame, offsetPoint } from '../../../world/edits/frame';
import {
  bankReach,
  EXPOSURE,
  EXPOSURE_RECORD_WORDS,
  EXPOSURE_SEGMENT_WORDS,
  packSegment,
  RECORD_FILL,
} from '../../../world/edits/exposure';
import type { RoadExposure } from '../../../world/edits/exposure';
import { builtUpRadius } from '../../../world/graph/urban';

export { localFrame, offsetPoint };

/** How far a town's outline may reach beyond its light radius (m): inside LightTables' reach. */
export const OUTLINE_REACH = 1500;
/**
 * Where the shell's cut of a built-up patch ends at the widest edge noise, as a share of
 * its radius: the shader cuts at a cover of 0.3, 0.925 of the drawn radius, which the
 * noise widens to 1.25 times a disk's radius and 1.1 times an outline's.
 */
const BUILT_REACH = 1.25 * 0.925;
const OUTLINE_CUT = 1.1 * 0.925;
/** How far, in site radii, a site is indexed: its built-up reach and a widening's margin. */
const BUILT_INDEX_REACH = 2;

/** Built-up kinds in the light records. */
export const BUILT_TOWN = 0;
export const BUILT_INDUSTRY = 1;
/**
 * A hamlet's ground (P-065): a disc round it which shows its plan's lanes and yards near the
 * camera and nothing else; it shines no light and has no roofs from afar.
 */
export const BUILT_HAMLET = 0.25;
/** The disc's radius (m): a hamlet's plan lies inside it at the edge noise's narrowest. */
const HAMLET_DISC = 240;

/**
 * The calm water round a port and round a village on piles (m). A harbor is known only once its
 * town is planned, but it lies within 1.35 radii of the outline (`HARBOR.reach`), which grows to
 * about 1.6 times the built-up radius along its roads, and its jetties go out 84 m.
 */
const HAVEN = { port: 1.35 * 1.6, beyond: 150, piles: PILE_REACH };

/** The settlements whose quays, jetties, boats and decks no wave may reach. */
export function havensOf(
  graph: Pick<WorldGraph, 'settlements'>,
): { point: Vec3d; radius: number }[] {
  const { points, population, flags } = graph.settlements;
  const out: { point: Vec3d; radius: number }[] = [];
  for (let i = 0; i < population.length; i++) {
    const f = flags[i]!;
    if (!(f & (SETTLEMENT_PORT | SETTLEMENT_PILES))) continue;
    const port =
      f & SETTLEMENT_PORT ? HAVEN.port * builtUpRadius(population[i]!) + HAVEN.beyond : 0;
    out.push({
      point: new Vec3d(points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!),
      radius: Math.max(port, f & SETTLEMENT_PILES ? HAVEN.piles : 0),
    });
  }
  return out;
}

/** Urban radius (m) of a settlement: about 3.2 km at 100,000 people. */
export function urbanRadius(population: number): number {
  return builtUpRadius(population);
}

/**
 * A clearing that lies on no road or path segment. A road's own clearing keeps the ground cover to
 * the road profile (`profileKeepsOff`) instead of the whole clearing. A path's has a thinning band
 * besides (WP-2.6, P-016, PATH_CLEARING): trees stand wholly outside its clearing, and between it
 * and the band's end every tree of hash above the band's share is removed — thinned, not cleared,
 * so a path through woods keeps its cover. `thinnedTree` decides by the direction's own hash, so
 * the same tree always keeps or goes.
 */
export interface Clearing {
  /** Circle (a = b) or capsule (segment a–b) with half-width `r` (m). */
  a: Vec3d;
  b: Vec3d;
  r: number;
  /** Roads and pavement (no buildings either), as opposed to built-up areas. */
  paved: boolean;
  /**
   * A bridge's footprint (WP-2.101b), or what a site keeps free of trees alone: trees keep off it, the ground cover does not (`keepsOff`
   * with a cover class lets it stand), so grass grows between the piers.
   */
  under?: boolean;
}

/**
 * Trees keep this far (m) beyond a bridge's widest masonry or timber, their crowns' reach
 * (WP-2.101b, D-654): the forest is cleared under the kit's footprint, as along a road.
 */
export const BRIDGE_CLEARING = 5;
/**
 * A rope bridge has nothing under its deck: trees keep off it only where its deck stands
 * less than this (m) over the ground, the tallest crown and a margin. Tuning value.
 */
export const ROPE_CLEARING_HEIGHT = 45;

/**
 * The marks' clearings (WP-2.6, P-016): what stands beside a path. Trees keep wholly
 * `clear` m beyond the path's edge and are thinned out to `to` m of its center, each by
 * `share`; the ground cover keeps off the path by its profile (`profileKeepsOff`), so the
 * walked line is bare and grass grows at its ragged edge. Tuning values.
 */
export const PATH_CLEARING = {
  footpath: { clear: 0.35, thin: { to: 2.2, share: 0.7 } },
  trail: { clear: 0.2, thin: { to: 1.2, share: 0.45 } },
  // A cart needs room for its load and its ox (WP-2.191a).
  track: { clear: 0.9, thin: { to: 3.6, share: 0.6 } },
  // Nobody keeps an old road clear (WP-3.8b): the young wood stands up to its bed.
  old: { clear: 0.5, thin: { to: 5, share: 0.6 } },
} as const;

/**
 * How far (m) a track's ruts fade out before a settlement, where carts turn off to the houses, and
 * their strength at its very end. A segment's width carries it: a track's is `FORMATION_HALF_WIDTH`'s
 * where the ruts are worn in full.
 */
const TRACK_FADE = { over: 18, end: 0.1 };

/** The most a track's paint turns from one chord to the next (rad) where its line bends. */
const TRACK_TURN = (6 * Math.PI) / 180;

/**
 * A track's line as it is painted: a smooth curve from the middle of each leg to the middle of the
 * next by the corner between them, for a cart cuts no corner and a rut shows every one. The ends stay.
 */
export function roundedTrack(points: readonly Vec3d[]): Vec3d[] {
  if (points.length < 3) return [...points];
  const out = [points[0]!];
  const mid = (a: Vec3d, b: Vec3d) => a.clone().add(b).normalize();
  for (let i = 1; i + 1 < points.length; i++) {
    const c = points[i]!;
    const a = i === 1 ? points[0]! : mid(points[i - 1]!, c);
    const b = i + 2 === points.length ? points[i + 1]! : mid(c, points[i + 1]!);
    const [u, v] = [c.clone().sub(a), b.clone().sub(c)];
    const cos = u.dot(v) / Math.max(u.length() * v.length(), 1e-30);
    const turn = Math.acos(Math.max(-1, Math.min(1, cos)));
    const n = Math.max(1, Math.ceil(turn / TRACK_TURN));
    for (let q = 1; q <= n; q++) {
      const t = q / n;
      out.push(
        a
          .clone()
          .scale((1 - t) * (1 - t))
          .addScaled(c, 2 * t * (1 - t))
          .addScaled(b, t * t)
          .normalize(),
      );
    }
  }
  return out;
}

/** A paint chord skips stored points while it stays this close to them (m). */
const PATH_CHORD = 0.25;
/** Longest paint segment a run of stored points merges into (m). */
const PATH_CHORD_MAX = 120;

/**
 * The paint chords of a path's points `o` to `e` − 1: from the first point on, each chord goes on
 * while the next point keeps within PATH_CHORD of the plane through it and it stays shorter than
 * PATH_CHORD_MAX. `kind` gives what the stretch from a point to the next is, −1 where it is not
 * drawn; a chord keeps to one kind.
 */
function pathChords(
  o: number,
  e: number,
  kind: (i: number) => number,
  at: (i: number, out: Vec3d) => void,
  radius: number,
  visit: (a: Vec3d, b: Vec3d, kind: number) => void,
): void {
  const pa = new Vec3d();
  const pb = new Vec3d();
  const pc = new Vec3d();
  const nrm = new Vec3d();
  let i = o;
  while (i + 1 < e) {
    const own = kind(i);
    if (own < 0) {
      i++;
      continue;
    }
    at(i, pa);
    let j = i + 1;
    while (j + 1 < e && kind(j) === own) {
      at(j, pb);
      at(j + 1, pc);
      nrm.copy(pa).cross(pb);
      const dev = Math.asin(Math.min(1, Math.abs(pc.dot(nrm) / nrm.length()))) * radius;
      const len = Math.acos(Math.max(-1, Math.min(1, pa.dot(pc)))) * radius;
      if (dev > PATH_CHORD || len > PATH_CHORD_MAX) break;
      j++;
    }
    at(j, pb);
    visit(pa, pb, own);
    i = j;
  }
}

/**
 * Where a goat path bends, feet cut the corner and wear a place to turn. Where it turns by more than
 * `from` (rad), up to in full at `to`, its paint is drawn round the bend, `off` m inside the walked
 * corner (at `from`, at `to`), and up to `more` m wider to either side in the middle of the
 * curve, so that the corner lies in the worn ground. A leg shorter than `apart` m has bends too
 * close for that: its bends grow less wide, and the path keeps its width from one to the next. Every
 * pixel of a tile measures its way to each chord on it, so the bends are drawn with few.
 */
const TURNING_PLACE = {
  from: (25 * Math.PI) / 180,
  to: (70 * Math.PI) / 180,
  off: [0.12, 0.6],
  more: 0.2,
  apart: [6, 12],
  /** The most of a leg that a bend takes, and how much one chord of it turns (rad). */
  leg: 0.45,
  chord: Math.PI / 6,
} as const;

/** A paint chord of a walked line: its ends, a footpath or not, and what each end is wider by (m). */
export interface WalkChord {
  a: Vec3d;
  b: Vec3d;
  foot: boolean;
  wider: readonly [number, number];
}

/** Draws the bends of a goat path's chords, each beginning where the one before ends, as turning places. */
export function withTurningPlaces(chords: readonly WalkChord[], radius: number): WalkChord[] {
  const { from, to, off, more, apart, leg, chord } = TURNING_PLACE;
  const ways = chords.map(({ a, b }) => b.clone().addScaled(a, -1).scale(radius));
  const lengths = ways.map((w) => w.length());
  const out: WalkChord[] = [];
  /** Where the leg begins, past the last bend. */
  let start: Vec3d | null = null;
  chords.forEach((c, k) => {
    const a: Vec3d = start ?? c.a;
    start = null;
    const next = chords[k + 1];
    const [l, m] = [lengths[k]!, lengths[k + 1] ?? 0];
    const cos = next ? ways[k]!.dot(ways[k + 1]!) / Math.max(1e-9, l * m) : 1;
    const turn = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (!next || turn <= from || c.foot || next.foot) {
      out.push({ ...c, a });
      return;
    }
    const full = Math.min(1, (turn - from) / (to - from));
    const room = (Math.min(l, m) - apart[0]) / (apart[1] - apart[0]);
    const wider = more * full * Math.min(1, Math.max(0, room));
    const inside = off[0] + (off[1] - off[0]) * full;
    // The curve whose middle is `inside` m inside the corner leaves the legs so far from it.
    const reach = Math.min((2 * inside) / Math.sin(turn / 2), leg * Math.min(l, m));
    const into = c.b
      .clone()
      .addScaled(ways[k]!, -reach / l / radius)
      .normalize();
    const away = c.b
      .clone()
      .addScaled(ways[k + 1]!, reach / m / radius)
      .normalize();
    out.push({ ...c, a, b: into });
    const n = Math.ceil(turn / chord);
    const width = (t: number) => wider * (1 - Math.abs(2 * t - 1));
    let last = into;
    for (let q = 1; q <= n; q++) {
      const t = q / n;
      const p =
        q === n
          ? away
          : into
              .clone()
              .scale((1 - t) * (1 - t))
              .addScaled(c.b, 2 * t * (1 - t))
              .addScaled(away, t * t)
              .normalize();
      out.push({ ...c, a: last, b: p, wider: [width((q - 1) / n), width(t)] });
      last = p;
    }
    start = away;
  });
  return out;
}

/** What a paint chord is worn by: hooves, feet or wheels. */
type Wear = 'trail' | 'footpath' | 'track' | 'old';
/** Paints a `WalkChord` by its parts. A world has some 600,000: none is an object that is kept. */
type Paint = (
  a: Readonly<Vec3d>,
  b: Readonly<Vec3d>,
  wear: Wear,
  wider: WalkChord['wider'],
) => void;
const WEAR_CODE: Record<Wear, number> = {
  trail: roadCode(RoadSurface.Trail),
  footpath: roadCode(RoadSurface.Footpath),
  track: TRACK_CODE,
  old: OLD_CODE,
};
const PLAIN: WalkChord['wider'] = [0, 0];

/** A line walked in stretches, as a trail up a peak is laid (`LaidTrail`, WP-2.124a). */
export interface WalkedLine {
  /** Unit directions. */
  points: Float64Array;
  /** Per point whether the way on to the next is a footpath (1) or a goat path (0). */
  soft: Uint8Array;
}

/** The line of a road nobody keeps up (WP-3.8b). */
export interface OldLine {
  /** Unit directions. */
  points: Float64Array;
  /** Per point how much is left of the road there, 0 (nothing: not drawn) to 1. */
  left: Float32Array;
}

/** Clearings indexed by level-CLEARING_LEVEL tile, for tree placement. */
export const CLEARING_LEVEL = 6;
/**
 * `isClear` looks among the clearings near a cell of this level, about 380 m wide, and not through
 * the thousands of its 12 km tile: placement and the canopy's lanes ask it for every tree and vertex.
 */
const CLEAR_CELL = { level: 11, extra: 60, kept: 4096 } as const;

/**
 * The tree clearings of one mouth of `t` (WP-2.83a, D-471): the face's capsule — a little
 * out, `PORTAL_CLEARING_DEPTH` into the hill — and, where the mouth has a cutting, its own
 * pieces out to the cut's end, so no tree stands on the ramp the re-cut opened as the
 * mouth's face (Niklas, 2026-12-11: trees on the entrance ramp).
 */
export function mouthClearings(
  t: TunnelRecord,
  end: 0 | 1,
  R: number,
): { a: Vec3d; b: Vec3d; r: number }[] {
  const dir = end === 0 ? 1 : -1;
  const face = t.portals[end];
  const out = [
    {
      a: tunnelPoint(t, face - dir * 6, R).normalize(),
      b: tunnelPoint(t, face + dir * PORTAL_CLEARING_DEPTH, R).normalize(),
      r: t.halfWidth + PORTAL_CLEARING,
    },
  ];
  const ap = t.approaches[end];
  for (let q = 0; ap && q + 1 < ap.points.length; q++)
    out.push({ a: ap.points[q]!, b: ap.points[q + 1]!, r: t.halfWidth + PORTAL_CLEARING });
  return out;
}

/** The eight directions a clearing's reach is tried in, counterclockwise from east. */
const EIGHT_COS = Array.from({ length: 8 }, (_, k) => Math.cos((k / 8) * 2 * Math.PI));
const EIGHT_SIN = Array.from({ length: 8 }, (_, k) => Math.sin((k / 8) * 2 * Math.PI));
/** What a clearing's id names: a road's or a path's segment, a road segment's bank, or an object. */
const CLEARING_KIND = { road: 0, path: 1, bank: 2, other: 3 } as const;
const CLEAR_SCRATCH = { mid: new Vec3d(), east: new Vec3d(), north: new Vec3d(), q: new Vec3d() };

export class InfraScene {
  readonly segments: RiverSegments;
  /**
   * The banks' exposure (WP-2.95b, D-589 (c)): per road segment of `segments`,
   * EXPOSURE_SEGMENT_WORDS values (`packSegment`, all zero where the road has no aligned
   * corridor), and the corridors' records (EXPOSURE_RECORD_WORDS each); null without an exposure.
   */
  exposure: { segments: Float32Array; records: Float32Array } | null = null;
  /** The alignment's point at each road segment's first end (−1 for none). */
  private readonly segPoint: Int32Array;
  /** Per road segment its road's index, and per road its class: `roadsInTile`'s stretches. */
  private readonly segRoad: Int32Array;
  private readonly roadClasses: readonly number[];
  private readonly alignments: Alignments | null;
  /** Per track of the graph which of its ends lie at a settlement (`tracksAtSettlements`). */
  private readonly trackEnds: Uint8Array;
  /**
   * The paths' paint segments (WP-2.6): the record's footpaths and trails, thinned runs of
   * their stored points, off their footbridges' spans. The roads' `segments` stay the
   * roads' alone, so their tables and paint are unchanged by the paths beside them. `addWalks`
   * puts what is laid after the world is shown behind them.
   */
  pathSegments: RiverSegments;
  /**
   * Room the terrain's tables keep behind the paths (`PathTables`): for the trails up the peaks
   * alone, or for paths still to be laid too (`roomForPaths`), set before the terrain takes the world.
   */
  pathRoom: PathRoom | null = null;
  /**
   * The terrain's openings: the tunnels' mouths (`tunnelMouthSegments`, plugs 0 to twice the
   * tunnels' count less one), then the sites added (`addSites`), each its own plug.
   */
  openings: Openings;
  /** The opening sites added (`addSites`), and their plugs. */
  readonly openingSites: { site: OpeningSite; plug: number }[] = [];
  private nextPlug: number;
  readonly lights: Float32Array;
  /** The hamlets' ground, records of the same shape in the settlements' order (P-065). */
  readonly hamlets: Float32Array;
  /** The first hamlet's index among the settlements. */
  readonly firstHamlet: number;
  /**
   * Towns' urban extent radii (m), URBAN_VERTICES per town at evenly spaced
   * bearings counterclockwise from east, indexed from the
   * light records; capped so the patch stays inside the light's tile lists.
   */
  readonly outlines: Float32Array;
  readonly sites: BuiltSite[] = [];
  /** The harbors' and the pile villages' waters, which the sea's waves keep out of. */
  readonly havens: { point: Vec3d; radius: number }[];
  /**
   * Roads and spurs as drawn (smoothed, or along their alignments), unit directions xyz,
   * with their class: what settlement plans take as their arterials, so houses keep
   * off the road the terrain shows.
   */
  readonly roadLines: { points: Float64Array; roadClass: number }[] = [];
  /** The urban ground's pattern per light record, 4 floats each (`UrbanInfo`). */
  readonly townInfo: Float32Array;
  /** Habitability per coarse cell and that grid's resolution, for the rural glow. */
  readonly habitability: Uint8Array;
  readonly habitabilityResolution: number;
  /**
   * The clearings by level-CLEARING_LEVEL tile (`tileNumberAt`), as ids: 4 times an index plus its
   * kind (CLEARING_KIND). A world has over a million, one or two a stretch of road or path: a road's,
   * a path's and a bank's are read from the segments' own arrays, and only the rest are objects
   * (WP-2.153: as objects they took 300 MB of a phone's page).
   */
  private readonly clearings = new Map<number, number[]>();
  /** The clearings within `CLEAR_CELL.extra` m of a fine cell, in their tile's order, by cell. */
  private readonly clearCells = new Map<number, number[]>();
  /** The banks' clearing half-widths (m) per road segment, once an exposure is set. */
  private bankRadius: Float64Array | null = null;
  /** The clearings that lie on no segment: bridges, tunnel mouths, towns and sites. */
  private readonly otherClearings: Clearing[] = [];
  /** Towns and industry by level-CLEARING_LEVEL tile, for the canopy shell. */
  private readonly builtTiles = new Map<number, BuiltSite[]>();
  /** The road stretches by level-ROAD_TILE_LEVEL tile, built when first asked for. */
  private roadTiles: Map<number, RoadStretch[]> | null = null;

  constructor(
    graph: WorldGraph,
    readonly radius: number,
    alignments: Alignments | null = null,
    /** Each portal's hole reach (`seamHoles`, WP-2.96b): its openings are cut to it. */
    holes?: ArrayLike<number>,
    /** Towns that pave no road: the dry lands' (WP-2.210). */
    unpaved?: (settlement: number) => boolean,
  ) {
    this.alignments = alignments;
    this.trackEnds = tracksAtSettlements(graph);
    this.havens = havensOf(graph);
    this.habitability = graph.habitability;
    this.habitabilityResolution = graph.resolution;
    const segs: number[] = [];
    const codes: number[] = [];
    // The alignment's point at each road segment's first end (−1 off the alignments), for the
    // banks' exposure.
    const segPoint: number[] = [];
    // Cobbles near towns and cities (Niklas, 2026-11-30): a stretch whose middle lies within
    // COBBLE_RANGE of a town's or city's center is paved, whatever its road's surface beyond.
    const cobbleSites: { c: Vec3d; r: number }[] = [];
    // Within the same reach of an earthen town a road is the dust its lanes are.
    const dustSites: typeof cobbleSites = [];
    {
      const st = graph.settlements;
      for (let i = 0; i < st.cells.length; i++) {
        const kind = settlementKind(st.population[i]!);
        if (kind !== 'town' && kind !== 'city') continue;
        (unpaved?.(i) ? dustSites : cobbleSites).push({
          c: new Vec3d(st.points[i * 3]!, st.points[i * 3 + 1]!, st.points[i * 3 + 2]!),
          r: COBBLE_RANGE[kind] / radius,
        });
      }
    }
    const mid = new Vec3d();
    const near = (sites: typeof cobbleSites): boolean =>
      sites.some((s) => mid.distanceTo(s.c) < s.r);
    const surfaceAt = (a: Vec3d, b: Vec3d, own: RoadSurface): RoadSurface => {
      mid.copy(a).add(b).normalize();
      if (near(cobbleSites)) return RoadSurface.Paved;
      return own < RoadSurface.Dirt && near(dustSites) ? RoadSurface.Dirt : own;
    };
    let roadIndex = 0;
    // Aligned links replace the coarse polylines they align.
    const aligned = alignments ? linksByLine(alignments, NETWORK.Road) : null;
    const faced = alignments ? causewayFill(alignments) : null;
    // The carved tunnels, and the road points in the walled cuttings before their portals:
    // the cuttings pave their own floors, so the road's paint stops where they begin (it is
    // drawn by distance alone, and would paint the hillside over a cutting).
    const tunnels = alignments ? tunnelRecords(alignments) : [];
    const inCutting = new Map<number, Vec3d>();
    if (alignments)
      for (const t of tunnels)
        for (const end of [0, 1] as const) {
          const c = cuttingPoints(alignments, t, end);
          if (c) for (const i of c.inside) inCutting.set(i, c.outer);
        }
    const segRoad: number[] = [];
    const roadClasses: number[] = [];
    const va = new Vec3d();
    const vb = new Vec3d();
    const addRoads = (r: RoadNetwork) => {
      for (let k = 0; k < r.count; k++) {
        const w = ROAD_WIDTH[r.roadClass[k]!]!;
        const surface = r.surface[k]! as RoadSurface;
        const road = roadIndex++;
        roadClasses.push(r.roadClass[k]!);
        const link = aligned?.get(k);
        let sm: number[][];
        // Segment i → i + 1 is drawn on the ground unless a bridge or tunnel carries it, its
        // banks faced in stone on a causeway.
        let onGround = (_i: number) => true;
        let fill = (_i: number) => 0;
        let pointOf = (_i: number) => -1;
        if (link !== undefined && alignments) {
          const o = alignments.offsets[link]!;
          pointOf = (i) => o + i;
          const n = alignments.offsets[link + 1]! - o;
          const p = new Vec3d();
          sm = [];
          for (let i = 0; i < n; i++) {
            alignedPoint(alignments, link, o + i, p);
            sm.push([p.x, p.y, p.z, w]);
          }
          // Bridges carry the road on the kit's decks; tunnels carry it underground; the walled
          // cuttings before portals pave their own floors.
          const under = (q: number) =>
            inCutting.has(q) || alignments.structure[q] === STRUCTURE.Tunnel;
          onGround = (i) =>
            alignments.structure[o + i + 1] === STRUCTURE.Corridor &&
            alignments.structure[o + i] !== STRUCTURE.Sea &&
            !(under(o + i) && under(o + i + 1));
          // A segment that enters a cutting ends where the cutting begins: its point inside.
          for (let i = 0; i < n; i++) {
            const outer = inCutting.get(o + i);
            const open = (q: number) => q >= o && q < o + n && !under(q);
            if (outer && (open(o + i - 1) || open(o + i + 1)))
              sm[i] = [outer.x, outer.y, outer.z, w];
          }
          fill = (i) => segmentFill(faced!, o + i);
        } else {
          const pts: number[][] = [];
          for (let p = r.offsets[k]!; p < r.offsets[k + 1]!; p++) {
            pts.push([r.points[p * 3]!, r.points[p * 3 + 1]!, r.points[p * 3 + 2]!, w]);
          }
          sm = chaikin(pts, 3);
        }
        const flat = Float64Array.from(sm.flatMap((q) => [q[0]!, q[1]!, q[2]!]));
        this.roadLines.push({ points: flat, roadClass: r.roadClass[k]! });
        for (let i = 0; i + 1 < sm.length; i++) {
          const a = sm[i]!;
          const b = sm[i + 1]!;
          if (!onGround(i)) continue;
          va.set(a[0]!, a[1]!, a[2]!);
          vb.set(b[0]!, b[1]!, b[2]!);
          this.indexClearing(va, vb, w / 2 + ROAD_CLEARING, CLEARING_KIND.road, segPoint.length);
          segs.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, w, w);
          segPoint.push(pointOf(i));
          segRoad.push(road);
          codes.push(roadCode(surfaceAt(va, vb, surface), fill(i)));
        }
      }
    };
    addRoads(graph.roads);
    this.pathSegments = { count: 0, data: new Float64Array(0), codes: new Uint8Array(0) };
    if (alignments) {
      this.appendPaths((paint) => this.chordsOf(alignments, paint));
      this.clearBridges(alignments);
    }
    // Tunnel portals: no trees, cover or buildings on the portal, over its headwall, or on
    // the cutting the re-cut opened before it (D-471).
    this.openings = tunnelMouthSegments(tunnels, radius, holes);
    this.nextPlug = 2 * tunnels.length;
    for (const t of tunnels) {
      for (const end of [0, 1] as const) {
        for (const c of mouthClearings(t, end, radius)) this.clear(c.a, c.b, c.r, true);
      }
    }

    const lights: number[] = [];
    const outlines: number[] = [];
    // The urban ground's pattern per light record: angle, spacing, seed, 0.
    const info: number[] = [];
    this.segments = {
      count: segs.length / 8,
      data: Float64Array.from(segs),
      codes: Uint8Array.from(codes),
    };
    this.segPoint = Int32Array.from(segPoint);
    this.segRoad = Int32Array.from(segRoad);
    this.roadClasses = roadClasses;

    const s = graph.settlements;
    const bearings = mainRoadBearings(graph);
    // Towns, cities and villages; hamlets show no built-up ground until their clusters (WP-2.4).
    const built = hamletStart(s);
    for (let i = 0; i < built; i++) {
      const p = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
      const pop = s.population[i]!;
      const r = urbanRadius(pop);
      // Buildings fill the town's urban extent polygon.
      let outline: Float32Array | undefined;
      const u = graph.urban?.points;
      if (u && u.length >= (i + 1) * URBAN_VERTICES * 3) {
        outline = new Float32Array(URBAN_VERTICES);
        for (let k = 0; k < URBAN_VERTICES; k++) {
          const o = (i * URBAN_VERTICES + k) * 3;
          const dot = p.x * u[o]! + p.y * u[o + 1]! + p.z * u[o + 2]!;
          outline[k] = Math.acos(Math.min(1, dot)) * radius;
        }
      }
      this.sites.push({
        kind: 'town',
        point: p,
        radius: outline ? Math.max(...outline) : r,
        population: pop,
        heading: 0,
        key: `town-${i}`,
        outline,
      });
      this.clear(p, p, 0.6 * r, false);
      this.indexBuilt(this.sites[this.sites.length - 1]!);
      let shape = 0;
      if (outline) {
        shape = outlines.length / URBAN_VERTICES + 1;
        for (const o of outline) outlines.push(Math.min(o, 2 * r + OUTLINE_REACH));
      }
      lights.push(
        p.x,
        p.y,
        p.z,
        2 * r,
        Math.min(1.2, 0.3 + Math.sqrt(pop / 7e5)),
        r,
        BUILT_TOWN,
        shape,
      );
      const grid: UrbanInfo = {
        angle: foldGridAngle(bearings.get(s.cells[i]!) ?? blockHash(i, 0, 0x2f1) * Math.PI),
        spacing: urbanSpacing(pop),
        seed: (Math.imul(i + 1, 0x9e37) >>> 0) & 0xffffff,
      };
      info.push(grid.angle, grid.spacing, grid.seed, 0);
      this.sites[this.sites.length - 1]!.grid = grid;
    }
    this.lights = Float32Array.from(lights);
    this.firstHamlet = built;
    this.hamlets = new Float32Array((s.population.length - built) * 8);
    for (let i = built; i < s.population.length; i++)
      this.hamlets.set(
        [...s.points.subarray(i * 3, i * 3 + 3), 1, 0, HAMLET_DISC, BUILT_HAMLET, 0],
        (i - built) * 8,
      );
    this.townInfo = Float32Array.from(info);
    this.outlines = Float32Array.from(outlines.length ? outlines : [0]);
  }

  /**
   * Cuts the tunnels' mouths' openings to their seams' holes (`seamHoles`, WP-2.96b), keeping the
   * sites added; before the terrain takes the world.
   */
  setTunnelHoles(holes: ArrayLike<number>): void {
    const tunnels = this.alignments ? tunnelRecords(this.alignments) : [];
    const list = new OpeningList().append(tunnelMouthSegments(tunnels, this.radius, holes));
    for (const { site, plug } of this.openingSites) siteOpenings(site, this.radius, plug, list);
    this.openings = list.build();
  }

  /**
   * Adds openings at `sites` (mouths in slopes, shafts), each with its own plug, and keeps trees,
   * cover and buildings off them as off a portal; before the terrain takes the world. Nothing
   * in the world makes such sites yet (WP-2.37, phase 4): the previews place samples. Returns
   * their plugs.
   */
  addSites(sites: readonly OpeningSite[]): number[] {
    const list = new OpeningList().append(this.openings);
    const plugs: number[] = [];
    const R = this.radius;
    for (const site of sites) {
      const plug = this.nextPlug++;
      siteOpenings(site, R, plug, list);
      this.openingSites.push({ site, plug });
      plugs.push(plug);
      if (site.kind === 'shaft') {
        this.clear(site.at, site.at, site.radius + PORTAL_CLEARING, true);
      } else {
        const a = site.at
          .clone()
          .addScaled(site.axis, -(site.apron + 6) / R)
          .normalize();
        const b = site.at
          .clone()
          .addScaled(site.axis, PORTAL_CLEARING_DEPTH / R)
          .normalize();
        this.clear(a, b, site.halfWidth + PORTAL_CLEARING, true);
      }
    }
    this.openings = list.build();
    return plugs;
  }

  /**
   * Sets the exposure block of the road segments (WP-2.95b), once, before the terrain and the
   * layers read the scene; and the banks' clearings: trees, the
   * canopy shell and the cover keep off each bank and `EXPOSURE.crown` m beyond its crest or toe
   * (no tree leans over a cut), from the bank's reach at the segment's ends (`bankReach`).
   */
  setExposure(ex: RoadExposure | null): void {
    const al = this.alignments;
    if (this.exposure || !ex || !al) return;
    const segs = this.segments.data;
    const segPoint = this.segPoint;
    const n = segPoint.length;
    const out = new Float32Array(n * EXPOSURE_SEGMENT_WORDS);
    const W = EXPOSURE_SEGMENT_WORDS;
    const banks = (this.bankRadius = new Float64Array(n));
    const a = new Vec3d();
    const b = new Vec3d();
    for (let k = 0; k < n; k++) {
      const p = segPoint[k]!;
      if (p < 0 || !packSegment(ex, p, al.ground, out, k * W)) continue;
      const o = k * W;
      const rec = ex.records;
      const ro = (out[o + 6]! - 1) * EXPOSURE_RECORD_WORDS;
      const older = rec[ro + 12]!;
      const carved = rec[ro + RECORD_FILL + 5]! > 0;
      const reach = (end: 0 | 1) =>
        bankReach(
          out[o + end]!,
          out[o + 2 + end]!,
          carved ? out : null,
          o + 8 + end * 8,
          older > 0 ? older : 1,
          rec[ro + RECORD_FILL]! / (older > 0 ? older : 1),
          rec[ro + RECORD_FILL + 1]! / (older > 0 ? older : 1),
        );
      const bank = Math.max(reach(0), reach(1));
      if (bank <= 0) continue;
      const s = k * 8;
      a.set(segs[s]!, segs[s + 1]!, segs[s + 2]!);
      b.set(segs[s + 3]!, segs[s + 4]!, segs[s + 5]!);
      const r = (banks[k] = rec[ro + RECORD_FILL + 2]! + bank + EXPOSURE.crown);
      this.indexClearing(a, b, r, CLEARING_KIND.bank, k);
    }
    this.exposure = { segments: out, records: ex.records };
  }

  /**
   * Adds lines walked after the world was shown behind the paths, with their clearings: the trails up
   * the peaks (WP-2.124a) and `paths`, a part of the world's footpaths and game trails laid since
   * (WP-2.174b, `PathLayer.take`), drawn as the record's own are. Gives the first segment added: the
   * layers that read the paths take them from there (`WorldScene.addWalks`).
   */
  addWalks(
    lines: readonly WalkedLine[],
    paths: Alignments | null = null,
    old: readonly OldLine[] = [],
  ): number {
    if (paths) this.clearBridges(paths);
    return this.appendPaths((paint) => {
      if (paths) this.chordsOf(paths, paint);
      for (const line of old) this.oldChords(line, paint);
      for (const { points, soft } of lines) {
        const chords: WalkChord[] = [];
        pathChords(
          0,
          points.length / 3,
          (i) => soft[i]!,
          (i, out) => void out.set(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!),
          this.radius,
          (a, b, isFoot) =>
            chords.push({ a: a.clone(), b: b.clone(), foot: isFoot > 0, wider: [0, 0] }),
        );
        for (const { a, b, foot, wider } of withTurningPlaces(chords, this.radius))
          paint(a, b, foot ? 'footpath' : 'trail', wider);
      }
    });
  }

  /**
   * The paths' marks (WP-2.6): a record's path links, off their footbridges' spans, as merged paint
   * segments: a chord skips stored points while it keeps within PATH_CHORD m of them, so a contouring
   * path costs the fragment shader a fraction of its points.
   */
  private chordsOf(al: Alignments, paint: Paint): void {
    const footpath = CLASS_KEYS.indexOf('footpath');
    for (const k of linksByLine(al, NETWORK.Path).values()) {
      const o = al.offsets[k]!;
      const e = al.offsets[k + 1]!;
      const foot = al.cls[o]! === footpath;
      const corridor = (q: number) => al.structure[q] === STRUCTURE.Corridor;
      const drawn = (q: number) => (corridor(q) && corridor(q + 1) ? 0 : -1);
      const at = (q: number, p: Vec3d) => void alignedPoint(al, k, q, p);
      const wear = foot ? 'footpath' : 'trail';
      pathChords(o, e, drawn, at, this.radius, (a, b) => paint(a, b, wear, PLAIN));
    }
    for (const [line, k] of linksByLine(al, NETWORK.Track)) this.trackChords(al, k, line, paint);
  }

  /** An old road's marks: its line rounded as a track's is, each segment as wide as is left of it. */
  private oldChords({ points, left }: OldLine, paint: Paint): void {
    const half = FORMATION_HALF_WIDTH.old;
    const at = (q: number) => new Vec3d(points[q * 3]!, points[q * 3 + 1]!, points[q * 3 + 2]!);
    for (let q = 0; q + 1 < left.length; q++) {
      const [a, b] = [left[q]!, left[q + 1]!];
      if (a > 0 || b > 0) paint(at(q), at(q + 1), 'old', [half * (a - 1), half * (b - 1)]);
    }
  }

  /** Track `line`'s marks, link `k` of `al`: a path's chords, their ruts fading out at a settlement. */
  private trackChords(al: Alignments, k: number, line: number, paint: Paint): void {
    const R = this.radius;
    const [o, e] = [al.offsets[k]!, al.offsets[k + 1]!];
    const at = (q: number, p: Vec3d) => void alignedPoint(al, k, q, p);
    const [first, last] = [new Vec3d(), new Vec3d()];
    at(o, first);
    at(e - 1, last);
    const ends = this.trackEnds[line] ?? 0;
    const half = FORMATION_HALF_WIDTH.track;
    const { over, end } = TRACK_FADE;
    /** What a place's ruts lack of the full width (m), by how near a settlement's end it is. */
    const less = (p: Readonly<Vec3d>) => {
      let near = Infinity;
      if (ends & 1) near = p.distanceTo(first) * R;
      if (ends & 2) near = Math.min(near, p.distanceTo(last) * R);
      return half * (1 - end) * (Math.min(1, near / over) - 1);
    };
    const lerp = (a: Readonly<Vec3d>, b: Readonly<Vec3d>, t: number) =>
      new Vec3d(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t).normalize();
    const chord = (a: Vec3d, b: Vec3d) => {
      // The chord ends where the fade does, so that it takes no longer than it should.
      const long = a.distanceTo(b) * R;
      const cuts = [0, 1];
      if (ends & 1) cuts.push((over - a.distanceTo(first) * R) / long);
      if (ends & 2) cuts.push(1 - (over - b.distanceTo(last) * R) / long);
      const ts = cuts.filter((t) => t >= 0 && t <= 1).sort((s, t) => s - t);
      for (let i = 0; i + 1 < ts.length; i++) {
        const [p, q] = [lerp(a, b, ts[i]!), lerp(a, b, ts[i + 1]!)];
        if (ts[i + 1]! > ts[i]!) paint(p, q, 'track', [less(p), less(q)]);
      }
    };
    // On the ground alone: a footbridge carries the track over what it spans.
    for (let i = o; i + 1 < e; i++) {
      const run: Vec3d[] = [];
      for (; i < e && al.structure[i] === STRUCTURE.Corridor; i++) run.push(alignedPoint(al, k, i));
      const line = roundedTrack(run);
      for (let q = 1; q < line.length; q++) chord(line[q - 1]!, line[q]!);
    }
  }

  /**
   * Puts the chords that `draw` paints behind the paths' segments, each with its clearing, so the
   * walked line is bare of cover and the trees beside it thin. Gives the first segment added.
   */
  private appendPaths(draw: (paint: Paint) => void): number {
    const old = this.pathSegments;
    const first = old.count;
    const segs: number[] = [];
    const added: number[] = [];
    draw((a, b, wear, wider) => {
      const half = FORMATION_HALF_WIDTH[wear];
      segs.push(a.x, a.y, a.z, b.x, b.y, b.z, 2 * (half + wider[0]), 2 * (half + wider[1]));
      added.push(WEAR_CODE[wear]);
      const tune = PATH_CLEARING[wear];
      // `paved` like a road's clearing (Niklas, 2026-12-14: the grass carpet grew over a ford): the
      // carpet and the buildings heed only the built works' clearings.
      const r = Math.max(half + Math.max(wider[0], wider[1]) + tune.clear, tune.thin.to);
      this.indexClearing(a, b, r, CLEARING_KIND.path, first + added.length - 1);
    });
    const data = new Float64Array(old.data.length + segs.length);
    data.set(old.data);
    data.set(segs, old.data.length);
    const codes = new Uint8Array(first + added.length);
    codes.set(old.codes!);
    codes.set(added, first);
    this.pathSegments = { count: codes.length, data, codes };
    return first;
  }

  /**
   * The bridges' footprints (WP-2.101b, D-654): the road's and path's clearings stop at a bridge,
   * and the forest grew inside a valley bridge's arcades and poked out over its deck. Trees keep off
   * every bridge's widest part, its lower tiers' set-offs and its piers' pilasters, plus a crown's
   * reach; a rope bridge's only where its deck hangs low.
   */
  private clearBridges(al: Alignments): void {
    for (const rec of bridgeRecords(al)) {
      const line = rec.line;
      if (line.style === 'ford') continue;
      const W = BRIDGE_KIT[line.style].width(line.width);
      const widest =
        line.style === 'stone'
          ? W * (1 + STONE.setOff * (STONE.maxTiers - 1)) + STONE.pierProud
          : W;
      const r = widest / 2 + BRIDGE_CLEARING;
      for (let i = 0; i + 1 < line.points.length; i++) {
        if (
          line.style === 'rope' &&
          Math.min(line.deck[i]! - line.ground[i]!, line.deck[i + 1]! - line.ground[i + 1]!) >
            ROPE_CLEARING_HEIGHT
        )
          continue;
        this.clear(line.points[i]!.clone(), line.points[i + 1]!.clone(), r, false, true);
      }
    }
  }

  /** Keeps trees off a host's sites (`LaidSite.clear`); the caller has them placed anew. */
  keepClear(lines: readonly SiteClearing[]): void {
    for (const { a, b, reach, grown } of lines)
      this.clear(new Vec3d(...a), new Vec3d(...b), reach, true, grown);
  }

  /** Adds a clearing that lies on no segment. */
  private clear(a: Vec3d, b: Vec3d, r: number, paved: boolean, under?: boolean): void {
    const i = this.otherClearings.length;
    this.otherClearings.push(under ? { a, b, r, paved, under } : { a, b, r, paved });
    this.indexClearing(a, b, r, CLEARING_KIND.other, i);
  }

  /** Lists clearing `i` of `kind` under every tile within `r` m of a, b and their middle. */
  private indexClearing(
    a: Readonly<Vec3d>,
    b: Readonly<Vec3d>,
    r: number,
    kind: number,
    i: number,
  ): void {
    const reach = r / this.radius;
    const id = i * 4 + kind;
    const add = (key: number) => {
      const l = this.clearings.get(key);
      this.clearCells.clear();
      // The clearings come one at a time: one already in a tile's list is its last.
      if (!l) this.clearings.set(key, [id]);
      else if (l[l.length - 1] !== id) l.push(id);
    };
    const { mid, east, north, q } = CLEAR_SCRATCH;
    mid.copy(a).add(b).normalize();
    for (let e = 0; e < 3; e++) {
      const p = e === 0 ? a : e === 1 ? b : mid;
      // Most lie well inside a tile: the eight directions would name it again.
      const inside = tileNumberWithin(p, CLEARING_LEVEL, reach);
      if (inside >= 0) {
        add(inside);
        continue;
      }
      east.set(0, 1, 0).cross(p);
      if (east.length() < 1e-9) east.set(1, 0, 0);
      east.normalize();
      north.copy(p).cross(east);
      let last = -1;
      for (let k = -1; k < 8; k++) {
        q.copy(p);
        if (k >= 0)
          q.addScaled(east, reach * EIGHT_COS[k]!)
            .addScaled(north, reach * EIGHT_SIN[k]!)
            .normalize();
        const key = tileNumberAt(q, CLEARING_LEVEL);
        if (key === last) continue;
        last = key;
        add(key);
      }
    }
  }

  /**
   * Index a town or industry site under every level-CLEARING_LEVEL tile its built-up area
   * reaches, with room for `isBuiltUp`'s widening up to BUILT_INDEX_REACH − BUILT_REACH radii.
   */
  private indexBuilt(site: BuiltSite): void {
    const keys = new Set<number>([tileNumberAt(site.point, CLEARING_LEVEL)]);
    const { east, north } = localFrame(site.point);
    const reach = (BUILT_INDEX_REACH * site.radius) / this.radius;
    for (const ring of [0.25, 0.5, 0.75, 1]) {
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * 2 * Math.PI;
        const q = site.point
          .clone()
          .addScaled(east, ring * reach * Math.cos(ang))
          .addScaled(north, ring * reach * Math.sin(ang))
          .normalize();
        keys.add(tileNumberAt(q, CLEARING_LEVEL));
      }
    }
    for (const key of keys) {
      let l = this.builtTiles.get(key);
      if (!l) this.builtTiles.set(key, (l = []));
      l.push(site);
    }
  }

  /**
   * True if a unit direction lies within `extra` m of a town's or industry's built-up
   * patch as the shell cuts it (the outline or disk at its widest edge noise), so the
   * shell can slope down before it. `extra` beyond about 0.8 site radii may miss a site
   * indexed under a neighboring tile (BUILT_INDEX_REACH).
   */
  isBuiltUp(d: Readonly<Vec3d>, extra = 0): boolean {
    const list = this.builtTiles.get(tileNumberAt(d, CLEARING_LEVEL));
    if (!list) return false;
    for (const s of list) {
      const dist = Math.acos(Math.min(1, s.point.dot(d))) * this.radius;
      if (dist > BUILT_REACH * s.radius + extra) continue;
      const r = s.outline ? OUTLINE_CUT * townRadiusToward(s, d) : BUILT_REACH * s.radius;
      if (dist < r + extra) return true;
    }
    return false;
  }

  /**
   * The road stretches that pass through a level-ROAD_TILE_LEVEL tile (by its key string), indexed
   * at the first call: the previews ask, the app does not.
   */
  roadsInTile(key: string): readonly RoadStretch[] {
    this.roadTiles ??= this.indexRoads();
    return this.roadTiles.get(tileNumber(parseTileKey(key))) ?? [];
  }

  /**
   * The stretches by the tiles their road reaches: along it, and 40 m to either side, so a stretch
   * whose road runs along a tile's edge is found from the tile next door too.
   */
  private indexRoads(): Map<number, RoadStretch[]> {
    const out = new Map<number, RoadStretch[]>();
    const { data } = this.segments;
    const across = new Vec3d();
    const along = new Vec3d();
    const beside = new Vec3d();
    for (let k = 0; k < this.segRoad.length; k++) {
      const o = k * 8;
      const a = new Vec3d(data[o]!, data[o + 1]!, data[o + 2]!);
      const b = new Vec3d(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      const road = this.segRoad[k]!;
      const stretch: RoadStretch = { a, b, road, roadClass: this.roadClasses[road]! };
      const steps = Math.max(1, Math.ceil((a.distanceTo(b) * this.radius) / 300));
      across.copy(a).cross(along.copy(b).sub(a)).normalize();
      for (let q = 0; q <= steps; q++) {
        along
          .copy(a)
          .scale(1 - q / steps)
          .addScaled(b, q / steps)
          .normalize();
        for (let side = -1; side <= 1; side++) {
          beside
            .copy(along)
            .addScaled(across, (side * 40) / this.radius)
            .normalize();
          const key = tileNumberAt(beside, ROAD_TILE_LEVEL);
          const l = out.get(key);
          if (!l) out.set(key, [stretch]);
          else if (l[l.length - 1] !== stretch) l.push(stretch);
        }
      }
    }
    return out;
  }

  /**
   * True if a unit direction lies in a clearing: no trees; with `pavedOnly`, no
   * buildings. `extra` widens every clearing by that many meters. With `cover`, a road's
   * clearing keeps that class of ground cover off by the road profile instead
   * (`profileKeepsOff`: grass on a dirt road's median and the verges, flowers and pebbles from
   * the grass verge out, tall cover off the whole clearing widened by `extra`).
   */
  isClear(d: Readonly<Vec3d>, pavedOnly = false, extra = 0, cover?: CoverClass): boolean {
    const list =
      extra <= CLEAR_CELL.extra
        ? this.clearingsNear(d)
        : this.clearings.get(tileNumberAt(d, CLEARING_LEVEL));
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const id = list[i]!;
      if (pavedOnly && !this.isPaved(id)) continue;
      if (this.keepsOff(id, d, extra, cover)) return true;
    }
    return false;
  }

  /** The clearings of `d`'s tile that come within `CLEAR_CELL.extra` m of its fine cell. */
  private clearingsNear(d: Readonly<Vec3d>): readonly number[] {
    const key = tileNumberAt(d, CLEAR_CELL.level);
    let near = this.clearCells.get(key);
    if (near) return near;
    const all = this.clearings.get(tileNumberAt(d, CLEARING_LEVEL)) ?? [];
    const { c, angle } = tileCap(tileForDirection(d, CLEAR_CELL.level));
    const reach = angle * this.radius + CLEAR_CELL.extra + 1;
    near = all.filter((id) => this.inClearing(id, c, reach));
    if (this.clearCells.size >= CLEAR_CELL.kept) this.clearCells.clear();
    this.clearCells.set(key, near);
    return near;
  }

  /**
   * Whether a path thins a tree out at `d` (WP-2.6, P-016): within a path's thin band but
   * outside its full clearing, every tree whose hash lies below the band's share goes —
   * thinned, not cleared, so woods keep their cover over a walked line. The hash is of the
   * direction's own lattice cell, so neighbors decide in clumps and the same tree always
   * keeps or goes, however often the tiles rebuild.
   */
  thinnedTree(d: Readonly<Vec3d>): boolean {
    const list = this.clearingsNear(d);
    // The direction quantized to cells a few meters across: neighbors decide together,
    // as pockets — a thinned path shows gaps, not a picket line.
    const q = 1 << 20;
    const h = blockHash(Math.round(d.x * q), Math.round(d.y * q), Math.round(d.z * q));
    for (let i = 0; i < list.length; i++) {
      const id = list[i]!;
      if ((id & 3) !== CLEARING_KIND.path) continue;
      const { thin } = this.pathTune(id >> 2);
      if (h >= thin.share) continue;
      const u2 = this.clearingDistance2(id, d);
      const r = this.clearingRadius(id);
      if (u2 >= r * r && u2 < thin.to * thin.to) return true;
    }
    return false;
  }

  /**
   * `isClear` for many directions near `center`: the clearings within `reach` m of it
   * (plus their own width and `maxExtra`), gathered once. A level-6 tile
   * holds every road segment for about 12 km, and the ground cover
   * asked `isClear` for each of a chunk's thousand cells: millions of segment tests per
   * chunk near a town or along roads, which stalled the frame.
   */
  clearTester(
    center: Readonly<Vec3d>,
    reach: number,
    pavedOnly = false,
    maxExtra = 10,
  ): (d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean {
    const keys = new Set<number>([tileNumberAt(center, CLEARING_LEVEL)]);
    const { east, north } = localFrame(center);
    const angle = reach / this.radius;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 2 * Math.PI;
      const q = center
        .clone()
        .addScaled(east, angle * Math.cos(a))
        .addScaled(north, angle * Math.sin(a))
        .normalize();
      keys.add(tileNumberAt(q, CLEARING_LEVEL));
    }
    const near: number[] = [];
    const seen = new Set<number>();
    for (const key of keys) {
      for (const id of this.clearings.get(key) ?? []) {
        if (pavedOnly && !this.isPaved(id)) continue;
        if (!this.inClearing(id, center, reach + maxExtra) || seen.has(id)) continue;
        seen.add(id);
        near.push(id);
      }
    }
    if (near.length === 0) return () => false;
    return (d, extra = 0, cover) => {
      for (const id of near) if (this.keepsOff(id, d, extra, cover)) return true;
      return false;
    };
  }

  /** A path segment's clearing and thinning (PATH_CLEARING), by its surface. */
  private pathTune(i: number) {
    const code = this.pathSegments.codes![i];
    if (code === TRACK_CODE) return PATH_CLEARING.track;
    if (code === OLD_CODE) return PATH_CLEARING.old;
    return code === RoadSurface.Footpath ? PATH_CLEARING.footpath : PATH_CLEARING.trail;
  }

  /** A path segment's half-width (m) at its first end; a track is as wide where its ruts fade out. */
  private pathHalf(i: number): number {
    if (this.pathSegments.codes![i] === TRACK_CODE) return FORMATION_HALF_WIDTH.track;
    return this.pathSegments.data[i * 8 + 6]! / 2;
  }

  /** Whether clearing `id` is a road's or a path's, or pavement. */
  private isPaved(id: number): boolean {
    const kind = id & 3;
    if (kind === CLEARING_KIND.other) return this.otherClearings[id >> 2]!.paved;
    return kind !== CLEARING_KIND.bank;
  }

  /** Clearing `id`'s half-width (m). */
  private clearingRadius(id: number): number {
    const i = id >> 2;
    switch (id & 3) {
      case CLEARING_KIND.road:
        return this.segments.data[i * 8 + 6]! / 2 + ROAD_CLEARING;
      case CLEARING_KIND.path:
        return this.pathHalf(i) + this.pathTune(i).clear;
      case CLEARING_KIND.bank:
        return this.bankRadius![i]!;
      default:
        return this.otherClearings[i]!.r;
    }
  }

  /** Whether clearing `id` keeps `d` clear (of `cover` by the road profile where it is a road's). */
  private keepsOff(id: number, d: Readonly<Vec3d>, extra: number, cover?: CoverClass): boolean {
    const kind = id & 3;
    const i = id >> 2;
    if (cover && kind === CLEARING_KIND.other && this.otherClearings[i]!.under) return false;
    // Nothing the profile lets stand lies beyond the clearing: test that first.
    if (!this.inClearing(id, d, extra)) return false;
    if (!cover || kind === CLEARING_KIND.bank || kind === CLEARING_KIND.other) return true;
    // A road's or a path's own clearing: the ground cover keeps to its profile.
    const road = kind === CLEARING_KIND.road;
    const code = (road ? this.segments : this.pathSegments).codes![i]!;
    const surface =
      !road && (code === TRACK_CODE || code === OLD_CODE)
        ? TRACK_PROFILE
        : (decodeRoadCode(code).surface as RoadSurface);
    const u = Math.sqrt(this.clearingDistance2(id, d));
    const half = road ? this.segments.data[i * 8 + 6]! / 2 : this.pathHalf(i);
    return profileKeepsOff(cover, u, half, surface, this.clearingRadius(id) + extra);
  }

  /**
   * Whether unit direction `d` lies within clearing `id`'s width plus `extra` m. Placement asks this
   * for every tree and tuft against a tile's thousands of clearings: the kind is looked up once.
   */
  private inClearing(id: number, d: Readonly<Vec3d>, extra: number): boolean {
    const i = id >> 2;
    const o = i * 8;
    let p: Float64Array;
    let r: number;
    switch (id & 3) {
      case CLEARING_KIND.road:
        p = this.segments.data;
        r = p[o + 6]! / 2 + ROAD_CLEARING + extra;
        break;
      case CLEARING_KIND.path:
        p = this.pathSegments.data;
        r = this.pathHalf(i) + this.pathTune(i).clear + extra;
        break;
      case CLEARING_KIND.bank:
        p = this.segments.data;
        r = this.bankRadius![i]! + extra;
        break;
      default:
        r = this.otherClearings[i]!.r + extra;
        return this.clearingDistance2(id, d) < r * r;
    }
    const ax = p[o]!;
    const ay = p[o + 1]!;
    const az = p[o + 2]!;
    const abx = p[o + 3]! - ax;
    const aby = p[o + 4]! - ay;
    const abz = p[o + 5]! - az;
    const len2 = abx * abx + aby * aby + abz * abz;
    const ex = d.x - ax;
    const ey = d.y - ay;
    const ez = d.z - az;
    let t = 0;
    if (len2 > 0) {
      t = (ex * abx + ey * aby + ez * abz) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
    }
    const dx = d.x - (ax + abx * t);
    const dy = d.y - (ay + aby * t);
    const dz = d.z - (az + abz * t);
    return (dx * dx + dy * dy + dz * dz) * this.radius * this.radius < r * r;
  }

  /** The squared distance (m²) from unit direction `d` to clearing `id`'s segment or point. */
  private clearingDistance2(id: number, d: Readonly<Vec3d>): number {
    const kind = id & 3;
    const i = id >> 2;
    if (kind === CLEARING_KIND.other) {
      const { a, b } = this.otherClearings[i]!;
      return this.segmentDistance2(d, a.x, a.y, a.z, b.x, b.y, b.z);
    }
    const p = kind === CLEARING_KIND.path ? this.pathSegments.data : this.segments.data;
    const o = i * 8;
    return this.segmentDistance2(d, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!, p[o + 4]!, p[o + 5]!);
  }

  /** The squared distance (m²) from unit direction `d` to the segment a–b. */
  private segmentDistance2(
    d: Readonly<Vec3d>,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
  ): number {
    // Distance to the segment in the tangent approximation (clearings are small).
    const R = this.radius;
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const len2 = abx * abx + aby * aby + abz * abz;
    let t = 0;
    if (len2 > 0) {
      t = ((d.x - ax) * abx + (d.y - ay) * aby + (d.z - az) * abz) / len2;
      t = Math.min(1, Math.max(0, t));
    }
    const dx = d.x - (ax + abx * t);
    const dy = d.y - (ay + aby * t);
    const dz = d.z - (az + abz * t);
    return (dx * dx + dy * dy + dz * dz) * R * R;
  }

  /** Sites whose footprint reaches within `margin` m of direction `d`'s cap of angle `angle`. */
  sitesNear(d: Readonly<Vec3d>, reach: number): BuiltSite[] {
    return this.sites.filter(
      (s) => Math.acos(Math.min(1, s.point.dot(d))) * this.radius <= reach + s.radius,
    );
  }
}
