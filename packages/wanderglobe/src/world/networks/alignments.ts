/**
 * The alignment tier's stored record: every aligned link of a
 * world in flat typed arrays, kept with the world in IndexedDB, and what the
 * renderer and the terrain read from it.
 *
 * Points are stored as float32 offsets (m) from a float64 origin per link (the
 * link's first point on the sphere): within a few hundred kilometers float32
 * keeps them to centimeters, at half the bytes.
 */
import * as exact from '../../core/exact';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { CARVE, Carver, CARVE_WORDS } from '../edits/carving';
import { CORRIDOR_BANKS } from '../edits/corridor';
import type { GeologyRecord } from '../geology/record';
import { ORGANIC, roadOrganic } from '../edits/organic';
import type { CorridorEdit } from '../edits/corridor';
import { TERRAFORM } from '../edits/mouth';
import type { MouthEdit } from '../edits/mouth';
import { boreHalfWidth, STRUCTURE } from './alignment';
import type { AlignedLink, ClassKey, Network } from './link';
import { CLASS_KEYS, CROSSING_FIELDS, NETWORK, onGround, UNROUTED } from './link';
import { BridgeKind, RoadClass } from '../graph/graph';
import type { BridgeList } from '../graph/graph';
import { archCount, bridgeKind } from '../graph/bridges';
import { FORMATION_HALF_WIDTH } from './pieces';
import { ROAD_KINDS, ROUTE_CLASSES } from './router';
import { ORGANIC_ROADS, ORGANIC_SWITCHES, roadSection } from './organicRoads';
import type { OrganicSwitches } from './organicRoads';

/**
 * Version of the stored record and the stage that made it: a stored record of another is aligned
 * anew. 13: no road runs in a river it does not cross (`banks.ts`, WP-2.296). 12: no road or path is
 * laid under the sea (`underSea`, WP-2.202). 11: the record carries the ground's rise across each
 * road point (`side`, WP-2.103a), from which the roads' berms are baked at load; the plans, profiles
 * and structures are unchanged.
 * A record says whether its roads' plans wobble (`wobble`, WP-2.104a, D-726: off by default,
 * `?roadWobble=1`); absent, they do not, so a record of version 11 without it is the default's.
 */
export const ALIGNMENT_VERSION = 13;

export interface Alignments {
  version: number;
  radius: number;
  count: number;
  network: Uint8Array;
  line: Int32Array;
  /** Point range of link k: [offsets[k], offsets[k + 1]). */
  offsets: Uint32Array;
  /** Per link: its first point × radius (m), xyz. */
  origin: Float64Array;
  /** Per point: position − origin (m), xyz. */
  offset: Float32Array;
  design: Float32Array;
  ground: Float32Array;
  /**
   * Per point: the ground's rise across the road, left then right (m/m outward, `linkSides`,
   * WP-2.103), for the berms' bake; absent before alignment version 10.
   */
  side?: Float32Array;
  /**
   * Whether the roads' plans wobble (WP-2.104a, D-726): the app aligns a stored record anew when
   * its wobble differs from the one asked (`?roadWobble=1`); absent, they do not.
   */
  wobble?: boolean;
  /**
   * The version of the water plan whose rivers the roads cross (`WATER_VERSION`; 0 or absent: the
   * rivers of before the plan). The app aligns a stored record of another anew.
   */
  water?: number;
  structure: Uint8Array;
  cls: Uint8Array;
  /** Per link: pieces routed by a fallback class, by the last resort, and left on their chord. */
  fellBack: Uint16Array;
  forced: Uint16Array;
  unrouted: Uint16Array;
  /** Time the stage took (ms) and the tiles it synthesized. */
  ms: number;
  tiles: number;
  /** The data tiles synthesized for the profile's ground (WP-2.93a); absent before generator 28. */
  groundTiles?: number;
  /**
   * River crossings: CROSSING_FIELDS each (arc length along the
   * link, point, river index segment, width, span, deck elevation, |sin|), the
   * link of each, and the network bridge it is (`matchBridges`: index into its
   * network's bridge list), or −1 for a bridge the network tier does not know.
   */
  crossings: Float64Array;
  crossingLink: Int32Array;
  crossingBridge: Int32Array;
}

/** Packs aligned links (in any order) into the stored record, sorted by link id. */
export function packAlignments(
  links: readonly AlignedLink[],
  radius: number,
  stats: { ms: number; tiles: number; groundTiles?: number },
): Alignments {
  const sorted = [...links].sort((a, b) => a.id - b.id);
  const count = sorted.length;
  let n = 0;
  let nc = 0;
  for (const l of sorted) {
    n += l.design.length;
    nc += l.crossings.length / CROSSING_FIELDS;
  }
  const al: Alignments = {
    version: ALIGNMENT_VERSION,
    radius,
    count,
    network: new Uint8Array(count),
    line: new Int32Array(count),
    offsets: new Uint32Array(count + 1),
    origin: new Float64Array(count * 3),
    offset: new Float32Array(n * 3),
    design: new Float32Array(n),
    ground: new Float32Array(n),
    side: new Float32Array(n * 2),
    structure: new Uint8Array(n),
    cls: new Uint8Array(n),
    fellBack: new Uint16Array(count),
    forced: new Uint16Array(count),
    unrouted: new Uint16Array(count),
    ms: stats.ms,
    tiles: stats.tiles,
    groundTiles: stats.groundTiles ?? 0,
    crossings: new Float64Array(nc * CROSSING_FIELDS),
    crossingLink: new Int32Array(nc),
    crossingBridge: new Int32Array(nc).fill(-1),
  };
  let o = 0;
  let c = 0;
  sorted.forEach((l, k) => {
    al.network[k] = l.network;
    al.line[k] = l.line;
    al.offsets[k] = o;
    al.crossings.set(l.crossings, c * CROSSING_FIELDS);
    for (let q = 0; q < l.crossings.length / CROSSING_FIELDS; q++) al.crossingLink[c++] = k;
    al.fellBack[k] = l.fellBack;
    al.forced[k] = l.forced;
    al.unrouted[k] = l.unrouted;
    const ox = l.points[0]! * radius;
    const oy = l.points[1]! * radius;
    const oz = l.points[2]! * radius;
    al.origin.set([ox, oy, oz], k * 3);
    for (let i = 0; i < l.design.length; i++, o++) {
      al.offset[o * 3] = l.points[i * 3]! * radius - ox;
      al.offset[o * 3 + 1] = l.points[i * 3 + 1]! * radius - oy;
      al.offset[o * 3 + 2] = l.points[i * 3 + 2]! * radius - oz;
      al.design[o] = l.design[i]!;
      al.ground[o] = l.ground[i]!;
      if (l.sides) {
        al.side![o * 2] = l.sides[i * 2]!;
        al.side![o * 2 + 1] = l.sides[i * 2 + 1]!;
      }
      al.structure[o] = l.structure[i]!;
      al.cls[o] = l.cls[i]!;
    }
  });
  al.offsets[count] = o;
  return al;
}

type RecordArray =
  Float64Array | Float32Array | Int32Array | Uint32Array | Uint16Array | Uint8Array;

/**
 * One record of `a`'s links and then `b`'s: where every id of `a` lies before every id of `b`, what
 * `packAlignments` makes of them all, but for its clocks, which are summed.
 */
export function joinAlignments(a: Alignments, b: Alignments): Alignments {
  const end = a.design.length;
  const join = <T extends RecordArray>(x: T, y: T): T => {
    const out = new (x.constructor as new (n: number) => T)(x.length + y.length);
    out.set(x);
    out.set(y, x.length);
    return out;
  };
  return {
    ...a,
    count: a.count + b.count,
    network: join(a.network, b.network),
    line: join(a.line, b.line),
    offsets: join(
      a.offsets.subarray(0, a.count),
      b.offsets.map((o) => o + end),
    ),
    origin: join(a.origin, b.origin),
    offset: join(a.offset, b.offset),
    design: join(a.design, b.design),
    ground: join(a.ground, b.ground),
    ...(a.side && b.side ? { side: join(a.side, b.side) } : {}),
    structure: join(a.structure, b.structure),
    cls: join(a.cls, b.cls),
    fellBack: join(a.fellBack, b.fellBack),
    forced: join(a.forced, b.forced),
    unrouted: join(a.unrouted, b.unrouted),
    ms: a.ms + b.ms,
    tiles: a.tiles + b.tiles,
    groundTiles: (a.groundTiles ?? 0) + (b.groundTiles ?? 0),
    crossings: join(a.crossings, b.crossings),
    crossingLink: join(
      a.crossingLink,
      b.crossingLink.map((k) => k + a.count),
    ),
    crossingBridge: join(a.crossingBridge, b.crossingBridge),
  };
}

/**
 * The first `n` links of `al` as a record of their own, over the same memory: not to be stored or
 * sent, which would take the whole along.
 */
export function firstLinks(al: Alignments, n: number): Alignments {
  if (n >= al.count) return al;
  const points = al.offsets[n]!;
  let c = 0;
  while (c < al.crossingLink.length && al.crossingLink[c]! < n) c++;
  return {
    ...al,
    count: n,
    network: al.network.subarray(0, n),
    line: al.line.subarray(0, n),
    offsets: al.offsets.subarray(0, n + 1),
    origin: al.origin.subarray(0, n * 3),
    offset: al.offset.subarray(0, points * 3),
    design: al.design.subarray(0, points),
    ground: al.ground.subarray(0, points),
    ...(al.side ? { side: al.side.subarray(0, points * 2) } : {}),
    structure: al.structure.subarray(0, points),
    cls: al.cls.subarray(0, points),
    fellBack: al.fellBack.subarray(0, n),
    forced: al.forced.subarray(0, n),
    unrouted: al.unrouted.subarray(0, n),
    crossings: al.crossings.subarray(0, c * CROSSING_FIELDS),
    crossingLink: al.crossingLink.subarray(0, c),
    crossingBridge: al.crossingBridge.subarray(0, c),
  };
}

/**
 * The roads and the paths of `al` without its tracks, which are its last links: what the trails up
 * the peaks are laid by (WP-2.191a).
 */
export function withoutTracks(al: Alignments): Alignments {
  let n = al.count;
  while (n > 0 && al.network[n - 1] === NETWORK.Track) n--;
  return firstLinks(al, n);
}

/** A record of the links `ks` of `al` alone, in that order; its clocks are none. */
export function pickLinks(al: Alignments, ks: readonly number[]): Alignments {
  /** Each link's `per` values from the array, or those of its points or crossings. */
  const pick = <T extends RecordArray>(
    x: T,
    per: number,
    span: (k: number) => [number, number],
  ): T => {
    const parts = ks.map((k) => {
      const [from, to] = span(k);
      return x.subarray(from * per, to * per);
    });
    const n = parts.reduce((sum, p) => sum + p.length, 0);
    const out = new (x.constructor as new (n: number) => T)(n);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };
  const link = (k: number): [number, number] => [k, k + 1];
  const points = (k: number): [number, number] => [al.offsets[k]!, al.offsets[k + 1]!];
  // The crossings lie in the links' order.
  const crossings = new Map<number, [number, number]>();
  al.crossingLink.forEach((k, c) => {
    const span = crossings.get(k);
    if (span) span[1] = c + 1;
    else crossings.set(k, [c, c + 1]);
  });
  const crossed = (k: number): [number, number] => crossings.get(k) ?? [0, 0];
  const offsets = new Uint32Array(ks.length + 1);
  ks.forEach((k, i) => (offsets[i + 1] = offsets[i]! + points(k)[1] - points(k)[0]));
  return {
    ...al,
    count: ks.length,
    network: pick(al.network, 1, link),
    line: pick(al.line, 1, link),
    offsets,
    origin: pick(al.origin, 3, link),
    offset: pick(al.offset, 3, points),
    design: pick(al.design, 1, points),
    ground: pick(al.ground, 1, points),
    ...(al.side ? { side: pick(al.side, 2, points) } : {}),
    structure: pick(al.structure, 1, points),
    cls: pick(al.cls, 1, points),
    fellBack: pick(al.fellBack, 1, link),
    forced: pick(al.forced, 1, link),
    unrouted: pick(al.unrouted, 1, link),
    ms: 0,
    tiles: 0,
    groundTiles: 0,
    crossings: pick(al.crossings, CROSSING_FIELDS, crossed),
    crossingLink: Int32Array.from(
      ks.flatMap((k, i) => Array<number>(crossed(k)[1] - crossed(k)[0]).fill(i)),
    ),
    crossingBridge: pick(al.crossingBridge, 1, crossed),
  };
}

/** Unit direction of point `i` of link `k`. */
export function alignedPoint(al: Alignments, k: number, i: number, out = new Vec3d()): Vec3d {
  return out
    .set(
      al.origin[k * 3]! + al.offset[i * 3]!,
      al.origin[k * 3 + 1]! + al.offset[i * 3 + 1]!,
      al.origin[k * 3 + 2]! + al.offset[i * 3 + 2]!,
    )
    .normalize();
}

/** Corridor priority per class: where two overlap, the larger class's formation wins. */
export const CLASS_PRIORITY: Record<ClassKey, number> = {
  main: 4,
  local: 2,
  mountainRoad: 1,
  track: 0,
  footpath: -1,
  trail: -2,
};

export { boreHalfWidth, TUNNEL_MARGIN } from './alignment';

/**
 * The mouth corridors (WP-2.2e): at each end of a tunnel where a road on the ground meets
 * it, the approach is graded once more, `MOUTH.approach` m out from where its cutting ends
 * (halfway to a mouth facing it along the road),
 * with a priority over every class (`MOUTH.priority`) so a neighbor's bank (a switchback's
 * leg, another road) never lifts the ground before a portal, on a formation at least the
 * bore's half-width plus `MOUTH.side` wide, its cut bank reaching `MOUTH.reach` m beyond it
 * (less near another mouth, at least `MOUTH.least`), fading over at most `MOUTH.fade` m.
 * Beside the cone, the mouth's terraform (`mouthTerraform`, D-475) grades the hillside
 * round the face into a shoulder — the ground deforms to receive the road, and only the
 * entrance itself is a hole.
 */
export const MOUTH = { approach: 30, side: 0.5, priority: 8, reach: 14, least: 3, fade: 6 };

/** A tunnel's mouth: where the corridor before it ends, and which way the road leaves. */
export interface TunnelMouth {
  link: number;
  /** The corridor's last point at the tunnel (the cone's apex), and the road's way out (±1). */
  apex: number;
  out: 1 | -1;
  /** The mouth's formation half-width (m). */
  halfWidth: number;
  /** How far its cut bank reaches beyond the formation (m): less near another mouth. */
  bank: number;
  /** How far the terraform's shoulder reaches beyond the formation (m): the deeper the face
   * stands in the hill, the further it grades (D-475). */
  skirt: number;
  /** How far out along the road it grades (m): halfway to a mouth facing it, at most `MOUTH.approach`. */
  approach: number;
  main: boolean;
}

/** Every mouth of a carved tunnel with a road on the ground before it. */
export function tunnelMouths(al: Alignments): TunnelMouth[] {
  const out: TunnelMouth[] = [];
  const main = CLASS_KEYS.indexOf('main');
  const onCorridor = (q: number) =>
    al.structure[q] === STRUCTURE.Corridor && al.cls[q] !== UNROUTED;
  for (let k = 0; k < al.count; k++)
    for (const [i0, i1] of structureRuns(al, k, STRUCTURE.Tunnel)) {
      const first = al.structure[i0] === STRUCTURE.Tunnel ? i0 : i0 + 1;
      const isMain = al.cls[first] === main;
      const mouth = (q: number, apex: number, o: 1 | -1) =>
        out.push({
          link: k,
          apex,
          out: o,
          halfWidth: Math.max(
            FORMATION_HALF_WIDTH[CLASS_KEYS[al.cls[q]!]!],
            boreHalfWidth(isMain) + MOUTH.side,
          ),
          bank: MOUTH.reach,
          // The terraform's reach: the deeper the face stands in the hill, the further the
          // skirt grades the hillside round it (D-475), from a shoulder at grade to the cap.
          skirt: Math.min(
            TERRAFORM.reach,
            Math.max(
              TERRAFORM.least,
              Math.abs(al.ground[apex]! - al.design[apex]!) * TERRAFORM.run,
            ),
          ),
          approach: MOUTH.approach,
          main: isMain,
        });
      // The corridor before the run ends on its first tunnel point; the one after starts on
      // the run's last point (`alignmentCorridors`).
      if (onCorridor(i0) && i0 !== first) mouth(i0, first, -1);
      if (onCorridor(i1)) mouth(i1, i1, 1);
    }
  // Two mouths facing each other along a road (a cutting between two tunnels) grade it
  // halfway each, their banks short of the other's face.
  const p = new Vec3d();
  const q = new Vec3d();
  for (let a = 0; a + 1 < out.length; a++) {
    const m = out[a]!;
    const n = out[a + 1]!;
    if (m.link !== n.link || m.out !== 1 || n.out !== -1 || n.apex <= m.apex) continue;
    let d = 0;
    for (let i = m.apex + 1; i <= n.apex; i++)
      d +=
        alignedPoint(al, m.link, i, p).distanceTo(alignedPoint(al, m.link, i - 1, q)) * al.radius;
    for (const x of [m, n]) {
      x.approach = Math.min(x.approach, d / 2);
      x.bank = Math.min(x.bank, Math.max(MOUTH.least, d / 2 - x.halfWidth - 4));
    }
  }
  // A mouth's bank stops short of every other mouth (a short tunnel's other end, a tunnel
  // close by), where two mouths' edits of one priority would average each other's banks.
  const at = out.map((m) => alignedPoint(al, m.link, m.apex));
  for (let a = 0; a < out.length; a++)
    for (let b = 0; b < out.length; b++) {
      if (a === b) continue;
      const d = at[a]!.distanceTo(at[b]!) * al.radius;
      const m = out[a]!;
      m.bank = Math.min(m.bank, Math.max(MOUTH.least, d - m.halfWidth - out[b]!.halfWidth));
    }
  return out;
}

/**
 * The mouth's cone: the approach from its apex out along the road. Null where the approach
 * is too short to shape (a bridge mouth, an unrouted piece): the face stands at the run's
 * end point.
 */
function mouthCorridor(al: Alignments, m: TunnelMouth): CorridorEdit | null {
  const o = al.offsets[m.link]!;
  const e = al.offsets[m.link + 1]!;
  const pts: Vec3d[] = [alignedPoint(al, m.link, m.apex)];
  const z: number[] = [al.design[m.apex]!];
  let run = 0;
  for (let i = m.apex + m.out; i >= o && i < e && run < m.approach; i += m.out) {
    const p = alignedPoint(al, m.link, i);
    const d = p.distanceTo(pts[pts.length - 1]!) * al.radius;
    if (run + d > m.approach) {
      // End at the approach's length, between two points.
      const f = (m.approach - run) / d;
      const prev = pts[pts.length - 1]!;
      pts.push(
        prev
          .clone()
          .scale(1 - f)
          .addScaled(p, f)
          .normalize(),
      );
      z.push(z[z.length - 1]! + (al.design[i]! - z[z.length - 1]!) * f);
      break;
    }
    run += d;
    pts.push(p);
    z.push(al.design[i]!);
    if (al.structure[i] !== STRUCTURE.Corridor) break;
  }
  if (pts.length < 2) return null;
  return {
    points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
    elevation: Float64Array.from(z),
    halfWidth: m.halfWidth,
    ...CORRIDOR_BANKS,
    fade: Math.min(MOUTH.fade, m.bank / 2),
    reach: m.halfWidth + m.bank,
    priority: MOUTH.priority,
    // Past the apex the cone runs on at the bore floor's grade (WP-2.91, D-511), so the ground
    // meets the floor at the portal's face, `foot` m further in, at the floor's own height.
    extend: [floorGradeIn(al, m), 0],
  };
}

/**
 * The bore floor's rise per meter from a mouth's apex into the hill (m/m, negative where it
 * falls inward): the design from the apex to the run's next point inside.
 */
export function floorGradeIn(al: Alignments, m: TunnelMouth): number {
  const inner = m.apex - m.out;
  if (inner < al.offsets[m.link]! || inner >= al.offsets[m.link + 1]!) return 0;
  const d =
    alignedPoint(al, m.link, inner).distanceTo(alignedPoint(al, m.link, m.apex)) * al.radius;
  return d > 0 ? (al.design[inner]! - al.design[m.apex]!) / d : 0;
}

/**
 * The corridor edits of every link: one per run of points carried on
 * the ground in one class, its banks reaching as far as its deepest cut or
 * fill needs, and one at each tunnel's mouth (`MOUTH`). Unrouted pieces, bridges,
 * arches and tunnels get none. Each road's corridor carries its organic draw from the world's
 * `seed` (its age and its banks' waves, `roadOrganic`, D-508, WP-2.94a), one per link and class;
 * a null seed keeps the plain banks (the tests of other things). With the world's `geology` (and a
 * seed) each road's banks are carved by the ground at each point (carving.ts, WP-2.95a), its
 * reach from the gentlest run and widest berm and benches it carries.
 */
export function alignmentCorridors(
  al: Alignments,
  seed: WorldSeed | null,
  geology: GeologyRecord | null = null,
  organic: Pick<OrganicSwitches, 'camber' | 'width' | 'undulation'> = ORGANIC_SWITCHES,
): CorridorEdit[] {
  const out: CorridorEdit[] = [];
  const p = new Vec3d();
  const carver = seed !== null && geology ? new Carver(geology) : null;
  const run = Math.max(CORRIDOR_BANKS.fillRun, CORRIDOR_BANKS.cutRun);
  // The mouths' cones, and how far along the road each one acts from its apex: its length and
  // its reach past its end (D-572 (f)), keyed by the link and the apex's point.
  const cones: CorridorEdit[] = [];
  const coneAt = new Map<string, number>();
  const apexes: Vec3d[] = [];
  for (const m of tunnelMouths(al)) {
    apexes.push(alignedPoint(al, m.link, m.apex));
    const c = mouthCorridor(al, m);
    if (!c) continue;
    cones.push(c);
    coneAt.set(`${m.link}:${m.apex}:${m.out}`, polylineLength(c.points, al.radius) + c.reach);
  }
  for (let k = 0; k < al.count; k++) {
    // A path or a track edits no ground (D-066): its links ride the record (D-582, eager) but
    // never the edit stack — the marks and the map read them, the terrain does not.
    if (onGround(al.network[k]!)) continue;
    const end = al.offsets[k + 1]!;
    let i = al.offsets[k]!;
    while (i < end) {
      const c = al.cls[i]!;
      if (al.structure[i] !== STRUCTURE.Corridor || c === UNROUTED) {
        i++;
        continue;
      }
      let j = i;
      let deep = 0;
      while (j < end && al.structure[j] === STRUCTURE.Corridor && al.cls[j] === c) {
        deep = Math.max(deep, Math.abs(al.design[j]! - al.ground[j]!));
        j++;
      }
      // The run ends where the next stretch begins, so the formation reaches it.
      const last = Math.min(j, end - 1);
      if (last > i) {
        const n = last - i + 1;
        const points = new Float64Array(n * 3);
        const elevation = new Float64Array(n);
        const carve = carver ? new Float64Array(n * CARVE_WORDS) : null;
        // The banks' widest run per m of depth, and the widest berm, for the reach.
        let bankRun = run;
        let berm = 0;
        for (let q = 0; q < n; q++) {
          alignedPoint(al, k, i + q, p);
          points.set([p.x, p.y, p.z], q * 3);
          elevation[q] = al.design[i + q]!;
          if (carve) {
            const c = q * CARVE_WORDS;
            carver!.carve(p, al.ground[i + q]!, al.design[i + q]!, carve, c);
            bankRun = Math.max(
              bankRun,
              carve[c + 1]!,
              carve[c + 2]!,
              carve[c]! + carve[c + 5]! / CARVE.benchEvery,
            );
            berm = Math.max(berm, carve[c + 4]!);
          }
        }
        const key = CLASS_KEYS[c]!;
        const halfWidth = FORMATION_HALF_WIDTH[key];
        // A mouth's cone at either end: the road's shape plain over the cone (D-572 (f)).
        const head = coneAt.get(`${k}:${i}:1`);
        const tail = coneAt.get(`${k}:${last}:-1`);
        const plain: [number, number] | null =
          head === undefined && tail === undefined
            ? null
            : [
                head ?? -ORGANIC.noEnd,
                tail === undefined ? ORGANIC.noEnd : polylineLength(points, al.radius) - tail,
              ];
        // The ground's detail it keeps (WP-2.102), faded in from its pinned ends: the run's ends
        // (an abutment, a link's end), a mouth's cone with the portal's seam beyond it, and
        // clear of every other portal its banks pass (`retentionSpan`, MOUTH_PIN).
        const length = polylineLength(points, al.radius);
        const kept = ROAD_RETENTION[key];
        const reach = halfWidth + deep * bankRun + berm + CORRIDOR_BANKS.fade + 2;
        const [from, to] = retentionSpan(
          points,
          reach,
          head === undefined ? 0 : head + MOUTH_PIN,
          tail === undefined ? length : length - tail - MOUTH_PIN,
          apexes,
          al.radius,
        );
        const retain = { surface: kept.surface, bank: kept.bank, from, to, fade: kept.fade };
        // The organic road's surface (WP-2.104a): its width, crossfall, crown and undulation,
        // pinned where the retention is (D-663: the ends, the abutments, every portal's seam).
        const surface =
          seed === null
            ? null
            : roadSection(
                {
                  key,
                  points,
                  station: stationsOf(points, al.radius),
                  design: elevation,
                  ground: al.ground.subarray(i, i + n),
                  side: al.side ?? null,
                  first: i,
                  span: [from, to],
                  fade: ORGANIC_ROADS[key]?.pin ?? kept.fade,
                  halfWidth,
                  seed,
                  link: k,
                  switches: organic,
                },
                al.radius,
              );
        out.push({
          points,
          elevation,
          halfWidth,
          retain,
          ...CORRIDOR_BANKS,
          // The widest the organic width makes the formation, and its section's lift at the edge.
          reach: surface ? reach + Math.max(...surface.halfWidth) - halfWidth : reach,
          ...(surface ? { surface } : {}),
          priority: CLASS_PRIORITY[key],
          ...(seed === null ? {} : { organic: roadOrganic(seed, k, CLASS_PRIORITY[key]) }),
          ...(plain ? { plain } : {}),
          ...(carve ? { carve } : {}),
          source: { link: k, first: i },
          // The ground under it, for the retaining walls' finder (WP-2.134).
          ground: Float64Array.from(al.ground.subarray(i, i + n)),
        });
      }
      i = j;
    }
  }
  out.push(...cones);
  return out;
}

/**
 * How far past a mouth's cone, and round any portal a road's banks pass, a road keeps none of the
 * ground's detail (m, WP-2.102): beyond the reach of a portal's seam into the hill (18.4 m at
 * most on seed 1983, WP-2.96a), so `κ` is 0 over every seam and the stored seams, traced on the
 * final surface, meet it as before (D-663).
 */
export const MOUTH_PIN = 25;

/**
 * The stretch of a road corridor that keeps the ground's detail (WP-2.102): [from, to] (m along
 * it), narrowed to its longer side of every tunnel mouth whose apex its banks come within
 * `MOUTH_PIN` m of, the apex's station ± (`MOUTH_PIN` + `reach`) left out, so no road's retained
 * detail reaches a portal's seam — its own, which `from` and `to` already keep clear, or another
 * road's passing by (D-663).
 */
export function retentionSpan(
  points: Float64Array,
  reach: number,
  from: number,
  to: number,
  apexes: readonly Vec3d[],
  R: number,
): [number, number] {
  const n = points.length / 3;
  if (n < 2 || apexes.length === 0) return [from, to];
  // A bounding cap of the corridor, to skip the far mouths at once.
  const c = new Vec3d();
  for (let i = 0; i < n; i++) {
    c.x += points[i * 3]!;
    c.y += points[i * 3 + 1]!;
    c.z += points[i * 3 + 2]!;
  }
  c.normalize();
  let span = 0;
  for (let i = 0; i < n; i++)
    span = Math.max(
      span,
      exact.hypot(points[i * 3]! - c.x, points[i * 3 + 1]! - c.y, points[i * 3 + 2]! - c.z),
    );
  const near = (reach + MOUTH_PIN) / R;
  let lo = from;
  let hi = to;
  for (const q of apexes) {
    if (q.distanceTo(c) > span + near) continue;
    let best = Infinity;
    let station = 0;
    let s = 0;
    for (let i = 1; i < n; i++) {
      const ax = points[i * 3 - 3]!;
      const ay = points[i * 3 - 2]!;
      const az = points[i * 3 - 1]!;
      const ux = points[i * 3]! - ax;
      const uy = points[i * 3 + 1]! - ay;
      const uz = points[i * 3 + 2]! - az;
      const len2 = ux * ux + uy * uy + uz * uz;
      const t =
        len2 > 0
          ? Math.min(1, Math.max(0, ((q.x - ax) * ux + (q.y - ay) * uy + (q.z - az) * uz) / len2))
          : 0;
      const d = exact.hypot(ax + t * ux - q.x, ay + t * uy - q.y, az + t * uz - q.z);
      const len = Math.sqrt(len2) * R;
      if (d < best) {
        best = d;
        station = s + t * len;
      }
      s += len;
    }
    if (best > near) continue;
    const a = station - MOUTH_PIN - reach;
    const b = station + MOUTH_PIN + reach;
    // Keep the longer side of the hole.
    if (Math.min(hi, a) - lo >= hi - Math.max(lo, b)) hi = Math.min(hi, a);
    else lo = Math.max(lo, b);
  }
  return [lo, hi];
}

/**
 * The ground's detail a road keeps (P-043, D-535, D-541, WP-2.102): `κ` on its running surface by
 * class (D-541's table: a great road 0.05, a cart road 0.15, a track 0.3, a footpath 0.6), 1 on its
 * banks (D-535: organic earthworks take the ground's own detail), faded to 0 within the first of
 * the fade's distances (m) of a pinned end and full from the second (D-541's 10 to 40 m on great
 * and cart roads, 5 to 20 m on tracks and footpaths). A path edits no ground, so the footpath's
 * and the trail's figures stand for D-541 only.
 */
export const ROAD_RETENTION: Record<
  ClassKey,
  { surface: number; bank: number; fade: readonly [number, number] }
> = {
  main: { surface: 0.05, bank: 1, fade: [10, 40] },
  local: { surface: 0.15, bank: 1, fade: [10, 40] },
  mountainRoad: { surface: 0.15, bank: 1, fade: [10, 40] },
  track: { surface: 0.3, bank: 1, fade: [5, 20] },
  footpath: { surface: 0.6, bank: 1, fade: [5, 20] },
  trail: { surface: 1, bank: 1, fade: [5, 20] },
};

/** The stations (m) of a polyline of unit directions: its chords × R from the first point. */
function stationsOf(points: Float64Array, R: number): Float64Array {
  const n = points.length / 3;
  const s = new Float64Array(n);
  for (let i = 1; i < n; i++)
    s[i] =
      s[i - 1]! +
      exact.hypot(
        points[i * 3]! - points[i * 3 - 3]!,
        points[i * 3 + 1]! - points[i * 3 - 2]!,
        points[i * 3 + 2]! - points[i * 3 - 1]!,
      ) *
        R;
  return s;
}

/** A polyline of unit directions' length (m): its chords × R, as the stack measures stations. */
function polylineLength(points: Float64Array, R: number): number {
  let s = 0;
  for (let i = 3; i < points.length; i += 3)
    s +=
      exact.hypot(
        points[i]! - points[i - 3]!,
        points[i + 1]! - points[i - 2]!,
        points[i + 2]! - points[i - 1]!,
      ) * R;
  return s;
}

/**
 * The mouths' terraform (WP-2.89, D-475): one `MouthEdit` per mouth, the hillside round the
 * portal graded into a shoulder that receives the road — where the cone's banks and their
 * fade would tear a wedge into the hill (D-472). Each edit is the pure cut of
 * `edits/mouth.ts`; the discard keeps D-456's throat width, a hole only at the entrance.
 */
export function mouthTerraform(al: Alignments): MouthEdit[] {
  const out: MouthEdit[] = [];
  for (const m of tunnelMouths(al)) {
    // The bore's axis into the hill: toward the run's next point inside.
    const inner = m.apex - m.out;
    if (inner < al.offsets[m.link]! || inner >= al.offsets[m.link + 1]!) continue;
    const axis = alignedPoint(al, m.link, inner)
      .sub(alignedPoint(al, m.link, m.apex))
      .normalize();
    // The road's own climb out from the apex, where it rises away from the tunnel: the cap
    // follows it behind, so the shoulder tracks the road and never shaves its bench (D-475).
    const behind = m.apex + m.out;
    const step =
      behind >= al.offsets[m.link]! && behind < al.offsets[m.link + 1]!
        ? alignedPoint(al, m.link, behind).distanceTo(alignedPoint(al, m.link, m.apex)) * al.radius
        : 0;
    out.push({
      apex: alignedPoint(al, m.link, m.apex),
      axis,
      floor: al.design[m.apex]!,
      gradeOut: step > 0 ? Math.max(0, (al.design[behind]! - al.design[m.apex]!) / step) : 0,
      // The floor's climb into the hill: the cap rises with it ahead of the apex, as the cone
      // does, so a floor that climbs to the face is never cut back to the apex's (WP-2.91).
      gradeIn: Math.max(0, floorGradeIn(al, m)),
      halfWidth: m.halfWidth,
      skirt: m.skirt,
      fade: TERRAFORM.fade,
    });
  }
  return out;
}

/** The links of `network`, by polyline index. */
export function linksByLine(al: Alignments, network: Network): Map<number, number> {
  const m = new Map<number, number>();
  for (let k = 0; k < al.count; k++) if (al.network[k] === network) m.set(al.line[k]!, k);
  return m;
}

/** Summary numbers for logs and previews. */
export function alignmentStats(al: Alignments) {
  let km = 0;
  let unrouted = 0;
  let fellBack = 0;
  let forced = 0;
  // Length (km), count and longest run of each structure off the ground.
  const runs = (kind: number) => ({ kind, km: 0, count: 0, longest: 0, run: 0 });
  const tunnel = runs(STRUCTURE.Tunnel);
  const arches = runs(STRUCTURE.Arches);
  let causeway = 0;
  // The steepest grade inside a tunnel (D-104), and the km of tunnel steeper than 12%.
  let tunnelSteepest = 0;
  let tunnelSteep = 0;
  let deepestFill = 0;
  let deepestCut = 0;
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    unrouted += al.unrouted[k]!;
    fellBack += al.fellBack[k]!;
    forced += al.forced[k]!;
    tunnel.run = 0;
    arches.run = 0;
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      const d = alignedPoint(al, k, i, a).distanceTo(alignedPoint(al, k, i - 1, b)) * al.radius;
      km += d / 1000;
      // A segment belongs to the structure of the point it ends in.
      for (const r of [tunnel, arches]) {
        if (al.structure[i] !== r.kind) {
          r.run = 0;
          continue;
        }
        r.km += d / 1000;
        if (r.run === 0) r.count++;
        r.run += d / 1000;
        r.longest = Math.max(r.longest, r.run);
      }
      if (
        al.structure[i] === STRUCTURE.Tunnel &&
        al.structure[i - 1] === STRUCTURE.Tunnel &&
        d > 0
      ) {
        const g = Math.abs(al.design[i]! - al.design[i - 1]!) / d;
        tunnelSteepest = Math.max(tunnelSteepest, g);
        if (g > 0.12) tunnelSteep += d / 1000;
      }
      // What the corridor edits build: cut and fill on the ground.
      if (al.structure[i] === STRUCTURE.Corridor && al.cls[i] !== UNROUTED) {
        const e = al.design[i]! - al.ground[i]!;
        deepestFill = Math.max(deepestFill, e);
        deepestCut = Math.max(deepestCut, -e);
        if (e > ROAD_KINDS[ROUTE_CLASSES[CLASS_KEYS[al.cls[i]!]!].kind].deepestFill)
          causeway += d / 1000;
      }
    }
  }
  const out = (r: typeof tunnel) => ({ km: r.km, count: r.count, longest: r.longest });
  return {
    links: al.count,
    points: al.design.length,
    km,
    /** Tunnels and stone bridges over valleys: km, count and the longest (km). */
    tunnel: { ...out(tunnel), steepest: tunnelSteepest, steepKm: tunnelSteep },
    arches: out(arches),
    /** Km of causeway: fill over the class's deepest fill on the ground (`causeways`). */
    causeway,
    /** The deepest fill and cut left to the terrain edits (m). */
    deepestFill,
    deepestCut,
    unrouted,
    fellBack,
    forced,
    bytes:
      al.offset.byteLength +
      al.design.byteLength * 2 +
      al.structure.byteLength * 2 +
      al.origin.byteLength +
      al.offsets.byteLength,
  };
}

/** The network bridge lists the alignment's crossings are matched to. */
export interface NetworkBridges {
  road: BridgeList;
  /** Names of the valley bridges (`nameArches`), in `archSites` order; optional. */
  arches?: readonly string[];
}

/** The runs of `kind` points of link `k`, each with its neighbor on either side: [first, last]. */
export function structureRuns(al: Alignments, k: number, kind: number): [number, number][] {
  const out: [number, number][] = [];
  const o = al.offsets[k]!;
  const e = al.offsets[k + 1]!;
  let i = o;
  while (i < e) {
    if (al.structure[i] !== kind) {
      i++;
      continue;
    }
    let j = i;
    while (j < e && al.structure[j] === kind) j++;
    out.push([Math.max(o, i - 1), Math.min(e - 1, j)]);
    i = j;
  }
  return out;
}

/** A stone bridge over a dry valley: a run of `Arches` points (D-102). */
export interface ArchSite {
  link: number;
  /** Point range, with a point on the ground at either end. */
  i0: number;
  i1: number;
  /** Length of the deck from ground to ground (m), and its greatest height over the ground (m). */
  span: number;
  height: number;
  /** Stone, or rope on a local road over a short, deep drop. */
  kind: BridgeKind;
  /** Arches of a stone bridge (`archCount`); 0 for rope. */
  arches: number;
  /** Middle (unit direction). */
  center: Vec3d;
}

/** Every valley bridge of `al`, in link order. */
export function archSites(al: Alignments): ArchSite[] {
  const out: ArchSite[] = [];
  const a = new Vec3d();
  const b = new Vec3d();
  const main = CLASS_KEYS.indexOf('main');
  for (let k = 0; k < al.count; k++)
    for (const [i0, i1] of structureRuns(al, k, STRUCTURE.Arches)) {
      let span = 0;
      let height = 0;
      const center = new Vec3d();
      for (let i = i0; i <= i1; i++) {
        alignedPoint(al, k, i, a);
        center.add(a);
        if (i > i0) span += a.distanceTo(alignedPoint(al, k, i - 1, b)) * al.radius;
        height = Math.max(height, al.design[i]! - al.ground[i]!);
      }
      const rope =
        bridgeKind({ span, height, main: al.cls[Math.min(i1, i0 + 1)] === main }) ===
        BridgeKind.Rope;
      out.push({
        link: k,
        i0,
        i1,
        span,
        height,
        kind: rope ? BridgeKind.Rope : BridgeKind.Stone,
        arches: rope ? 0 : archCount(span),
        center: center.normalize(),
      });
    }
  return out;
}

/**
 * The kind of river crossing `c`: a matched network bridge keeps its kind unless
 * the crossing is a local road's deep gorge (rope), which only the alignment knows;
 * any other crossing takes `bridgeKind` of its span, its deck's height over the
 * water and `main`, whether the road at the crossing is of the main class.
 */
export function crossingKind(
  al: Alignments,
  c: number,
  main: boolean,
  nb: NetworkBridges | null = null,
): BridgeKind {
  const o = c * CROSSING_FIELDS;
  const b = nb ? al.crossingBridge[c]! : -1;
  const isMain = b >= 0 ? nb!.road.roadClass[b] === RoadClass.Main : main;
  const kind = bridgeKind({
    span: al.crossings[o + 6]!,
    height: al.crossings[o + 9]!,
    main: isMain,
  });
  if (b >= 0 && kind !== BridgeKind.Rope) return nb!.road.kind[b]! as BridgeKind;
  return kind;
}

/**
 * The causeways of `al` (D-102): runs of points on the ground filled deeper than their class's
 * deepest fill before a structure (D-503, WP-2.93: 6 m on a great road, 4 m on a cart road;
 * `fill` m for every class where given), and at most ARCH_FILL m, beyond which they stand on
 * arches, as [link, first, last]. The fill is the record's design less its ground, the same
 * the corridor edit builds its banks from, so the kit can face these banks in stone.
 */
export function causeways(al: Alignments, fill?: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  const deepest = CLASS_KEYS.map((key) => fill ?? ROAD_KINDS[ROUTE_CLASSES[key].kind].deepestFill);
  for (let k = 0; k < al.count; k++) {
    const e = al.offsets[k + 1]!;
    let i = al.offsets[k]!;
    while (i < e) {
      const on = (q: number) =>
        al.structure[q] === STRUCTURE.Corridor &&
        al.cls[q] !== UNROUTED &&
        al.design[q]! - al.ground[q]! > deepest[al.cls[q]!]!;
      if (!on(i)) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < e && on(j + 1)) j++;
      out.push([k, i, j]);
      i = j + 1;
    }
  }
  return out;
}

/**
 * Matches each network bridge to the nearest unmatched crossing of the link
 * that aligns its polyline, within `reach` m, and records it in
 * `al.crossingBridge`. The network's bridges are the named ones; a crossing left
 * unmatched is drawn but has no record.
 */
export function matchBridges(al: Alignments, nb: NetworkBridges, reach = 25_000) {
  al.crossingBridge.fill(-1);
  const byLink = new Map<number, number[]>();
  al.crossingLink.forEach((k, c) => {
    let l = byLink.get(k);
    if (!l) byLink.set(k, (l = []));
    l.push(c);
  });
  const p = new Vec3d();
  const q = new Vec3d();
  let networkBridges = 0;
  let matched = 0;
  for (const [network, list] of [[NETWORK.Road, nb.road]] as const) {
    const links = linksByLine(al, network);
    const n = list.road.length;
    networkBridges += n;
    for (let b = 0; b < n; b++) {
      const k = links.get(list.road[b]!);
      if (k === undefined) continue;
      p.set(list.points[b * 3]!, list.points[b * 3 + 1]!, list.points[b * 3 + 2]!);
      let best = -1;
      let bestD = reach;
      for (const c of byLink.get(k) ?? []) {
        if (al.crossingBridge[c]! >= 0) continue;
        const o = c * CROSSING_FIELDS;
        q.set(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!);
        const d = p.distanceTo(q) * al.radius;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best >= 0) {
        al.crossingBridge[best] = b;
        matched++;
      }
    }
  }
  const crossings = al.crossingLink.length;
  return {
    networkBridges,
    matched,
    /** Network bridges with no crossing on their link within reach. */
    unmatchedNetwork: networkBridges - matched,
    /** Crossings the network tier does not know: drawn, no target. */
    unmatchedCrossings: crossings - matched,
    crossings,
  };
}

/** How a bridge's aim point was found (`bridgeAimPoints`). */
export const BridgeAim = {
  /** At the river crossing matched to it. */
  Matched: 0,
  /** At the nearest point of its aligned road: no crossing matched. */
  OnRoute: 1,
  /** At its coarse point: its polyline has no aligned link. */
  Coarse: 2,
} as const;
export type BridgeAim = (typeof BridgeAim)[keyof typeof BridgeAim];

/** Aim points of one bridge list: unit directions, xyz interleaved, and how each was found. */
export interface BridgeAims {
  points: Float64Array;
  how: Uint8Array;
}

/**
 * Where each network bridge stands in the world view and where strikes
 * aim: at its matched crossing (`matchBridges`
 * must have run), else at the nearest point of the link that aligns its
 * polyline, else at its coarse point. Main thread only: the app keeps the
 * coarse point.
 */
export function bridgeAimPoints(
  al: Alignments,
  nb: NetworkBridges,
): Record<keyof NetworkBridges, BridgeAims> {
  const out = {} as Record<keyof NetworkBridges, BridgeAims>;
  const p = new Vec3d();
  const q = new Vec3d();
  for (const [key, network] of [['road', NETWORK.Road]] as const) {
    const list = nb[key];
    const n = list.road.length;
    const points = new Float64Array(n * 3);
    const how = new Uint8Array(n).fill(BridgeAim.Coarse);
    points.set(list.points.subarray(0, n * 3));
    const links = linksByLine(al, network);
    // Matched crossings first.
    for (let c = 0; c < al.crossingBridge.length; c++) {
      const b = al.crossingBridge[c]!;
      if (b < 0 || al.network[al.crossingLink[c]!] !== network) continue;
      const o = c * CROSSING_FIELDS;
      points.set([al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!], b * 3);
      how[b] = BridgeAim.Matched;
    }
    for (let b = 0; b < n; b++) {
      if (how[b] === BridgeAim.Matched) continue;
      const k = links.get(list.road[b]!);
      if (k === undefined) continue;
      p.set(list.points[b * 3]!, list.points[b * 3 + 1]!, list.points[b * 3 + 2]!);
      let best = Infinity;
      for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++) {
        alignedPoint(al, k, i, q);
        const d = p.distanceTo(q);
        if (d < best) {
          best = d;
          points.set([q.x, q.y, q.z], b * 3);
        }
      }
      how[b] = BridgeAim.OnRoute;
    }
    out[key] = { points, how };
  }
  return out;
}
