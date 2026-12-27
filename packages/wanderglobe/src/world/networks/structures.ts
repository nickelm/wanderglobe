/**
 * The structure classification per class (WP-2.93, P-042's stage 3, D-503): what carries a
 * road at each point of the alignment record, by its class's thresholds.
 *
 * The record's structure code (`STRUCTURE`) says what the terrain edits and the kits build:
 * the ground (a corridor of cut and fill), arches over a valley, a carved tunnel or a
 * bridge over a river. The classification names the earthwork within it:
 *
 * - on the ground, within `GROUND_BAND` m of its design: the ground itself;
 * - cut: a **cutting**, or a **gorge** where deeper than the class's deepest cut (a great
 *   road 15 m, a cart road 10 m; D-497 opens a bore covered for less than 60 m as one,
 *   D-504);
 * - fill: an **embankment**, or a **causeway** where deeper than the class's deepest fill
 *   (6 m, 4 m), its banks faced in stone (`causeways`);
 * - arches: an **arch bridge**, or a **rope bridge** on a cart road over a short, deep drop
 *   (`archSites`, `bridgeKind`);
 * - a **tunnel**; a **river bridge**;
 * - on a footpath steeper than its ramp grade (30%): **steps** (D-505).
 *
 * Pure: reads the record only.
 */
import { Vec3d } from '../../core/vec3d';
import { STRUCTURE } from './alignment';
import { alignedPoint, archSites } from './alignments';
import type { Alignments } from './alignments';
import { BridgeKind } from '../graph/graph';
import { CLASS_KEYS, UNROUTED } from './link';
import { ROAD_KINDS, ROUTE_CLASSES } from './router';
import type { RoadKindFigures } from './router';

/** The earthwork or structure at a point. */
export const EARTHWORK = {
  Ground: 0,
  Cutting: 1,
  Gorge: 2,
  Embankment: 3,
  Causeway: 4,
  ArchBridge: 5,
  RopeBridge: 6,
  Tunnel: 7,
  RiverBridge: 8,
  Steps: 9,
} as const;
export type Earthwork = (typeof EARTHWORK)[keyof typeof EARTHWORK];

export const EARTHWORK_NAMES: Record<Earthwork, string> = {
  0: 'ground',
  1: 'cutting',
  2: 'gorge',
  3: 'embankment',
  4: 'causeway',
  5: 'arch bridge',
  6: 'rope bridge',
  7: 'tunnel',
  8: 'river bridge',
  9: 'steps',
};

/** A point whose design lies within this of its ground (m) is on the ground itself. */
export const GROUND_BAND = 0.5;

/** The figures of class code `c` (a point of the record); null where unrouted. */
export function kindFigures(c: number): RoadKindFigures | null {
  return c === UNROUTED ? null : ROAD_KINDS[ROUTE_CLASSES[CLASS_KEYS[c]!].kind];
}

/**
 * The earthwork on the ground of a point of class code `c`, its design `e` m over its ground
 * (negative in a cut), its road climbing at `grade` (m/m): a cutting or a gorge, an
 * embankment or a causeway, the ground, or steps.
 */
export function groundEarthwork(c: number, e: number, grade = 0): Earthwork {
  const f = kindFigures(c);
  if (f && f.structures.includes('steps') && grade > f.rampGrade) return EARTHWORK.Steps;
  if (Math.abs(e) <= GROUND_BAND || !f) return EARTHWORK.Ground;
  if (e < 0) return -e > f.deepestCut ? EARTHWORK.Gorge : EARTHWORK.Cutting;
  return e > f.deepestFill ? EARTHWORK.Causeway : EARTHWORK.Embankment;
}

/** The earthwork or structure at every point of `al`. */
export function classifyAlignment(al: Alignments): Uint8Array {
  const out = new Uint8Array(al.design.length);
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    const o = al.offsets[k]!;
    const e = al.offsets[k + 1]!;
    for (let i = o; i < e; i++) {
      const st = al.structure[i]!;
      if (st === STRUCTURE.Tunnel) out[i] = EARTHWORK.Tunnel;
      else if (st === STRUCTURE.Sea) out[i] = EARTHWORK.Ground;
      else if (st === STRUCTURE.Bridge) out[i] = EARTHWORK.RiverBridge;
      else if (st === STRUCTURE.Arches) out[i] = EARTHWORK.ArchBridge;
      else {
        // The steeper of the point's two segments.
        let grade = 0;
        for (const j of [i - 1, i + 1]) {
          if (j < o || j >= e) continue;
          const d = alignedPoint(al, k, i, a).distanceTo(alignedPoint(al, k, j, b)) * al.radius;
          if (d > 0) grade = Math.max(grade, Math.abs(al.design[j]! - al.design[i]!) / d);
        }
        out[i] = groundEarthwork(al.cls[i]!, al.design[i]! - al.ground[i]!, grade);
      }
    }
  }
  for (const site of archSites(al))
    if (site.kind === BridgeKind.Rope)
      for (let i = site.i0; i <= site.i1; i++)
        if (al.structure[i] === STRUCTURE.Arches) out[i] = EARTHWORK.RopeBridge;
  return out;
}

/** A gorge: a run of points cut deeper than their class's deepest cut. */
export interface GorgeRun {
  link: number;
  /** Point range in the record. */
  i0: number;
  i1: number;
  /** Length along the road (m), its deepest cut (m), and its middle (unit direction). */
  length: number;
  deepest: number;
  center: Vec3d;
}

/** Every gorge of `al`, in link order. */
export function gorgeRuns(al: Alignments, kinds = classifyAlignment(al)): GorgeRun[] {
  const out: GorgeRun[] = [];
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    const e = al.offsets[k + 1]!;
    let i = al.offsets[k]!;
    while (i < e) {
      if (kinds[i] !== EARTHWORK.Gorge) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < e && kinds[j + 1] === EARTHWORK.Gorge) j++;
      let length = 0;
      let deepest = 0;
      const center = new Vec3d();
      for (let q = i; q <= j; q++) {
        alignedPoint(al, k, q, a);
        center.add(a);
        if (q > i) length += a.distanceTo(alignedPoint(al, k, q - 1, b)) * al.radius;
        deepest = Math.max(deepest, al.ground[q]! - al.design[q]!);
      }
      out.push({ link: k, i0: i, i1: j, length, deepest, center: center.normalize() });
      i = j + 1;
    }
  }
  return out;
}

/** Lengths (m) of road by class code and earthwork: `[class][earthwork]`, UNROUTED last. */
export function earthworkLengths(al: Alignments, kinds = classifyAlignment(al)): number[][] {
  const out = Array.from({ length: CLASS_KEYS.length + 1 }, () =>
    Object.keys(EARTHWORK_NAMES).map(() => 0),
  );
  const a = new Vec3d();
  const b = new Vec3d();
  for (let k = 0; k < al.count; k++)
    for (let i = al.offsets[k]! + 1; i < al.offsets[k + 1]!; i++) {
      const c = al.cls[i]!;
      const d = alignedPoint(al, k, i - 1, a).distanceTo(alignedPoint(al, k, i, b)) * al.radius;
      out[c === UNROUTED ? CLASS_KEYS.length : c]![kinds[i]!]! += d;
    }
  return out;
}
