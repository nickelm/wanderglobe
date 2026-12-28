/**
 * The bridges and fords of a world, from its alignment record: what the bridge kit draws and the
 * obstacle records carry (`src/world/obstacles/`; moved here from the renderer in WP-2.119):
 *
 * - one per river crossing (the run of `Bridge` points around it), of the kind
 *   `crossingKind` gives: a matched network bridge's, rope over a local road's
 *   deep gorge, else the kind rule's for its span and its road's class — and a
 *   footpath's footbridge over a stream wider than the ford width (WP-2.6, P-016)
 *   is the rope style at a walk's width, flagged `foot`, with no name of its own;
 * - one per valley bridge (`archSites`: runs of `Arches` points), stone arches or
 *   rope, cut into pieces of at most `ARCH_PIECE` m so each can be culled and built
 *   on its own, every piece carrying its site's span, height, arches and name.
 *
 * The paths' fords (`fordRecords`, WP-2.6) ride the same kit from the bridge layer:
 * a footpath's stepping stones across a stream it wades, drawn by the 'ford' style.
 *
 * Each run takes its neighbors on the ground at both ends, so the deck meets the
 * formation. A line carries its bridge's arches and span and whether it crosses a
 * river, which the kit lays its arches out by (`archLayout`). Pure: no three.js.
 */
import { Vec3d } from '../../core/vec3d';
import { STRUCTURE } from '../networks/alignment';
import { alignedPoint, archSites, crossingKind, structureRuns } from '../networks/alignments';
import type { Alignments, NetworkBridges } from '../networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS, NETWORK, onGround, UNROUTED } from '../networks/link';
import type { Network } from '../networks/link';
import { FORMATION_HALF_WIDTH } from '../networks/pieces';
import { CROSSING_TUNING } from '../networks/riverCrossings';
import { BRIDGE_KIND_NAMES, BridgeKind } from '../graph/graph';
import { archCount } from '../graph/bridges';
import { FORD } from './bridges';
import type { BridgeLine, BridgeStyle } from './bridges';

/** Longest piece of a valley bridge built as one mesh (m). */
export const ARCH_PIECE = 1200;

export interface BridgeRecord {
  line: BridgeLine;
  /** Middle of the structure (unit direction). */
  center: Vec3d;
  /** Length of this piece along the deck (m). */
  length: number;
  /** The river crossing it bridges, or −1 for a valley bridge. */
  crossing: number;
  /** Its valley bridge (index in `archSites`), or −1 over a river. */
  site: number;
  kind: BridgeKind;
  /** The whole bridge's span (m) and its deck's greatest height over the water or ground (m). */
  span: number;
  height: number;
  /** Arches of a stone bridge; 0 for timber and rope. */
  arches: number;
  /** Its name, where it has one (network bridges and valley bridges given names). */
  name: string;
  /**
   * A footpath's footbridge (WP-2.6): drawn by the kit as a rope bridge at a walk's width,
   * but no road's structure — no name, no place among the roads' bridges; the Places list
   * holds it as a `footbridge`, framed from its path (part F).
   */
  foot?: boolean;
  /** A footbridge's path on from its first point and from its last, outward (`WAY` m at least, unit). */
  ways?: [Vec3d[], Vec3d[]];
}

/** How far a footbridge's record follows its path past either end (m). */
const WAY = 20;

/** The points of link `k` on from `i` by `step`, as far as `WAY` m or the link's end. */
function wayOn(al: Alignments, k: number, i: number, step: 1 | -1): Vec3d[] {
  const out: Vec3d[] = [];
  let last = alignedPoint(al, k, i);
  let run = 0;
  for (let j = i + step; j >= al.offsets[k]! && j < al.offsets[k + 1]! && run < WAY; j += step) {
    const p = alignedPoint(al, k, j);
    run += p.distanceTo(last) * al.radius;
    out.push(p);
    last = p;
  }
  return out;
}

function lineOf(al: Alignments, k: number, i0: number, i1: number, style: BridgeStyle): BridgeLine {
  const points: Vec3d[] = [];
  const deck: number[] = [];
  const ground: number[] = [];
  for (let i = i0; i <= i1; i++) {
    points.push(alignedPoint(al, k, i));
    deck.push(al.design[i]!);
    ground.push(al.ground[i]!);
  }
  const c = al.cls[Math.min(i1, i0 + 1)]!;
  const key = c === UNROUTED ? 'local' : CLASS_KEYS[c]!;
  return {
    points,
    deck,
    ground,
    width: 2 * FORMATION_HALF_WIDTH[key],
    style,
  };
}

function measure(line: BridgeLine, R: number): { center: Vec3d; length: number } {
  let length = 0;
  for (let i = 1; i < line.points.length; i++)
    length += line.points[i]!.distanceTo(line.points[i - 1]!) * R;
  const center = new Vec3d();
  for (const p of line.points) center.add(p);
  return { center: center.normalize(), length };
}

const styleOf = (kind: BridgeKind) => (BRIDGE_KIND_NAMES[kind] ?? 'stone') as BridgeStyle;

/** The bridges of `al`; with `nb`, matched bridges take their network kind and name. */
export function bridgeRecords(al: Alignments, nb: NetworkBridges | null = null): BridgeRecord[] {
  const R = al.radius;
  const out: BridgeRecord[] = [];
  const p = new Vec3d();
  const main = CLASS_KEYS.indexOf('main');
  for (let c = 0; c < al.crossingLink.length; c++) {
    const k = al.crossingLink[c]!;
    const o = c * CROSSING_FIELDS;
    p.set(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!);
    // The run of bridge points nearest the crossing.
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const [i0, i1] of structureRuns(al, k, STRUCTURE.Bridge)) {
      for (let i = i0; i <= i1; i++) {
        const d = alignedPoint(al, k, i).distanceTo(p);
        if (d < bestD) {
          bestD = d;
          best = [i0, i1];
        }
      }
    }
    if (!best) continue;
    // A path's crossing is a footpath's footbridge (WP-2.6, P-016): a rope bridge at a
    // walk's width — the kit's plank deck, hand ropes and gates — never a road's structure.
    // A trail wades every stream and a footpath the narrow ones (the fords, `fordRecords`),
    // so only a footbridge leaves a Bridge run to find here.
    // A track's is the same, as wide as the track (WP-2.191a, D-1220).
    if (onGround(al.network[k] as Network)) {
      const span = al.crossings[o + 6]!;
      const line = {
        ...lineOf(al, k, best[0], best[1], styleOf(BridgeKind.Rope)),
        span,
        river: true,
      };
      out.push({
        line,
        crossing: c,
        site: -1,
        kind: BridgeKind.Rope,
        span,
        height: al.crossings[o + 9]!,
        arches: 0,
        name: '',
        foot: true,
        ways: [wayOn(al, k, best[0], -1), wayOn(al, k, best[1], 1)],
        ...measure(line, R),
      });
      continue;
    }
    const kind = crossingKind(al, c, al.cls[Math.min(best[1], best[0] + 1)] === main, nb);
    const span = al.crossings[o + 6]!;
    const b = nb ? al.crossingBridge[c]! : -1;
    const arches = kind === BridgeKind.Stone ? archCount(span) : 0;
    const line = { ...lineOf(al, k, best[0], best[1], styleOf(kind)), arches, span, river: true };
    out.push({
      line,
      crossing: c,
      site: -1,
      kind,
      span,
      height: al.crossings[o + 9]!,
      arches,
      name: b >= 0 ? (nb!.road.names[b] ?? '') : '',
      ...measure(line, R),
    });
  }
  archSites(al).forEach((site, s) => {
    const k = site.link;
    // Pieces of at most ARCH_PIECE m, sharing their end points.
    let a = site.i0;
    let run = 0;
    for (let i = site.i0 + 1; i <= site.i1; i++) {
      run += alignedPoint(al, k, i).distanceTo(alignedPoint(al, k, i - 1)) * R;
      if (run >= ARCH_PIECE || i === site.i1) {
        const line = {
          ...lineOf(al, k, a, i, styleOf(site.kind)),
          arches: site.arches,
          span: site.span,
          river: false,
        };
        out.push({
          line,
          crossing: -1,
          site: s,
          kind: site.kind,
          span: site.span,
          height: site.height,
          arches: site.arches,
          name: nb?.arches?.[s] ?? '',
          ...measure(line, R),
        });
        a = i;
        run = 0;
      }
    }
  });
  return out;
}

/** A stream narrower than this (m) needs no stones: the path hops it. */
const FORD_MIN_WIDTH = 1.2;
/** Step of the stones' chord across (m); the deck path resamples it anyway. */
const FORD_CHORD = 1;

/** A footpath's ford (WP-2.6, P-016): stepping stones along a waded crossing's line. */
export interface FordRecord {
  /** The stones' line: style 'ford', its deck the water's surface at the crossing. */
  line: BridgeLine;
  center: Vec3d;
  /** Length of the stones' line (m). */
  length: number;
  /** The stream's width where the path crosses (m). */
  span: number;
  /** The river crossing it wades (the record's index). */
  crossing: number;
  /**
   * The path's line in the graph and which of its crossings this is, by which the stones draw their
   * places: the same whatever else the record holds (WP-2.174a).
   */
  key: string;
}

/**
 * The paths' fords: every crossing a footpath or a track wades — a stream up to the ford width
 * (`CROSSING_TUNING.fordWidth`; wider, it takes a footbridge in `bridgeRecords`) and at
 * least `FORD_MIN_WIDTH` m wide, so a hop stays a hop. A trail wades with nothing
 * (P-016). A cart takes the stones between its wheels, so a track's lie in its middle, where they lie
 * on a footpath (WP-2.191a). The stones' line is a chord across the crossing — the record's own point
 * along the path's direction there, out to the stream's width and a step beyond: the
 * stored points are thinned too far apart to follow, and a ford crosses straight. Its
 * deck is the walked line's own heights across, from the link's stored grounds, so the
 * chord meets the bank at both ends; the stones break the record's water surface only
 * where that sits within `FORD.wade` of the walked line's bank, because the record's
 * surface can sit far above the carved channel where the river's two-point profile
 * disagrees with the ground (D-583) — there the stones lie on the walked line, a wade
 * under whatever water the world draws.
 */
export function fordRecords(al: Alignments): FordRecord[] {
  const R = al.radius;
  const out: FordRecord[] = [];
  const trail = CLASS_KEYS.indexOf('trail');
  const p = new Vec3d();
  const q = new Vec3d();
  const a = new Vec3d();
  const b = new Vec3d();
  let first = 0;
  for (let c = 0; c < al.crossingLink.length; c++) {
    const k = al.crossingLink[c]!;
    if (k !== al.crossingLink[first]) first = c;
    if (!onGround(al.network[k] as Network)) continue;
    const o = c * CROSSING_FIELDS;
    const width = al.crossings[o + 5]!;
    if (al.cls[al.offsets[k]!] === trail) continue;
    if (width < FORD_MIN_WIDTH || width > CROSSING_TUNING.fordWidth) continue;
    p.set(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!);
    // The path's nearest stored point, for the chord's direction: the record's own
    // points are thinned too far apart to trace the crossing with.
    const e = al.offsets[k + 1]!;
    let near = al.offsets[k]!;
    let bestD = Infinity;
    for (let i = al.offsets[k]!; i < e; i++) {
      alignedPoint(al, k, i, q);
      const d = q.distanceTo(p);
      if (d < bestD) {
        bestD = d;
        near = i;
      }
    }
    alignedPoint(al, k, Math.max(al.offsets[k]!, near - 1), a);
    alignedPoint(al, k, Math.min(e - 1, near + 1), b);
    const t = b.sub(a);
    if (t.length() < 1e-12) continue;
    t.normalize();
    // The stored points either side of the crossing, as (meters along the chord
    // from the crossing point, stored ground), in the link's own order: the
    // chord's samples take the walked line's heights from them. Both the
    // crossing's own point and the stored points are unit directions, so their
    // difference projected on the chord and scaled by `R` is meters along it.
    const offs: Array<[number, number]> = [];
    for (let i = Math.max(al.offsets[k]!, near - 8); i <= Math.min(e - 1, near + 8); i++) {
      alignedPoint(al, k, i, q);
      offs.push([q.sub(p).dot(t) * R, al.ground[i]!]);
    }
    const groundAt = (u: number): number => {
      if (u <= offs[0]![0]!) return offs[0]![1]!;
      for (let i = 1; i < offs.length; i++)
        if (offs[i]![0]! >= u) {
          const [u0, g0] = offs[i - 1]!;
          const [u1, g1] = offs[i]!;
          return g0 + (g1 - g0) * (u1 > u0 ? (u - u0) / (u1 - u0) : 0);
        }
      return offs[offs.length - 1]![1]!;
    };
    const half = width / 2 + 1.2;
    const points: Vec3d[] = [];
    const deck: number[] = [];
    const ground: number[] = [];
    for (let u = -half; u <= half + 1e-9; u += FORD_CHORD) {
      const g = groundAt(u);
      points.push(
        p
          .clone()
          .addScaled(t, u / R)
          .normalize(),
      );
      ground.push(g);
    }
    // The water the stones break: the record's surface, no higher than a wade
    // over the chord's own bank (`FORD.wade`) — the banks the stones' ends meet
    // are the stream's, and a surface above them has lost the channel.
    let bank = -Infinity;
    for (const g of ground) bank = Math.max(bank, g);
    const surface = Math.min(al.crossings[o + 7]! - al.crossings[o + 9]!, bank + FORD.wade);
    for (let i = 0; i < ground.length; i++) deck.push(Math.max(surface, ground[i]!) + FORD.rise);
    const line: BridgeLine = {
      points,
      deck,
      ground,
      width: 2 * FORMATION_HALF_WIDTH.footpath,
      style: 'ford',
      span: width,
      river: true,
    };
    const key = `${al.network[k] === NETWORK.Track ? 't' : ''}${al.line[k]!}/${c - first}`;
    out.push({ line, span: width, crossing: c, key, ...measure(line, R) });
  }
  return out;
}
