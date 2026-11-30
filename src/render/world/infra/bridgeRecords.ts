/**
 * The structures the bridge kit draws, from the alignment
 * record: one per river crossing (the run of `Bridge` points around it), which
 * takes its neighbors on the ground at both ends, so the deck meets the
 * formation. A crossing matched to a network bridge takes its kind; any other
 * takes the kind rule's answer for its span and its road's class. Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { STRUCTURE } from '../../../world/networks/alignment';
import { alignedPoint } from '../../../world/networks/alignments';
import type { Alignments, NetworkBridges } from '../../../world/networks/alignments';
import { CLASS_KEYS, CROSSING_FIELDS, UNROUTED } from '../../../world/networks/link';
import { FORMATION_HALF_WIDTH } from '../../../world/networks/pieces';
import { BRIDGE_KIND_NAMES } from '../../../world/graph/graph';
import { bridgeKind } from '../../../world/graph/bridges';
import type { BridgeLine, BridgeStyle } from './bridgeKit';

export interface BridgeRecord {
  line: BridgeLine;
  /** Middle of the structure (unit direction). */
  center: Vec3d;
  /** Length along the deck (m). */
  length: number;
  /** The crossing it bridges. */
  crossing: number;
}

/** The runs of `kind` points of link `k`, each with a neighbor on either side. */
function runs(al: Alignments, k: number, kind: number): [number, number][] {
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

/** The bridges of `al`; with `nb`, matched bridges take their network kind. */
export function bridgeRecords(al: Alignments, nb: NetworkBridges | null = null): BridgeRecord[] {
  const R = al.radius;
  const out: BridgeRecord[] = [];
  const p = new Vec3d();
  for (let c = 0; c < al.crossingLink.length; c++) {
    const k = al.crossingLink[c]!;
    const o = c * CROSSING_FIELDS;
    p.set(al.crossings[o + 1]!, al.crossings[o + 2]!, al.crossings[o + 3]!);
    // The run of bridge points nearest the crossing.
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const [i0, i1] of runs(al, k, STRUCTURE.Bridge)) {
      for (let i = i0; i <= i1; i++) {
        const d = alignedPoint(al, k, i).distanceTo(p);
        if (d < bestD) {
          bestD = d;
          best = [i0, i1];
        }
      }
    }
    if (!best) continue;
    const b = al.crossingBridge[c]!;
    const cls = al.cls[Math.min(best[1], best[0] + 1)]!;
    const kind =
      nb && b >= 0
        ? nb.road.kind[b]!
        : bridgeKind({ span: al.crossings[o + 6]!, main: cls === CLASS_KEYS.indexOf('main') });
    const style = (BRIDGE_KIND_NAMES[kind] ?? 'stone') as BridgeStyle;
    const line = lineOf(al, k, best[0], best[1], style);
    out.push({ line, crossing: c, ...measure(line, R) });
  }
  return out;
}
