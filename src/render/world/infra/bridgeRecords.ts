/**
 * The structures the bridge kit draws, from the alignment record:
 *
 * - one per river crossing (the run of `Bridge` points around it), of the kind
 *   `crossingKind` gives: a matched network bridge's, rope over a local road's
 *   deep gorge, else the kind rule's for its span and its road's class;
 * - one per valley bridge (`archSites`: runs of `Arches` points), stone arches or
 *   rope, cut into pieces of at most `ARCH_PIECE` m so each can be culled and built
 *   on its own, every piece carrying its site's span, height, arches and name.
 *
 * Each run takes its neighbors on the ground at both ends, so the deck meets the
 * formation. A line carries its bridge's arches and span and whether it crosses a
 * river, which the kit lays its arches out by (`archLayout`). Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { STRUCTURE } from '../../../world/networks/alignment';
import {
  alignedPoint,
  archSites,
  crossingKind,
  structureRuns,
} from '../../../world/networks/alignments';
import type { Alignments, NetworkBridges } from '../../../world/networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS, NETWORK, UNROUTED } from '../../../world/networks/link';
import { FORMATION_HALF_WIDTH } from '../../../world/networks/pieces';
import { BRIDGE_KIND_NAMES, BridgeKind } from '../../../world/graph/graph';
import { archCount } from '../../../world/graph/bridges';
import type { BridgeLine, BridgeStyle } from './bridgeKit';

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
    // A path's footbridge is not a road bridge (WP-2.6, D-066): the record
    // carries it, but the road kit does not draw it — its model comes with
    // the paths' marks.
    if (al.network[k] === NETWORK.Path) continue;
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
