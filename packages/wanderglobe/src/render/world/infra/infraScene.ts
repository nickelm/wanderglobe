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
import { tileForDirection, tileKeyString } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { chaikin } from '../../../world/riverIndex';
import type { RiverSegments } from '../../../world/riverIndex';
import { OpeningList, siteOpenings } from '../../../world/edits/openings';
import type { Openings, OpeningSite } from '../../../world/edits/openings';
import {
  hamletStart,
  ROAD_WIDTH,
  roadStart,
  RoadSurface,
  settlementKind,
  URBAN_VERTICES,
} from '../../../world/graph/graph';
import type { RoadNetwork, WorldGraph } from '../../../world/graph/graph';
import { STRUCTURE } from '../../../world/networks/alignment';
import { alignedPoint, linksByLine } from '../../../world/networks/alignments';
import type { Alignments } from '../../../world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../../../world/networks/link';
import { FORMATION_HALF_WIDTH } from '../../../world/networks/pieces';
import { BRIDGE_KIT, STONE } from './bridgeKit';
import { bridgeRecords } from './bridgeRecords';
import { causewayFill, roadCode, segmentFill } from './causeways';
import { profileKeepsOff } from './roadProfile';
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
  // Settlements on the roads only: those are on cell centers, one to a cell.
  const onRoads = roadStart(graph.settlements);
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

/** Urban radius (m) of a settlement: about 3.2 km at 100,000 people. */
export function urbanRadius(population: number): number {
  return builtUpRadius(population);
}

export interface Clearing {
  /** Circle (a = b) or capsule (segment a–b) with half-width `r` (m). */
  a: Vec3d;
  b: Vec3d;
  r: number;
  /** Roads and pavement (no buildings either), as opposed to built-up areas. */
  paved: boolean;
  /**
   * A road's own clearing: its half-width (m) and drawn surface, so the ground cover can keep
   * to the road profile (`profileKeepsOff`) instead of the whole clearing.
   */
  road?: { half: number; surface: RoadSurface };
  /**
   * A path's thinning band (WP-2.6, P-016): trees stand wholly outside `r`, and between `r`
   * and `to` m of the line every tree of hash above `share` is removed — thinned, not
   * cleared, so a path through woods keeps its cover. `thinnedTree` decides by the
   * direction's own hash, so the same tree always keeps or goes.
   */
  thin?: { to: number; share: number };
  /**
   * A bridge's footprint (WP-2.101b): trees keep off it, the ground cover does not (`keepsOff`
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
} as const;

/** A paint chord skips stored points while it stays this close to them (m). */
const PATH_CHORD = 0.25;
/** Longest paint segment a run of stored points merges into (m). */
const PATH_CHORD_MAX = 120;

/** Clearings indexed by level-CLEARING_LEVEL tile, for tree placement. */
export const CLEARING_LEVEL = 6;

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

export class InfraScene {
  readonly segments: RiverSegments;
  /**
   * The banks' exposure (WP-2.95b, D-589 (c)): per road segment of `segments`,
   * EXPOSURE_SEGMENT_WORDS values (`packSegment`, all zero where the road has no aligned
   * corridor), and the corridors' records (EXPOSURE_RECORD_WORDS each); null without an exposure.
   */
  exposure: { segments: Float32Array; records: Float32Array } | null = null;
  /** The road segments' ends and the alignment's point at each one's first end (−1 for none). */
  private readonly segEnds: readonly number[];
  private readonly segPoint: readonly number[];
  private readonly alignments: Alignments | null;
  /**
   * The paths' paint segments (WP-2.6): the record's footpaths and trails, thinned runs of
   * their stored points, off their footbridges' spans. The roads' `segments` stay the
   * roads' alone, so their tables and paint are unchanged by the paths beside them.
   */
  readonly pathSegments: RiverSegments;
  /**
   * The terrain's openings: the tunnels' mouths (`tunnelMouthSegments`, plugs 0 to twice the
   * tunnels' count less one), then the sites added (`addSites`), each its own plug.
   */
  openings: Openings;
  /** The opening sites added (`addSites`), and their plugs. */
  readonly openingSites: { site: OpeningSite; plug: number }[] = [];
  private nextPlug: number;
  readonly lights: Float32Array;
  /**
   * Towns' urban extent radii (m), URBAN_VERTICES per town at evenly spaced
   * bearings counterclockwise from east, indexed from the
   * light records; capped so the patch stays inside the light's tile lists.
   */
  readonly outlines: Float32Array;
  readonly sites: BuiltSite[] = [];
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
  private readonly clearings = new Map<string, Clearing[]>();
  /** Towns and industry by level-CLEARING_LEVEL tile, for the canopy shell. */
  private readonly builtTiles = new Map<string, BuiltSite[]>();
  private readonly roadTiles = new Map<string, RoadStretch[]>();

  constructor(
    graph: WorldGraph,
    readonly radius: number,
    alignments: Alignments | null = null,
    /** Each portal's hole reach (`seamHoles`, WP-2.96b): its openings are cut to it. */
    holes?: ArrayLike<number>,
  ) {
    this.alignments = alignments;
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
    {
      const st = graph.settlements;
      for (let i = 0; i < st.cells.length; i++) {
        const kind = settlementKind(st.population[i]!);
        if (kind !== 'town' && kind !== 'city') continue;
        cobbleSites.push({
          c: new Vec3d(st.points[i * 3]!, st.points[i * 3 + 1]!, st.points[i * 3 + 2]!),
          r: COBBLE_RANGE[kind] / radius,
        });
      }
    }
    const mid = new Vec3d();
    const cobbled = (a: Vec3d, b: Vec3d) => {
      mid.copy(a).add(b).normalize();
      for (const s of cobbleSites) if (mid.distanceTo(s.c) < s.r) return true;
      return false;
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
    const addRoads = (r: RoadNetwork) => {
      for (let k = 0; k < r.count; k++) {
        const w = ROAD_WIDTH[r.roadClass[k]!]!;
        const surface = r.surface[k]! as RoadSurface;
        const road = roadIndex++;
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
          const va = new Vec3d(a[0]!, a[1]!, a[2]!);
          const vb = new Vec3d(b[0]!, b[1]!, b[2]!);
          const length = va.distanceTo(vb) * radius;
          if (!onGround(i)) continue;
          segs.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, w, w);
          segPoint.push(pointOf(i));
          const drawn = cobbled(va, vb) ? RoadSurface.Paved : surface;
          codes.push(roadCode(drawn, fill(i)));
          this.clear(va, vb, w / 2 + ROAD_CLEARING, true, { half: w / 2, surface: drawn });
          const stretch: RoadStretch = {
            a: va,
            b: vb,
            road,
            roadClass: r.roadClass[k]!,
          };
          // The tiles the road reaches: along it, and 40 m to either side, so a stretch
          // whose road runs along a tile's edge is found from the tile next door too.
          const keys = new Set<string>();
          const steps = Math.max(1, Math.ceil(length / 300));
          const across = va.clone().cross(vb.clone().sub(va)).normalize();
          for (let q = 0; q <= steps; q++) {
            const d = va
              .clone()
              .scale(1 - q / steps)
              .addScaled(vb, q / steps)
              .normalize();
            for (const side of [-1, 0, 1]) {
              const e = d
                .clone()
                .addScaled(across, (side * 40) / radius)
                .normalize();
              keys.add(tileKeyString(tileForDirection(e, ROAD_TILE_LEVEL)));
            }
          }
          for (const key of keys) {
            let l = this.roadTiles.get(key);
            if (!l) this.roadTiles.set(key, (l = []));
            l.push(stretch);
          }
        }
      }
    };
    addRoads(graph.roads);
    // The paths' marks (WP-2.6): the record's path links, off their footbridges' spans, as
    // merged paint segments — a chord skips stored points while it keeps within PATH_CHORD m
    // of them, so a contouring path costs the fragment shader a fraction of its points —
    // and as clearings, so the walked line is bare of cover and the trees beside it thin.
    const pathSegs: number[] = [];
    const pathCodes: number[] = [];
    {
      const aligned = alignments ? linksByLine(alignments, NETWORK.Path) : null;
      const foot = CLASS_KEYS.indexOf('footpath');
      const pa = new Vec3d();
      const pb = new Vec3d();
      const pc = new Vec3d();
      const nrm = new Vec3d();
      for (const k of aligned?.values() ?? []) {
        const o = alignments!.offsets[k]!;
        const e = alignments!.offsets[k + 1]!;
        const isFoot = alignments!.cls[o]! === foot;
        const surface = isFoot ? RoadSurface.Footpath : RoadSurface.Trail;
        const half = isFoot ? FORMATION_HALF_WIDTH.footpath : FORMATION_HALF_WIDTH.trail;
        const tune = isFoot ? PATH_CLEARING.footpath : PATH_CLEARING.trail;
        const corridor = (q: number) => alignments!.structure[q] === STRUCTURE.Corridor;
        let i = o;
        while (i + 1 < e) {
          if (!corridor(i) || !corridor(i + 1)) {
            i++;
            continue;
          }
          // The run's chord, extended while the next point keeps within PATH_CHORD of the
          // plane through it and the chord stays shorter than PATH_CHORD_MAX.
          alignedPoint(alignments!, k, i, pa);
          let j = i + 1;
          for (;;) {
            if (j + 1 >= e || !corridor(j) || !corridor(j + 1)) break;
            alignedPoint(alignments!, k, j, pb);
            alignedPoint(alignments!, k, j + 1, pc);
            nrm.copy(pa).cross(pb);
            const dev = Math.asin(Math.min(1, Math.abs(pc.dot(nrm) / nrm.length()))) * radius;
            const len = Math.acos(Math.max(-1, Math.min(1, pa.dot(pc)))) * radius;
            if (dev > PATH_CHORD || len > PATH_CHORD_MAX) break;
            j++;
          }
          alignedPoint(alignments!, k, j, pb);
          pathSegs.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z, 2 * half, 2 * half);
          pathCodes.push(roadCode(surface));
          // `paved` like a road's clearing (Niklas, 2026-12-14: the grass carpet grew over
          // a ford): the carpet and the buildings heed only the built works' clearings.
          this.clear(
            pa.clone(),
            pb.clone(),
            half + tune.clear,
            true,
            { half, surface },
            { to: tune.thin.to, share: tune.thin.share },
          );
          i = j;
        }
      }
    }
    this.pathSegments = {
      count: pathSegs.length / 8,
      data: Float64Array.from(pathSegs),
      codes: Uint8Array.from(pathCodes),
    };
    // The bridges' footprints (WP-2.101b, D-654): the road's and path's clearings stop at a
    // bridge, and the forest grew inside a valley bridge's arcades and poked out over its deck.
    // Trees keep off every bridge's widest part, its lower tiers' set-offs and its piers'
    // pilasters, plus a crown's reach; a rope bridge's only where its deck hangs low.
    if (alignments)
      for (const rec of bridgeRecords(alignments)) {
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
          this.clear(
            line.points[i]!.clone(),
            line.points[i + 1]!.clone(),
            r,
            false,
            undefined,
            undefined,
            true,
          );
        }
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
    this.segEnds = segs;
    this.segPoint = segPoint;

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
    const segs = this.segEnds;
    const segPoint = this.segPoint;
    const n = segPoint.length;
    const out = new Float32Array(n * EXPOSURE_SEGMENT_WORDS);
    const W = EXPOSURE_SEGMENT_WORDS;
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
      const a = new Vec3d(segs[s]!, segs[s + 1]!, segs[s + 2]!);
      const b = new Vec3d(segs[s + 3]!, segs[s + 4]!, segs[s + 5]!);
      this.clear(a, b, rec[ro + RECORD_FILL + 2]! + bank + EXPOSURE.crown, false);
    }
    this.exposure = { segments: out, records: ex.records };
  }

  private clear(
    a: Vec3d,
    b: Vec3d,
    r: number,
    paved: boolean,
    road?: Clearing['road'],
    thin?: Clearing['thin'],
    under?: boolean,
  ): void {
    const keys = new Set<string>();
    // The thin band reaches beyond the clearing proper: index by whichever is wider.
    const reach = Math.max(r, thin?.to ?? 0) / this.radius;
    for (const p of [a, b, a.clone().add(b).normalize()]) {
      const { east, north } = localFrame(p);
      for (let k = -1; k < 8; k++) {
        const q = p.clone();
        if (k >= 0) {
          const ang = (k / 8) * 2 * Math.PI;
          q.addScaled(east, reach * Math.cos(ang))
            .addScaled(north, reach * Math.sin(ang))
            .normalize();
        }
        keys.add(tileKeyString(tileForDirection(q, CLEARING_LEVEL)));
      }
    }
    for (const key of keys) {
      let l = this.clearings.get(key);
      if (!l) this.clearings.set(key, (l = []));
      l.push(road || thin || under ? { a, b, r, paved, road, thin, under } : { a, b, r, paved });
    }
  }

  /**
   * Index a town or industry site under every level-CLEARING_LEVEL tile its built-up area
   * reaches, with room for `isBuiltUp`'s widening up to BUILT_INDEX_REACH − BUILT_REACH radii.
   */
  private indexBuilt(site: BuiltSite): void {
    const keys = new Set<string>([tileKeyString(tileForDirection(site.point, CLEARING_LEVEL))]);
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
        keys.add(tileKeyString(tileForDirection(q, CLEARING_LEVEL)));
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
    const list = this.builtTiles.get(tileKeyString(tileForDirection(d, CLEARING_LEVEL)));
    if (!list) return false;
    for (const s of list) {
      const dist = Math.acos(Math.min(1, s.point.dot(d))) * this.radius;
      if (dist > BUILT_REACH * s.radius + extra) continue;
      const r = s.outline ? OUTLINE_CUT * townRadiusToward(s, d) : BUILT_REACH * s.radius;
      if (dist < r + extra) return true;
    }
    return false;
  }

  /** The road stretches that pass through a level-ROAD_TILE_LEVEL tile (by its key string). */
  roadsInTile(key: string): readonly RoadStretch[] {
    return this.roadTiles.get(key) ?? [];
  }

  /**
   * True if a unit direction lies in a clearing: no trees; with `pavedOnly`, no
   * buildings. `extra` widens every clearing by that many meters. With `cover`, a road's
   * clearing keeps that class of ground cover off by the road profile instead
   * (`profileKeepsOff`: grass on a dirt road's median and the verges, flowers and pebbles from
   * the grass verge out, tall cover off the whole clearing widened by `extra`).
   */
  isClear(d: Readonly<Vec3d>, pavedOnly = false, extra = 0, cover?: CoverClass): boolean {
    const list = this.clearings.get(tileKeyString(tileForDirection(d, CLEARING_LEVEL)));
    if (!list) return false;
    for (const c of list) {
      if (pavedOnly && !c.paved) continue;
      if (this.keepsOff(c, d, extra, cover)) return true;
    }
    return false;
  }

  /**
   * Whether a path thins a tree out at `d` (WP-2.6, P-016): within a path's thin band but
   * outside its full clearing, every tree whose hash lies below the band's share goes —
   * thinned, not cleared, so woods keep their cover over a walked line. The hash is of the
   * direction's own lattice cell, so neighbors decide in clumps and the same tree always
   * keeps or goes, however often the tiles rebuild.
   */
  thinnedTree(d: Readonly<Vec3d>): boolean {
    const list = this.clearings.get(tileKeyString(tileForDirection(d, CLEARING_LEVEL)));
    if (!list) return false;
    // The direction quantized to cells a few meters across: neighbors decide together,
    // as pockets — a thinned path shows gaps, not a picket line.
    const q = 1 << 20;
    const h = blockHash(Math.round(d.x * q), Math.round(d.y * q), Math.round(d.z * q));
    for (const c of list) {
      if (!c.thin) continue;
      const u2 = this.clearingDistance2(c, d);
      if (u2 >= c.r * c.r && u2 < c.thin.to * c.thin.to && h < c.thin.share) return true;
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
    const keys = new Set<string>([tileKeyString(tileForDirection(center, CLEARING_LEVEL))]);
    const { east, north } = localFrame(center);
    const angle = reach / this.radius;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 2 * Math.PI;
      const q = center
        .clone()
        .addScaled(east, angle * Math.cos(a))
        .addScaled(north, angle * Math.sin(a))
        .normalize();
      keys.add(tileKeyString(tileForDirection(q, CLEARING_LEVEL)));
    }
    const near: Clearing[] = [];
    const seen = new Set<Clearing>();
    for (const key of keys) {
      for (const c of this.clearings.get(key) ?? []) {
        if (seen.has(c) || (pavedOnly && !c.paved)) continue;
        seen.add(c);
        if (this.inClearing(c, center, reach + maxExtra)) near.push(c);
      }
    }
    if (near.length === 0) return () => false;
    return (d, extra = 0, cover) => {
      for (const c of near) if (this.keepsOff(c, d, extra, cover)) return true;
      return false;
    };
  }

  /** Whether clearing `c` keeps `d` clear (of `cover` by the road profile where it is a road's). */
  private keepsOff(c: Clearing, d: Readonly<Vec3d>, extra: number, cover?: CoverClass): boolean {
    if (cover && c.under) return false;
    if (!cover || !c.road) return this.inClearing(c, d, extra);
    // Nothing the profile lets stand lies beyond the clearing: test that first.
    if (!this.inClearing(c, d, extra)) return false;
    const u = Math.sqrt(this.clearingDistance2(c, d));
    return profileKeepsOff(cover, u, c.road.half, c.road.surface, c.r + extra);
  }

  /** Whether unit direction `d` lies within clearing `c`'s width plus `extra` m. */
  private inClearing(c: Clearing, d: Readonly<Vec3d>, extra: number): boolean {
    const r = c.r + extra;
    return this.clearingDistance2(c, d) < r * r;
  }

  /** The squared distance (m²) from unit direction `d` to clearing `c`'s segment or point. */
  private clearingDistance2(c: Clearing, d: Readonly<Vec3d>): number {
    // Distance to the segment in the tangent approximation (clearings are small).
    const R = this.radius;
    const abx = c.b.x - c.a.x;
    const aby = c.b.y - c.a.y;
    const abz = c.b.z - c.a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    let t = 0;
    if (len2 > 0) {
      t = ((d.x - c.a.x) * abx + (d.y - c.a.y) * aby + (d.z - c.a.z) * abz) / len2;
      t = Math.min(1, Math.max(0, t));
    }
    const dx = d.x - (c.a.x + abx * t);
    const dy = d.y - (c.a.y + aby * t);
    const dz = d.z - (c.a.z + abz * t);
    return (dx * dx + dy * dy + dz * dz) * R * R;
  }

  /** Sites whose footprint reaches within `margin` m of direction `d`'s cap of angle `angle`. */
  sitesNear(d: Readonly<Vec3d>, reach: number): BuiltSite[] {
    return this.sites.filter(
      (s) => Math.acos(Math.min(1, s.point.dot(d))) * this.radius <= reach + s.radius,
    );
  }
}
