/**
 * A settlement's ground as operators of the edit stack (P-065, D-1172): the benches its plot rows
 * stand on, its streets' beds, the ramps under its stairs and the pads under single houses, from
 * the plan's records. `TerrainEdits.adoptSettlement` takes them. A pure function of the plan and
 * of what the base stack holds round it (`groundContext`), so it gives the same on every machine.
 *
 * What wins where: benches paint in the order of their heights, so at a step the upper one keeps
 * its edge and the ramp of `GROUND.ramp` m falls onto the lower one, where a house's lower story
 * or a retaining wall hides it; every street lies over every bench; a pad lies over both. The
 * regional roads keep their own corridors: a street stops at a road's edge and is left out where
 * it runs along one. Nothing is built in water, below the shore or near a tunnel's mouth.
 *
 * Plan coordinates are the settlement's frame (x east, y north, m). A footprint's ring is
 * (along, across) its heading, which at heading 0 is (north, east): (y, x). `ringAt` turns them.
 */
import { TILE_TEXELS, tileForDirection, tileKeyString } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import * as exact from '../../../core/exact';
import {
  headingFrame,
  LAYER,
  OP_HEAD,
  OP_PARAMS,
  SEG_FIELDS,
  STACK_INDEX_LEVEL,
} from '../../edits/stack';
import type { EditOperator } from '../../edits/stack';
import type { TerrainEdits } from '../../edits/terrainEdits';
import type { SettlementFrame } from '../frame';
import type { Pad } from '../types';
import type { Bench, GroundPatch, GrownPlan, StairFlight } from './types';

export const GROUND = {
  /** The benches' priorities, over the roads' and the mouths' cones, under the streets' beds. */
  bench: 9,
  benches: 3.9,
  /** The streets': one for all, so where two run close each holds its own middle line. */
  street: 14,
  stairs: 15.5,
  pad: 16,
  /** How far a bench's edge takes to meet the ground beside it, and a street's or pad's (m). */
  ramp: 3,
  /** The level ground beside a street's edge (m), so the 3 m mesh keeps the street itself level. */
  verge: 1,
  /** How far a stair's ramp lies under the line of its treads (m). */
  under: 0.15,
  /** The least height built at (m over the sea); at and under the sea nothing is edited. */
  shore: 0.5,
  /** How far everything keeps from a tunnel's mouth (m): the seams there are stored without it. */
  mouthClear: 200,
  /** The shortest piece of a street worth a bed (m). */
  least: 4,
} as const;

/** A stretch of a road's corridor or of a channel in the settlement's frame (m). */
export interface Reach {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  half: number;
}

/** What the world's own edits and rivers hold round a settlement (`groundContext`). */
export interface GroundContext {
  /** The regional roads' formations. */
  roads: Reach[];
  /** The tunnels' mouths and their cuttings: nothing within `half` + `GROUND.mouthClear` m. */
  mouths: Reach[];
}

export interface GroundOptions {
  /** The settlement's number in the graph: with an operator's own, its place in the stack. */
  ref: number;
  /** The planet's radius (m). */
  radius: number;
  context?: GroundContext | null;
  /** The ground the plan was made on: its water stays free of edits. */
  patch?: GroundPatch | null;
  /** Receives a line for every record left out, and why. */
  skipped?: string[];
}

/** The order in which benches paint: from the lowest up, and then those that lie over the others. */
export const benchOrder = (benches: readonly Bench[]): number[] =>
  benches
    .map((_, i) => i)
    .sort((a, b) => {
      const [p, q] = [benches[a]!, benches[b]!];
      return Number(p.over ?? false) - Number(q.over ?? false) || p.z - q.z || a - b;
    });

/** The height of a bench at (x, y): `z` at the mean of its ring's corners, tilted from there. */
export function benchHeight(b: Bench, x: number, y: number): number {
  const [cx, cy] = middle(b.ring);
  return b.z + b.tilt[0] * (x - cx) + b.tilt[1] * (y - cy);
}

function middle(ring: readonly number[]): [number, number] {
  let x = 0;
  let y = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    y += ring[i + 1]!;
  }
  const n = ring.length / 2;
  return [x / n, y / n];
}

/** The settlement's ground as operators, in the plan's order; see the head of the file. */
export function groundOperators(
  plan: GrownPlan,
  frame: SettlementFrame,
  opts: GroundOptions,
): EditOperator[] {
  const out: EditOperator[] = [];
  // Piles stand on the bed as it is (D-124).
  if (plan.grown.piles) return out;
  const free = new FreeGround(opts);
  const source = () => ({ kind: 'settlement' as const, ref: opts.ref, part: out.length });
  const { benches, streets, stairs } = plan.grown;

  // Benches, from the lowest up: a step's ramp always lies on the lower one.
  const order = benchOrder(benches);
  order.forEach((i, k) => {
    const b = benches[i]!;
    const why = free.area(b.ring) ?? (b.z < GROUND.shore ? 'under the shore' : null);
    if (why) {
      opts.skipped?.push(`bench ${i}: ${why}`);
      return;
    }
    out.push(
      platform(b.ring, b.z, b.tilt, frame, opts.radius, {
        priority: GROUND.bench + (GROUND.benches * k) / Math.max(1, order.length),
        source: source(),
        minLevel: levelFor(b.ring, opts.radius),
      }),
    );
  });

  streets.forEach((s, i) => {
    // A bridge stands on the banks as they are (D-124).
    if (s.bridge) return;
    const points = plan.streets[i]?.points;
    if (!points || points.length < 4 || s.z.length !== points.length / 2) {
      opts.skipped?.push(`street ${i}: no heights`);
      return;
    }
    const runs = free.runs(points, s.z);
    if (runs.length === 0) opts.skipped?.push(`street ${i}: along a road, in water or at a mouth`);
    for (const r of runs)
      out.push(
        bed(r, s.halfWidth + GROUND.verge, frame, {
          priority: GROUND.street,
          source: source(),
          minLevel: s.role === 'main' || s.role === 'street' ? 10 : 11,
        }),
      );
  });

  for (const f of stairs) {
    const r = flight(f);
    if (free.runs(r.points, r.z).length !== 1) continue;
    out.push(
      bed(r, f.halfWidth, frame, { priority: GROUND.stairs, source: source(), minLevel: 11 }),
    );
  }

  plan.pads.forEach((p, i) => {
    const ring = padRing(p);
    const why = free.area(ring) ?? (p.height < GROUND.shore ? 'under the shore' : null);
    if (why) {
      opts.skipped?.push(`pad ${i}: ${why}`);
      return;
    }
    out.push({
      ...platform(ring, p.height, [0, 0], frame, opts.radius, {
        priority: GROUND.pad,
        source: source(),
        minLevel: 11,
      }),
      cover: 'weight',
    });
  });
  return out;
}

type Rank = Pick<EditOperator, 'priority' | 'source' | 'minLevel'>;

/** A ring of the plan's points about direction `c`, as (along, across) meters at heading 0. */
function ringAt(ring: readonly number[], c: Readonly<Vec3d>, frame: SettlementFrame, R: number) {
  const { u, v } = headingFrame(c, 0);
  const out = new Float64Array(ring.length);
  const d = new Vec3d();
  for (let i = 0; i < ring.length; i += 2) {
    d.set(...frame.toSphere(ring[i]!, ring[i + 1]!));
    d.sub(c);
    out[i] = d.dot(u) * R;
    out[i + 1] = d.dot(v) * R;
  }
  return out;
}

/** Level (or tilted) ground inside a ring, whose edge ramps down outside it. */
function platform(
  ring: readonly number[],
  z: number,
  tilt: readonly [number, number],
  frame: SettlementFrame,
  R: number,
  rank: Rank,
): EditOperator {
  const center = new Vec3d(...frame.toSphere(...middle(ring)));
  const { u, v } = headingFrame(center, 0);
  const [e, n] = [new Vec3d(...frame.east), new Vec3d(...frame.north)];
  return {
    layer: LAYER.formation,
    ...rank,
    footprint: {
      kind: 'polygon',
      center,
      heading: 0,
      ring: ringAt(ring, center, frame, R),
      cornerRadius: 0,
    },
    target: {
      kind: 'plane',
      z,
      tilt: [tilt[0] * e.dot(u) + tilt[1] * n.dot(u), tilt[0] * e.dot(v) + tilt[1] * n.dot(v)],
    },
    blend: 'set',
    falloff: { inner: 0, outer: GROUND.ramp },
  };
}

/** A street's bed along a run of points with their heights. */
function bed(r: Run, halfWidth: number, frame: SettlementFrame, rank: Rank): EditOperator {
  const n = r.z.length;
  const points = new Float64Array(3 * n);
  for (let i = 0; i < n; i++)
    points.set(frame.toSphere(r.points[2 * i]!, r.points[2 * i + 1]!), 3 * i);
  return {
    layer: LAYER.formation,
    ...rank,
    footprint: { kind: 'spline', points, halfWidth: new Float64Array(n).fill(halfWidth) },
    target: { kind: 'profile', z: Float64Array.from(r.z) },
    blend: 'set',
    falloff: { inner: 0, outer: GROUND.ramp },
    cover: 'edge',
    bed: true,
  };
}

/** A tile's data samples per vertex of its mesh. */
const SAMPLES_PER_VERTEX = 4;

/** The coarsest level whose vertices still stand several to a platform's mean width. */
function levelFor(ring: readonly number[], R: number): number {
  let twice = 0;
  let round = 0;
  const n = ring.length;
  for (let i = 0; i < n; i += 2) {
    const [ax, ay, bx, by] = [ring[i]!, ring[i + 1]!, ring[(i + 2) % n]!, ring[(i + 3) % n]!];
    twice += ax * by - bx * ay;
    round += exact.hypot(bx - ax, by - ay);
  }
  const width = Math.abs(twice) / Math.max(round, 1e-6);
  for (let level = 9; level < 11; level++)
    if ((Math.PI / 2) * (R / (1 << level) / (TILE_TEXELS / SAMPLES_PER_VERTEX)) <= width / 2)
      return level;
  return 11;
}

/** The ramp under a flight of steps, a little under the treads' line. */
const flight = (f: StairFlight): Run => ({
  points: [f.x0, f.y0, f.x1, f.y1],
  z: [f.z0 - GROUND.under, f.z1 - GROUND.under],
});

function padRing(p: Pad): number[] {
  const [c, s] = [exact.cos(p.angle), exact.sin(p.angle)];
  const at = (a: number, b: number) => [
    p.x + a * p.halfLength * c - b * p.halfWidth * s,
    p.y + a * p.halfLength * s + b * p.halfWidth * c,
  ];
  return [...at(-1, -1), ...at(1, -1), ...at(1, 1), ...at(-1, 1)];
}

/** A stretch of a street: its points (x, y each) and the height at each. */
interface Run {
  points: number[];
  z: number[];
}

/** Where a settlement may shape the ground. */
class FreeGround {
  constructor(private readonly opts: GroundOptions) {}

  /** Why a point may not be shaped, or null; `road` also for the regional roads' own ground. */
  private blocked(x: number, y: number, road: boolean): string | null {
    const c = this.opts.context;
    if (c?.mouths.some((m) => away(m, x, y) < GROUND.mouthClear)) return 'near a tunnel mouth';
    if (road && c?.roads.some((r) => away(r, x, y) < 0)) return 'on a road';
    return this.wet(x, y) ? 'in water' : null;
  }

  private wet(x: number, y: number): boolean {
    const p = this.opts.patch;
    if (!p) return false;
    const i = Math.round((x - p.x0) / p.cell);
    const j = Math.round((y - p.y0) / p.cell);
    return i >= 0 && j >= 0 && i < p.nx && j < p.ny && p.water[j * p.nx + i]! > 0;
  }

  /**
   * Why a platform is left out, or null: any of it near a mouth, or its middle or half its corners
   * in water. (A road's bed holds through it, and a channel is never raised, by the stack.)
   */
  area(ring: readonly number[]): string | null {
    const [mx, my] = middle(ring);
    const n = ring.length / 2;
    let wet = 0;
    for (let i = 0; i < n; i++) {
      const [x, y] = [ring[2 * i]!, ring[2 * i + 1]!];
      const why = this.blocked(x, y, false) ?? this.blocked((x + mx) / 2, (y + my) / 2, false);
      if (why === 'near a tunnel mouth') return why;
      if (this.wet(x, y)) wet++;
    }
    return 2 * wet >= n ? 'in water' : this.blocked(mx, my, false);
  }

  /** The runs of a street that are free along their middle line, cut to a meter. */
  runs(points: readonly number[], z: readonly number[]): Run[] {
    const out: Run[] = [];
    let run: Run = { points: [], z: [] };
    let length = 0;
    const close = () => {
      if (length >= GROUND.least) out.push(run);
      run = { points: [], z: [] };
      length = 0;
    };
    const put = (x: number, y: number, h: number) => {
      const n = run.points.length;
      const step = n ? exact.hypot(x - run.points[n - 2]!, y - run.points[n - 1]!) : 1;
      if (step < 0.01) return;
      if (n) length += step;
      run.points.push(x, y);
      run.z.push(h);
    };
    for (let i = 0; i + 1 < z.length; i++) {
      const [ax, ay, bx, by] = points.slice(2 * i, 2 * i + 4) as [number, number, number, number];
      const n = Math.max(1, Math.ceil(exact.hypot(bx - ax, by - ay)));
      let last: [number, number, number] | null = null;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const [x, y, h] = [ax + (bx - ax) * t, ay + (by - ay) * t, z[i]! + (z[i + 1]! - z[i]!) * t];
        if (h < GROUND.shore || this.blocked(x, y, true)) {
          if (last) put(...last);
          last = null;
          close();
        } else {
          if (!last) put(x, y, h);
          last = [x, y, h];
        }
      }
      if (last) put(...last);
    }
    close();
    return out;
  }
}

/** Distance (m) from a reach's edge; negative inside. */
function away(r: Reach, x: number, y: number): number {
  const [dx, dy] = [r.bx - r.ax, r.by - r.ay];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - r.ax) * dx + (y - r.ay) * dy) / l2)) : 0;
  return exact.hypot(x - r.ax - t * dx, y - r.ay - t * dy) - r.half;
}

/**
 * What the world's edits hold within `reach` m of the settlement: the roads' formations and the
 * tunnels' mouths, from the stack itself, without any settlement's own operators.
 */
export function groundContext(
  edits: TerrainEdits,
  frame: SettlementFrame,
  reach: number,
): GroundContext {
  const { stack } = edits;
  const out: GroundContext = { roads: [], mouths: [] };
  const far = reach + GROUND.mouthClear;
  const seen = new Set<number>();
  const tiles = new Set<string>();
  const d = new Vec3d();
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++) {
      d.set(...frame.toSphere((i * far) / 2, (j * far) / 2));
      const t = tileForDirection(d, STACK_INDEX_LEVEL);
      const key = tileKeyString(t);
      if (tiles.has(key)) continue;
      tiles.add(key);
      for (const p of stack.piecesForTile(t)) {
        if (seen.has(p)) continue;
        seen.add(p);
        const op = stack.pieceOp[p]!;
        const kind = stack.opSource[op]!.kind;
        const list =
          kind === 'road'
            ? out.roads
            : kind === 'mouth' || kind === 'terraform'
              ? out.mouths
              : null;
        if (!list) continue;
        const s = stack.pieceSeg[p]!;
        const [data, a, b] =
          s >= 0
            ? [stack.seg, s * SEG_FIELDS, s * SEG_FIELDS + 3]
            : [
                stack.ops,
                stack.opAt[op]! + OP_HEAD + OP_PARAMS,
                stack.opAt[op]! + OP_HEAD + OP_PARAMS,
              ];
        const [ax, ay] = frame.toPlane(data[a]!, data[a + 1]!, data[a + 2]!);
        const [bx, by] = frame.toPlane(data[b]!, data[b + 1]!, data[b + 2]!);
        const half = s >= 0 ? Math.max(data[a + 8]!, data[a + 9]!) : 0;
        const r: Reach = { ax, ay, bx, by, half };
        if (away(r, 0, 0) <= (list === out.roads ? reach : far)) list.push(r);
      }
    }
  return out;
}
