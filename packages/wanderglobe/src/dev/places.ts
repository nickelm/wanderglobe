/**
 * The sightseeing places of a world: a registry the free camera jumps to (the Places panel,
 * `?goto=`) and the start screen starts a walk at. Each place has a kind, a name, a
 * position, a view that frames it and a line that describes it, and where a walk starting
 * there stands, in front of it and facing it.
 *
 * New kinds join in one place: a `PlaceSource` in `PLACE_SOURCES`, which collects its places
 * from what the world knows (`PlaceWorld`). The kinds today:
 *
 * - **Tunnel portals**, two per carved tunnel: the eye on the road up to `PORTAL_VIEW.back` m
 *   out from the portal's face, where it still looks into the mouth (`portalEye`),
 *   `PORTAL_VIEW.height` m over it, looking at the mouth's middle `PORTAL_VIEW.aim` m over
 *   the floor.
 * - **Bridges**: valley bridges (stone arches over dry valleys, one per site), stone, rope
 *   (over a river or a gorge) and timber bridges, seen from the side at a distance that
 *   grows with the span, a little above the deck and looking at its middle.
 * - **Footbridges and fords** (WP-2.6 part F): the footpaths' and the tracks' rope footbridges and
 *   the fords' stepping stones, one place per crossing in the record's crossing order, each seen from the
 *   path `footBack` m back along it from the crossing's near end (its first point in the link's
 *   order), `FOOT_VIEW.eye` m over the ground, looking along the crossing at its middle.
 * - **Trails up the peaks** (WP-2.124a): one place per named peak a village has a trail to. A trail
 *   is laid when somebody goes there (`PlaceTrip`), and the place is then seen from the line itself
 *   (`trailPlace`): from the trail, `TRAIL_VIEW.eye` m over it, up the stretch that climbs and winds
 *   most; before that it is the peak from afar. A walk starts at the trail's foot.
 * - **Natural wonders**: the graph's chosen wonders, from their observer stations
 *   (`wonderStations`).
 * - **The highest summit** (WP-2.85): the world's highest named peak (`namedSummit`, WP-2.87),
 *   under its name, its top as the tiles draw it; its viewpoint read from a few tiles once the
 *   synthesizer is up (`summitOnTiles`): from 12 to 30 km out, 1 to 3 km under the top, where it
 *   stands highest over the skyline round it.
 * - **Cuestas, hogbacks, mesa edges and buttes** (WP-2.85): the landforms the layered rock cuts
 *   near the roads (`findLandformSites`, from the geology record and the global grid), each from
 *   the road at `LANDFORM_VIEW.eye` m, looking at its face; their viewpoints are checked on the
 *   tiles once the synthesizer is up (`landformsOnTiles`), and those none sees are left out.
 * - **Named features** with a position (peaks, ranges, lakes, islands, hills, plains,
 *   plateaus, deserts, forests, wetlands, rivers, straits, salt flats), from `FEATURE_VIEW`
 *   out on the side whose ground is lowest, looking at the feature's anchor.
 * - **Cities and towns**: from `TOWN_VIEW` urban radii out, looking at the center.
 * - **Review places** (D-643): the sites a package's handover asks the reviewer to look at, from
 *   `src/data/reviewPlaces.json` (`reviewPlaces.ts`): only the world's seed's (`PlaceWorld.seed`),
 *   newest package first, labeled `Review: WP-2.98a — <name>`, each from its own eye (over the
 *   ground, or a fixed `cam=`) or from another place's (`tunnel:46`). `?goto=review:n` jumps to
 *   the nth. A package adds its sites by an entry each: by hand, from the free camera's P (the
 *   `cam=` it copies), or with the render preview's `REVIEW=<package>`, which writes the eye of
 *   every view it renders into the file (`REVIEW_NAMES` and `REVIEW_LOOK` give the names and
 *   lines; see tools/render.preview.ts); the entries are then edited to say what to look at.
 *
 * The landscape spots of `tools/landscapeSpots.ts` are not here: they are found by a tool
 * from the tiles, not from what the app holds. Pure: no three.js.
 */
import { DEG } from '../core/units';
import { Vec3d } from '../core/vec3d';
import type { ObserverPose } from '../render/world/camera/observerCamera';
import { bridgeRecords, fordRecords } from '../render/world/infra/bridgeRecords';
import type { BridgeRecord } from '../render/world/infra/bridgeRecords';
import type { BridgeLine } from '../render/world/infra/bridgeKit';
import { tunnelFrame, tunnelPoint, tunnelRecords } from '../world/networks/tunnels';
import type { TunnelRecord } from '../world/networks/tunnels';
import { headingTo, wonderStations } from '../render/world/camera/observerStations';
import { urbanRadius } from '../render/world/infra/infraScene';
import { localFrame, offsetPoint } from '../world/edits/frame';
import {
  BRIDGE_KIND_NAMES,
  BridgeKind,
  FEATURE_KIND_NAMES,
  FeatureKind,
  settlementKind,
  WONDER_KIND_NAMES,
} from '../world/graph/graph';
import type { WorldGraph } from '../world/graph/graph';
import { ROCK_KIND_NAMES } from '../world/geology/rocks';
import type { LandformKind, LandformSite, Summit } from '../world/geology/landformSites';
import { STRUCTURE } from '../world/networks/alignment';
import { CROSSING_FIELDS, NETWORK } from '../world/networks/link';
import { alignedPoint } from '../world/networks/alignments';
import type { Alignments, NetworkBridges } from '../world/networks/alignments';
import type { WorldSeed } from '../core/rng';
import reviewData from './reviewPlaces.json';
import {
  reviewEntriesFor,
  reviewLabel,
  reviewLine,
  reviewPose,
  reviewsElsewhere,
} from './reviewPlaces';
import type { PlaceClock, ReviewFile } from './reviewPlaces';
import type { TownSight } from './townStops';

export const PLACE_KINDS = [
  'review',
  'tunnel',
  'valley',
  'stone',
  'rope',
  'timber',
  'footbridge',
  'ford',
  'trail',
  'wonder',
  'summit',
  'cuesta',
  'hogback',
  'mesa',
  'butte',
  'feature',
  'city',
  'town',
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const PLACE_LABELS: Record<PlaceKind, string> = {
  review: 'review place',
  tunnel: 'tunnel portal',
  valley: 'valley bridge',
  stone: 'stone bridge',
  rope: 'rope bridge',
  timber: 'timber bridge',
  footbridge: 'footbridge',
  ford: 'ford',
  trail: 'peak trail',
  wonder: 'natural wonder',
  summit: 'highest summit',
  cuesta: 'cuesta',
  hogback: 'hogback',
  mesa: 'mesa edge',
  butte: 'butte',
  feature: 'named feature',
  city: 'city',
  town: 'town',
};

/**
 * How a portal is framed: from the road at most `back` m out (at least `least`) and within
 * `cone` (rad) of the mouth's axis, `height` m over it, aiming `aim` m up in the mouth.
 */
export const PORTAL_VIEW = { back: 40, least: 15, cone: 20 * DEG, height: 4.5, aim: 3 };
/** How a bridge is framed: from the side at its span times `share`, within `min`..`max` m, `rise` of that over the deck. */
export const BRIDGE_VIEW = { share: 0.9, min: 60, max: 700, rise: 0.2 };
/**
 * How a footbridge or a ford is framed (WP-2.6 part F): from the path `back` m plus `share` of
 * the crossing's span short of its near end — the drawn water can run up to twice the priced
 * width (D-583), so a fixed step back can stand in it — `eye` m over the ground (walking
 * height), raised by at most `lift` m where the crossing's water stands over that ground (the
 * drawn river can reach under the eye, D-583: the eye stays `eye` m over its surface), looking
 * along it at its middle, the pitch within ±`pitch` rad.
 */
export const FOOT_VIEW = { back: 10, share: 0.5, eye: 1.7, lift: 4, pitch: 15 * DEG };
/** The field of view a jump sets (rad). */
export const PLACE_FOV = 50 * DEG;

/** How the free camera frames a place: it stands over `spot`, `height` m over the ground. */
export interface PlaceView {
  /** Unit direction of the spot under the eye. */
  spot: Vec3d;
  /** Compass heading (rad, clockwise from north) and pitch (rad, negative looks down). */
  heading: number;
  pitch: number;
  /** Eye height over the ground (m). */
  height: number;
  /**
   * The eye's own altitude (m over the sea), where the place knows it better than the terrain's
   * mesh does (a portal's cutting, which the mesh's 24 m triangles cannot draw): the camera
   * stands there with collision off.
   */
  altitude?: number;
  /** When it is seen, where that matters (a coast at low tide): the jump sets the world's clock. */
  clock?: PlaceClock;
}

export interface Place {
  kind: PlaceKind;
  /** The place's name, or '' (most tunnels and bridges have none). */
  name: string;
  /** What lists call it: its name, or its kind and number among its kind. */
  label: string;
  /** A short line: what it is. */
  description: string;
  /** Where it is (unit direction). */
  position: Vec3d;
  view: PlaceView;
  /** Where a walk starting at it stands (unit direction), facing it (compass heading, rad). */
  walk: { spot: Vec3d; heading: number };
  /**
   * The peak (`WorldGraph.features`) whose trail it shows, which is laid before the player arrives
   * (`PlaceTrip`), and what to call that trail meanwhile.
   */
  peak?: number;
  trail?: string;
  /** What it shows in a grown settlement: `townStop` finds the view once that is planned. */
  town?: TownSight;
}

/** What the places are collected from. */
export interface PlaceWorld {
  radius: number;
  /** The world's seed: the review places of other worlds are left out. */
  seed?: WorldSeed;
  /** The key of the history that settled the world: review places of an older one say so. */
  history?: string;
  /** The review places' file (`src/data/reviewPlaces.json` by default; tests give their own). */
  reviews?: ReviewFile;
  alignments: Alignments | null;
  /** The network bridges the alignment's crossings match, for their kinds and names. */
  bridges?: NetworkBridges | null;
  graph: Pick<WorldGraph, 'features' | 'wonders' | 'settlements' | 'peakTrails'> | null;
  /** The ground's height at a unit direction (m), where known (the global map). */
  heightAt?: (d: Readonly<Vec3d>) => number;
  /** Where the tiles shape each wonder, by feature id. */
  wonderSites?: ReadonlyMap<number, readonly [number, number, number]>;
  /** The world's highest summit and its viewpoint (`namedSummit`), where found. */
  summit?: Summit | null;
  /** The landforms the layered rock cuts near the roads (`findLandformSites`), where found. */
  landforms?: readonly LandformSite[] | null;
}

/** A kind of place: what it is called and how its places are found. */
export interface PlaceSource {
  kind: PlaceKind;
  /** The places; one may name its own label (else its name, or its kind and number). */
  collect(w: PlaceWorld): (Omit<Place, 'kind' | 'label'> & { label?: string })[];
}

/**
 * The point (planet frame, m) on the road `back` m out from a tunnel's portal face, along the
 * road beyond the tunnel's end (`end` 0: the entry, 1: the exit), `up` m over the road.
 */
export function roadBeyondPortal(
  al: Alignments,
  t: TunnelRecord,
  end: 0 | 1,
  back: number,
  up = 0,
): Vec3d {
  const R = al.radius;
  const k = t.link;
  const o = al.offsets[k]!;
  const e = al.offsets[k + 1]!;
  const P = (i: number) => alignedPoint(al, k, i).scale(R + al.design[i]!);
  // From the face to the record's end point, then on along the link's points.
  const face = t.portals[end];
  let from = tunnelPoint(t, face, R);
  let left = back;
  const step = end === 0 ? -1 : 1;
  // The first point beyond the face: the run's neighbor on the ground, or the record's end.
  let i = end === 0 ? t.i0 : t.i1;
  const sAt = (q: number) => t.s[q - t.i0]!;
  // Points of the record between the face and its end lie beyond the face too.
  if (end === 0) while (i < t.i1 && sAt(i + 1) < face) i++;
  else while (i > t.i0 && sAt(i - 1) > face) i--;
  for (; i >= o && i < e; i += step) {
    const to = P(i);
    const d = to.distanceTo(from);
    if (d >= left && d > 0) {
      const p = from.scale(1 - left / d).addScaled(to, left / d);
      return p.addScaled(p.clone().normalize(), up);
    }
    left -= d;
    from = to;
  }
  // The link ends first: its last point.
  return from.addScaled(from.clone().normalize(), up);
}

/** How far (m) the road runs on the ground from a portal's face to the next structure, or Infinity. */
export function roadRoom(al: Alignments, t: TunnelRecord, end: 0 | 1): number {
  const R = al.radius;
  const k = t.link;
  const o = al.offsets[k]!;
  const e = al.offsets[k + 1]!;
  const step = end === 0 ? -1 : 1;
  let i = end === 0 ? t.i0 : t.i1;
  let from = tunnelPoint(t, t.portals[end], R);
  let d = 0;
  for (; i >= o && i < e; i += step) {
    const to = alignedPoint(al, k, i).scale(R + al.design[i]!);
    d += to.distanceTo(from);
    if (al.structure[i] !== STRUCTURE.Corridor) return d;
    from = to;
  }
  return Infinity;
}

/**
 * Where a portal is seen from: the farthest point of the road out to `PORTAL_VIEW.back` m from
 * the face that stays within `PORTAL_VIEW.cone` of the bore's axis out of the mouth, so a road
 * that bends away in its cutting still sees into the mouth (at least `PORTAL_VIEW.least` m out
 * along the road); `PORTAL_VIEW.height` m over it.
 */
export function portalEye(al: Alignments, t: TunnelRecord, end: 0 | 1): Vec3d {
  const R = al.radius;
  const face = tunnelPoint(t, t.portals[end], R);
  const { f } = tunnelFrame(t, t.portals[end]);
  const out = f.scale(end === 0 ? -1 : 1);
  const cos = Math.cos(PORTAL_VIEW.cone);
  // Never past half the way to the next structure along the road (another tunnel facing
  // this one across a cutting, a bridge).
  const room = roadRoom(al, t, end) / 2;
  const least = Math.min(PORTAL_VIEW.least, room);
  const most = Math.min(PORTAL_VIEW.back, room);
  let best = roadBeyondPortal(al, t, end, least);
  for (let d = least; d <= most + 1e-9; d += 2) {
    const p = roadBeyondPortal(al, t, end, d);
    const v = p.clone().sub(face);
    v.addScaled(face.clone().normalize(), -v.dot(face.clone().normalize()));
    const len = v.length();
    if (len > 0 && v.dot(out) / len >= cos) best = p;
  }
  return best.addScaled(best.clone().normalize(), PORTAL_VIEW.height);
}

/** The pose of a portal's view (eye and target). */
export function portalView(
  al: Alignments,
  t: TunnelRecord,
  end: 0 | 1,
): { eye: Vec3d; target: Vec3d } {
  return {
    eye: portalEye(al, t, end),
    target: tunnelPoint(t, t.portals[end], al.radius, PORTAL_VIEW.aim),
  };
}

/** A bridge seen from the side: the middle of its deck and an eye off to its right. */
export function bridgeView(rec: BridgeRecord, R: number): { eye: Vec3d; target: Vec3d } {
  const pts = rec.line.points;
  const deck = rec.line.deck;
  const m = Math.floor((pts.length - 1) / 2);
  const a = pts[m]!;
  const b = pts[Math.min(pts.length - 1, m + 1)]!;
  const mid = a.clone().add(b).normalize();
  const z = (deck[m]! + deck[Math.min(deck.length - 1, m + 1)]!) / 2;
  const along = b.clone().sub(a);
  along.addScaled(mid, -along.dot(mid));
  if (along.length() < 1e-12) along.copy(localFrame(mid).east);
  along.normalize();
  const right = along.clone().cross(mid).normalize();
  const span = Math.max(rec.span, rec.length);
  const d = Math.min(BRIDGE_VIEW.max, Math.max(BRIDGE_VIEW.min, span * BRIDGE_VIEW.share));
  const target = mid.clone().scale(R + z);
  const eyeDir = mid
    .clone()
    .addScaled(right, d / R)
    .normalize();
  return { eye: eyeDir.scale(R + z + d * BRIDGE_VIEW.rise), target };
}

/** How far (m) a footbridge's or a ford's eye stands short of its near end (`FOOT_VIEW`). */
export function footBack(line: BridgeLine): number {
  return FOOT_VIEW.back + FOOT_VIEW.share * (line.span ?? 0);
}

/**
 * A footbridge or a ford seen from its path (`FOOT_VIEW`): the eye `footBack` m out beyond the
 * line's first point along the path link `k`'s stored points (backward in the link's order, the
 * line running forward) — the chords the marks paint and the clearings thin along, so the eye
 * stands on the trodden line — `height` m over the stored ground there (`FOOT_VIEW.eye`, lifted
 * over the crossing's water by at most `lift`); where the link ends first, straight on along
 * its last leg (or the crossing's chord) at its first point's ground. The target is the middle
 * of the line at its deck.
 */
export function footView(
  al: Alignments,
  line: BridgeLine,
  crossing: number,
): { eye: Vec3d; target: Vec3d; height: number } {
  const R = al.radius;
  const k = al.crossingLink[crossing]!;
  const pts = line.points;
  const n = pts.length;
  const a = pts[0]!;
  const along = pts[n - 1]!.clone().sub(a);
  const o = al.offsets[k]!;
  const e = al.offsets[k + 1]!;
  // The stored point nearest the line's start, then back to the first one behind it.
  let j = o;
  let best = Infinity;
  const q = new Vec3d();
  for (let i = o; i < e; i++) {
    const d = alignedPoint(al, k, i, q).distanceTo(a);
    if (d < best) {
      best = d;
      j = i;
    }
  }
  while (j > o && alignedPoint(al, k, j, q).sub(a).dot(along) > -1e-12) j--;
  if (alignedPoint(al, k, j, q).sub(a).dot(along) > -1e-12) j = o - 1;
  // Walk back from the line's start along the stored points; where the link ends first (a
  // crossing near a settlement's end of its path), on straight along its last leg.
  let from = a.clone();
  let fromGround = line.ground[0]!;
  let left = footBack(line);
  let back = along.clone().scale(-1);
  let eyeDir: Vec3d | null = null;
  let eyeGround = fromGround;
  for (let i = j; i >= o; i--) {
    const to = alignedPoint(al, k, i);
    const d = to.distanceTo(from) * R;
    if (d >= left && d > 0) {
      const t = left / d;
      eyeDir = from
        .clone()
        .scale(1 - t)
        .addScaled(to, t)
        .normalize();
      eyeGround = fromGround + (al.ground[i]! - fromGround) * t;
      break;
    }
    if (d > 0) back = to.clone().sub(from);
    left -= d;
    from = to;
    fromGround = al.ground[i]!;
    eyeGround = fromGround;
  }
  if (!eyeDir) {
    back.addScaled(from, -back.dot(from));
    if (back.length() < 1e-12) back.copy(localFrame(from).north);
    eyeDir = from
      .clone()
      .addScaled(back.normalize(), left / R)
      .normalize();
  }
  const m = Math.floor((n - 1) / 2);
  const b = pts[Math.min(n - 1, m + 1)]!;
  const mid = pts[m]!.clone().add(b).normalize();
  const z = (line.deck[m]! + line.deck[Math.min(n - 1, m + 1)]!) / 2;
  // Over the crossing's water where it reaches the eye's ground, by at most `lift`.
  const c = crossing * CROSSING_FIELDS;
  const water = al.crossings[c + 7]! - al.crossings[c + 9]!;
  const height = FOOT_VIEW.eye + Math.max(0, Math.min(FOOT_VIEW.lift, water - eyeGround));
  return {
    eye: eyeDir.clone().scale(R + eyeGround + height),
    target: mid.scale(R + z),
    height,
  };
}

/** The free camera's pose for an eye looking at a target (planet frame, m). */
export function viewPose(
  eye: Readonly<Vec3d>,
  target: Readonly<Vec3d>,
  R: number,
  fov = PLACE_FOV,
): ObserverPose {
  const r = eye.length();
  const up = eye.clone().scale(1 / r);
  const { east, north } = localFrame(up);
  const f = target.clone().sub(eye).normalize();
  return {
    lat: Math.asin(Math.max(-1, Math.min(1, up.y))),
    lon: Math.atan2(up.x, up.z),
    altitude: r - R,
    heading: Math.atan2(f.dot(east), f.dot(north)),
    pitch: Math.asin(Math.max(-1, Math.min(1, f.dot(up)))),
    fov,
  };
}

/** A view from an eye looking at a target (planet frame, m), `height` m over the ground. */
function lookFrom(
  eye: Readonly<Vec3d>,
  target: Readonly<Vec3d>,
  R: number,
  height: number,
): PlaceView {
  const pose = viewPose(eye, target, R);
  return { spot: eye.clone().normalize(), heading: pose.heading, pitch: pose.pitch, height };
}

/** A walk's start at `spot` facing `at` (unit directions). */
function walkFacing(spot: Readonly<Vec3d>, at: Readonly<Vec3d>): Place['walk'] {
  const from = spot.clone().normalize();
  return { spot: from, heading: headingTo(from, at.clone().normalize()) };
}

/**
 * The bearing (of 8) whose ground `distance` m out from `center` is lowest (an open view,
 * across a valley or the sea), or south-west without a height map.
 */
function openBearing(w: PlaceWorld, center: Readonly<Vec3d>, distance: number): number {
  if (!w.heightAt) return (225 * Math.PI) / 180;
  let best = 0;
  let low = Infinity;
  for (let k = 0; k < 8; k++) {
    const b = (k / 8) * 2 * Math.PI;
    const g = w.heightAt(offsetPoint(center, b, distance, 0, w.radius));
    if (g < low) {
      low = g;
      best = b;
    }
  }
  return best;
}

/** A place seen from `distance` m out on its open side, `height` m up, its walk `walk` m out. */
function viewAround(
  w: PlaceWorld,
  center: Readonly<Vec3d>,
  distance: number,
  height: number,
  walk: number,
  targetRise = 0,
): { view: PlaceView; walk: Place['walk'] } {
  const b = openBearing(w, center, distance);
  const spot = offsetPoint(center, b, distance, 0, w.radius);
  const ground = (d: Readonly<Vec3d>) => Math.max(0, w.heightAt?.(d) ?? 0);
  const drop = ground(spot) + height - (ground(center) + targetRise);
  return {
    view: {
      spot,
      heading: headingTo(spot, center),
      pitch: -Math.max(-0.3, Math.min(0.6, Math.atan2(drop, distance))),
      height,
    },
    walk: walkFacing(offsetPoint(center, b, Math.min(walk, distance), 0, w.radius), center),
  };
}

/** How named features are framed: their extent times `share`, within `min`..`max` m, `rise` of that up. */
export const FEATURE_VIEW = { share: 0.5, min: 2500, max: 12_000, rise: 0.1, walk: 1500 };
/** Named feature kinds that are places (the others are too large to frame, or are wonders). */
const FEATURE_PLACES = new Set<number>([
  FeatureKind.Island,
  FeatureKind.Strait,
  FeatureKind.Lake,
  FeatureKind.Range,
  FeatureKind.Peak,
  FeatureKind.Hills,
  FeatureKind.Plain,
  FeatureKind.Plateau,
  FeatureKind.Desert,
  FeatureKind.Forest,
  FeatureKind.Wetland,
  FeatureKind.River,
  FeatureKind.SaltFlat,
]);
/**
 * How a trail up a peak is framed once it is laid: from the trail, `eye` m over it, looking `from`
 * to `to` m on (as the crow flies) at a stretch further up.
 */
export const TRAIL_VIEW = { eye: 5, from: 70, to: 220 };
/** How cities and towns are framed: `radii` urban radii out, `height` m up; a walk starts `walk` radii out. */
export const TOWN_VIEW = { radii: 1.6, height: { city: 160, town: 80 }, walk: 1.15 };

const meters = (m: number) => `${Math.round(m).toLocaleString('en-US')} m`;

const portalSource: PlaceSource = {
  kind: 'tunnel',
  collect: (w) => {
    const al = w.alignments;
    if (!al) return [];
    const R = al.radius;
    return tunnelRecords(al).flatMap((t) =>
      ([0, 1] as const).map((end) => {
        const v = portalView(al, t, end);
        const position = tunnelPoint(t, t.portals[end], R).normalize();
        return {
          name: '',
          description: `${end === 0 ? 'one' : 'the other'} end of a tunnel ${Math.round(t.length)} m long`,
          position,
          view: {
            ...lookFrom(v.eye, v.target, R, PORTAL_VIEW.height),
            altitude: v.eye.length() - R,
          },
          walk: walkFacing(v.eye, position),
        };
      }),
    );
  },
};

/** One place per valley bridge (the piece at the middle of its pieces) and per river bridge, by kind. */
function bridgePlaces(w: PlaceWorld): { kind: PlaceKind; place: Omit<Place, 'kind' | 'label'> }[] {
  const al = w.alignments;
  if (!al) return [];
  const R = al.radius;
  const records = bridgeRecords(al, w.bridges ?? null);
  const pieces = new Map<number, BridgeRecord[]>();
  for (const r of records) {
    if (r.site < 0) continue;
    let list = pieces.get(r.site);
    if (!list) pieces.set(r.site, (list = []));
    list.push(r);
  }
  const chosen = [
    ...[...pieces].sort((a, b) => a[0] - b[0]).map(([, l]) => l[Math.floor((l.length - 1) / 2)]!),
    ...records.filter((r) => r.crossing >= 0 && !r.foot),
  ];
  return chosen.map((r) => {
    const v = bridgeView(r, R);
    const kind: PlaceKind =
      r.kind === BridgeKind.Rope
        ? 'rope'
        : r.site >= 0
          ? 'valley'
          : r.kind === BridgeKind.Stone
            ? 'stone'
            : 'timber';
    const ground = Math.max(0, w.heightAt?.(v.eye.clone().normalize()) ?? r.line.ground[0]!);
    const what = r.site >= 0 ? 'over a valley' : 'over a river';
    const kindName = BRIDGE_KIND_NAMES[r.kind] ?? 'stone';
    return {
      kind,
      place: {
        name: r.name,
        description: `a ${kindName} bridge ${what}, ${Math.round(r.span)} m${r.arches ? `, ${r.arches} arches` : ''}`,
        position: v.target.clone().normalize(),
        view: lookFrom(v.eye, v.target, R, Math.max(5, v.eye.length() - R - ground)),
        // On the road at the bridge's end, looking along it.
        walk: walkFacing(r.line.points[0]!, r.line.points[Math.min(1, r.line.points.length - 1)]!),
      },
    };
  });
}

const bridgeSource = (kind: PlaceKind): PlaceSource => ({
  kind,
  collect: (w) =>
    bridgePlaces(w)
      .filter((b) => b.kind === kind)
      .map((b) => b.place),
});

/** A path crossing's place (`footView`): from its path at walking height, looking along it. */
function footPlace(
  al: Alignments,
  line: BridgeLine,
  crossing: number,
  description: string,
): Omit<Place, 'kind' | 'label'> {
  const R = al.radius;
  const v = footView(al, line, crossing);
  const view = lookFrom(v.eye, v.target, R, v.height);
  view.pitch = Math.max(-FOOT_VIEW.pitch, Math.min(FOOT_VIEW.pitch, view.pitch));
  return {
    name: '',
    description,
    position: v.target.clone().normalize(),
    view,
    walk: walkFacing(v.eye, v.target),
  };
}

/** What the way over crossing `c` of a record is called. */
const wayOver = (al: Alignments, c: number) =>
  al.network[al.crossingLink[c]!] === NETWORK.Track ? 'cart track' : 'footpath';

/**
 * The rope footbridges of the footpaths (WP-2.6 part F) and the tracks (WP-2.191a): the bridge
 * records flagged `foot`, in the record's crossing order, each from its path at walking height.
 */
const footbridgeSource: PlaceSource = {
  kind: 'footbridge',
  collect: (w) => {
    const al = w.alignments;
    if (!al) return [];
    return bridgeRecords(al)
      .filter((r) => r.foot)
      .map((r) =>
        footPlace(
          al,
          r.line,
          r.crossing,
          `a rope footbridge on a ${wayOver(al, r.crossing)} over a river, ${Math.round(r.span)} m`,
        ),
      );
  },
};

/**
 * The fords of the footpaths (WP-2.6 part F) and the tracks: the stepping stones of `fordRecords`, in the record's
 * crossing order, each from its path at walking height, looking across the stream.
 */
const fordSource: PlaceSource = {
  kind: 'ford',
  collect: (w) => {
    const al = w.alignments;
    if (!al) return [];
    return fordRecords(al).map((f) =>
      footPlace(
        al,
        f.line,
        f.crossing,
        `stepping stones where a ${wayOver(al, f.crossing)} wades a stream ${Math.round(f.span)} m wide`,
      ),
    );
  },
};

/** The trail up the peak of pair `k`, named after it. */
const trailName = (g: NonNullable<PlaceWorld['graph']>, k: number) =>
  `the trail up ${g.features.names[g.peakTrails!.peak[k]!]}`;

/** The trails up the named peaks, laid or not (WP-2.124a): the peak from afar until one is laid. */
const trailSource: PlaceSource = {
  kind: 'trail',
  collect: (w) => {
    const pairs = w.graph?.peakTrails;
    if (!pairs) return [];
    const { features: f, settlements: s } = w.graph!;
    return Array.from({ length: pairs.count }, (_, k) => {
      const [peak, from] = [pairs.peak[k]!, pairs.settlement[k]!];
      const top = new Vec3d(f.anchor[3 * peak]!, f.anchor[3 * peak + 1]!, f.anchor[3 * peak + 2]!);
      const foot = new Vec3d(s.points[3 * from]!, s.points[3 * from + 1]!, s.points[3 * from + 2]!);
      const rise = Math.max(0, f.height[peak]! - Math.max(0, w.heightAt?.(top) ?? 0));
      const { min, rise: up } = FEATURE_VIEW;
      const trail = trailName(w.graph!, k);
      return {
        name: trail[0]!.toUpperCase() + trail.slice(1),
        description: `from ${s.names[from]} to the peak, ${meters(f.height[peak]!)}, ${((top.distanceTo(foot) * w.radius) / 1000).toFixed(1)} km as the crow flies`,
        position: top,
        ...viewAround(w, top, 2 * min, Math.max(120, 2 * min * up), 0, rise),
        walk: walkFacing(foot, top),
        ...{ peak, trail },
      };
    });
  },
};

/**
 * Place `p` once the trail it shows is laid. One of the kind `trail` is seen from the line (at
 * walking pace up the stretch between `TRAIL_VIEW.from` and `to` m on that climbs and winds most),
 * and a walk there starts at its foot; any other keeps the view it was given.
 */
export function trailPlace(
  p: Place,
  line: { points: Float64Array; heights: Float32Array },
  radius: number,
): Place {
  if (p.kind !== 'trail') return p;
  const { points, heights } = line;
  const n = heights.length;
  const at = (i: number) =>
    new Vec3d(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]).scale(radius + heights[i]!);
  const places = Array.from({ length: n }, (_, i) => at(i));
  const s = [0];
  for (let i = 1; i < n; i++) s.push(s[i - 1]! + places[i]!.distanceTo(places[i - 1]!));
  let best = { i: 0, j: n - 1, worth: -Infinity };
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const off = places[i]!.distanceTo(places[j]!);
      if (off < TRAIL_VIEW.from) continue;
      if (off > TRAIL_VIEW.to) break;
      // The rise seen, and how much longer the way is than the look.
      const worth = (heights[j]! - heights[i]!) / off + (s[j]! - s[i]!) / off - 1;
      if (worth > best.worth) best = { i, j, worth };
    }
  const eye = places[best.i]!;
  const target = at((best.i + best.j) >> 1)
    .add(places[best.j]!)
    .scale(0.5);
  eye.addScaled(eye.clone().normalize(), TRAIL_VIEW.eye);
  return {
    ...p,
    position: target.clone().normalize(),
    view: lookFrom(eye, target, radius, TRAIL_VIEW.eye),
    walk: walkFacing(places[0]!, places[Math.min(n - 1, 5)]!),
  };
}

const wonderSource: PlaceSource = {
  kind: 'wonder',
  collect: (w) => {
    const g = w.graph;
    if (!g) return [];
    const f = g.features;
    return wonderStations(f, g.wonders, w.radius, w.heightAt, w.wonderSites).map((st) => {
      const id = Number(st.key.slice('wonder-'.length));
      const at = w.wonderSites?.get(id) ?? [
        f.anchor[3 * id]!,
        f.anchor[3 * id + 1]!,
        f.anchor[3 * id + 2]!,
      ];
      const position = new Vec3d(at[0], at[1], at[2]).normalize();
      const toward = position.clone().sub(st.point);
      const walkAt = st.point
        .clone()
        .addScaled(
          toward,
          Math.max(0, 1 - FEATURE_VIEW.walk / Math.max(1, toward.length() * w.radius)),
        )
        .normalize();
      return {
        name: f.names[id] ?? '',
        description: `a natural wonder: ${WONDER_KIND_NAMES[f.measure[id]!] ?? 'wonder'}`,
        position,
        view: { spot: st.point.clone(), heading: st.facing, pitch: st.pitch, height: st.height },
        walk: walkFacing(walkAt, position),
      };
    });
  },
};

const featureSource: PlaceSource = {
  kind: 'feature',
  collect: (w) => {
    const g = w.graph;
    if (!g) return [];
    const f = g.features;
    const out: Omit<Place, 'kind' | 'label'>[] = [];
    for (let i = 0; i < f.count; i++) {
      if (!FEATURE_PLACES.has(f.kind[i]!) || !f.names[i]) continue;
      const center = new Vec3d(f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!);
      const peak = f.kind[i] === FeatureKind.Peak;
      const d = Math.min(
        FEATURE_VIEW.max,
        Math.max(FEATURE_VIEW.min * (peak ? 2 : 1), f.extent[i]! * FEATURE_VIEW.share),
      );
      const rise = peak ? Math.max(0, f.height[i]! - Math.max(0, w.heightAt?.(center) ?? 0)) : 0;
      const kindName = FEATURE_KIND_NAMES[f.kind[i]!] ?? 'feature';
      out.push({
        name: f.names[i]!,
        description: peak ? `a peak, ${Math.round(f.height[i]!)} m` : `a ${kindName}`,
        position: center,
        ...viewAround(w, center, d, Math.max(120, d * FEATURE_VIEW.rise), FEATURE_VIEW.walk, rise),
      });
    }
    return out;
  },
};

const townSource = (kind: 'city' | 'town'): PlaceSource => ({
  kind,
  collect: (w) => {
    const st = w.graph?.settlements;
    if (!st) return [];
    const out: Omit<Place, 'kind' | 'label'>[] = [];
    for (let i = 0; i < st.cells.length; i++) {
      const pop = st.population[i]!;
      if (settlementKind(pop) !== kind) continue;
      const center = new Vec3d(st.points[3 * i]!, st.points[3 * i + 1]!, st.points[3 * i + 2]!);
      const r = urbanRadius(pop);
      out.push({
        name: st.names[i] ?? '',
        description: `a ${kind} of about ${(Math.round(pop / 1000) * 1000).toLocaleString('en-US')} people`,
        position: center,
        ...viewAround(w, center, r * TOWN_VIEW.radii, TOWN_VIEW.height[kind], r * TOWN_VIEW.walk),
      });
    }
    return out;
  },
});

/** How the landforms are framed: the eye `eye` m over the road, the pitch within ±`pitch` rad. */
export const LANDFORM_VIEW = { eye: 2, pitch: 15 * DEG };

/** Meters as a list shows them: 10,874 m. */

/**
 * The world's highest summit, under its peak's name: from its viewpoint some kilometers out
 * (`summitView`), looking at the top, its height as the tiles draw it (`Summit.tile`), else the
 * global grid's; a walk starts below the top on its gentlest side.
 */
const summitSource: PlaceSource = {
  kind: 'summit',
  collect: (w) => {
    const s = w.summit;
    if (!s) return [];
    const R = w.radius;
    const top = s.tile ?? { at: s.at, height: s.height };
    const eye = s.eye.clone().scale(R + s.eyeGround + s.eyeHeight);
    const target = top.at.clone().scale(R + top.height);
    return [
      {
        name: s.name ?? '',
        label: s.name || 'the highest summit',
        description: `${s.tile ? '' : 'about '}${meters(s.tile ? top.height : Math.round(top.height / 100) * 100)}, the tallest mountain of the world, seen from ${(s.distance / 1000).toFixed(0)} km`,
        position: top.at.clone(),
        view: lookFrom(eye, target, R, s.eyeHeight),
        walk: walkFacing(s.walk, top.at),
      },
    ];
  },
};

/** The landform kinds as the place kinds name them. */
const LANDFORM_PLACE: Record<LandformKind, PlaceKind> = {
  cuesta: 'cuesta',
  hogback: 'hogback',
  'mesa-edge': 'mesa',
  butte: 'butte',
};

/** What a landform's line says: its kind, its rocks and its beds. */
export function landformDescription(s: LandformSite): string {
  const cap = ROCK_KIND_NAMES[s.cap] ?? 'rock';
  const soft = ROCK_KIND_NAMES[s.soft] ?? 'rock';
  const dip = `${Math.max(1, Math.round(s.dip / DEG))}°`;
  const from = `seen from a road ${(s.distance / 1000).toFixed(1)} km off`;
  switch (s.kind) {
    case 'cuesta':
      return `a cuesta of ${cap} over ${soft}, its beds dipping ${dip}, ${from}`;
    case 'hogback':
      return `a hogback of ${cap} over ${soft}, its beds dipping ${dip}, ${from}`;
    case 'mesa-edge':
      return `a mesa edge of ${cap} over ${soft} on flat beds, ${from}`;
    case 'butte':
      return `a butte capped with ${cap} over ${soft}, ${from}`;
  }
}

/**
 * The landforms of one kind the layered rock cuts (`findLandformSites`): from the road at
 * walking height, looking at the landform's face halfway up to its top.
 */
const landformSource = (kind: PlaceKind): PlaceSource => ({
  kind,
  collect: (w) => {
    const R = w.radius;
    return (w.landforms ?? [])
      .filter((s) => LANDFORM_PLACE[s.kind] === kind)
      .map((s) => {
        const eye = s.eye.clone().scale(R + s.eyeGround + LANDFORM_VIEW.eye);
        const target = s.at.clone().scale(R + s.aim);
        const view = lookFrom(eye, target, R, LANDFORM_VIEW.eye);
        view.pitch = Math.max(-LANDFORM_VIEW.pitch, Math.min(LANDFORM_VIEW.pitch, view.pitch));
        return {
          name: '',
          description: landformDescription(s),
          position: s.at.clone(),
          view,
          walk: walkFacing(s.eye, s.at),
        };
      });
  },
});

/**
 * The review places of the world's seed (D-643, `reviewPlaces.ts`), newest package first: each
 * from its own eye or, naming another place (`tunnel:46`), from that place's view and walk.
 */
const reviewSource: PlaceSource = {
  kind: 'review',
  collect: (w) => {
    const entries = reviewEntriesFor(
      w.reviews ?? (reviewData as ReviewFile),
      w.seed,
      !!w.graph?.settlements.given,
    );
    if (entries.length === 0) return [];
    // The other kinds' places, for the entries that name one (collected once, on demand).
    let others: Place[] | null = null;
    const out: (Omit<Place, 'kind' | 'label'> & { label: string })[] = [];
    for (const e of entries) {
      const pose = reviewPose(e);
      let place: Omit<Place, 'kind' | 'label'> | null = null;
      if (pose) {
        place = {
          name: '',
          description: reviewLine(e, w.history),
          position: pose.spot.clone(),
          view: {
            spot: pose.spot.clone(),
            heading: pose.heading,
            pitch: pose.pitch,
            height: pose.height,
            ...(pose.altitude !== undefined ? { altitude: pose.altitude } : {}),
          },
          walk: { spot: pose.spot.clone(), heading: pose.heading },
        };
      } else if (e.place) {
        others ??= placeRegistry({ ...w, reviews: { places: [] } });
        const p = resolveGoto(e.place, others);
        if (p) place = { ...p, name: '', description: reviewLine(e, w.history) };
      }
      if (!place) continue;
      if (e.clock) place = { ...place, view: { ...place.view, clock: e.clock } };
      const shown = e.trail === undefined ? undefined : pairNamed(w.graph, e.trail);
      const trail = shown === undefined ? {} : { peak: shown, trail: `the trail up ${e.trail}` };
      const town = e.town === undefined ? {} : { town: e.town };
      out.push({ ...place, ...trail, ...town, label: reviewLabel(e) });
    }
    return out;
  },
};

/**
 * How many review places of the seed need its other world: the one with the engine's own towns where
 * a history settled this one (`given`), and the other way round.
 */
export const reviewsOfOther = (seed: WorldSeed, given: boolean): number =>
  reviewsElsewhere(reviewData as ReviewFile, seed, given);

/** The peak called `name` where a trail leads up it. */
function pairNamed(g: PlaceWorld['graph'], name: string): number | undefined {
  return g?.peakTrails && [...g.peakTrails.peak].find((p) => g.features.names[p] === name);
}

/** The kinds whose places are checked on the tiles after start (the summit and the landforms). */
export const SIGHT_KINDS: readonly PlaceKind[] = ['summit', 'cuesta', 'hogback', 'mesa', 'butte'];

/** The kinds on the footpaths and the tracks: listed once every one is laid (WP-2.174b). */
export const PATH_KINDS: readonly PlaceKind[] = ['footbridge', 'ford'];

/** The kinds of place, in the lists' order: a new kind is an entry here. */
export const PLACE_SOURCES: readonly PlaceSource[] = [
  reviewSource,
  portalSource,
  bridgeSource('valley'),
  bridgeSource('stone'),
  bridgeSource('rope'),
  bridgeSource('timber'),
  footbridgeSource,
  fordSource,
  trailSource,
  wonderSource,
  summitSource,
  landformSource('cuesta'),
  landformSource('hogback'),
  landformSource('mesa'),
  landformSource('butte'),
  featureSource,
  townSource('city'),
  townSource('town'),
];

/** Every place of a world, kind by kind in `PLACE_SOURCES` order. */
export function placeRegistry(w: PlaceWorld): Place[] {
  const out: Place[] = [];
  for (const src of PLACE_SOURCES) {
    const list = src.collect(w);
    list.forEach((p, n) =>
      out.push({
        ...p,
        kind: src.kind,
        label: p.label ?? (p.name || `${PLACE_LABELS[src.kind]} ${n}`),
      }),
    );
  }
  return out;
}

/** The places of one kind, in registry order. */
export function placesOf(places: readonly Place[], kind: PlaceKind): Place[] {
  return places.filter((p) => p.kind === kind);
}

/** The index (in `places`) of the place nearest a unit direction, or −1 for none. */
export function nearestPlace(places: readonly Place[], spot: Readonly<Vec3d>): number {
  let best = -1;
  let bestD = Infinity;
  places.forEach((p, i) => {
    const d = p.position.distanceTo(spot);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/**
 * `?goto=`: a kind and its nth place (`tunnel:3`, or `tunnel` for the first; a kind's label
 * works too), a place's index in the registry (`17`), or its name (`Kessar Bridge`, matched
 * whole first, then as a prefix, ignoring case). The place, or null.
 */
export function resolveGoto(s: string | null, places: readonly Place[]): Place | null {
  if (!s) return null;
  const text = s.trim();
  const [k, n] = text.split(':');
  const key = (k ?? '').trim().toLowerCase();
  const kind = PLACE_KINDS.find(
    (x) => x === key || PLACE_LABELS[x] === key || PLACE_LABELS[x].startsWith(key + ' '),
  );
  if (kind) {
    const list = placesOf(places, kind);
    const i = n === undefined ? 0 : Math.floor(Number(n));
    return list[Number.isFinite(i) && i >= 0 ? Math.min(i, list.length - 1) : 0] ?? null;
  }
  if (/^\d+$/.test(text)) return places[Number(text)] ?? null;
  const lower = text.toLowerCase();
  return (
    places.find((p) => p.name.toLowerCase() === lower) ??
    places.find((p) => p.name.toLowerCase().startsWith(lower)) ??
    null
  );
}
