/**
 * The portals' seams in the world's build (WP-2.96b, D-615 (a)): after the alignment, every
 * tunnel portal's bore cutter (`boreCutter`) is met with the final surface — the drawn ground
 * before the edits (the level-6 data tiles and the render detail's default octaves,
 * `drawnGroundSampler`, the profile's ground of WP-2.93a) through the one height function's
 * edits (`TerrainEdits.apply`, without the settle pass's residual, which the app leaves off,
 * D-580) — and traced into a seam (`portalSeam`), stored with the world (`encodeSeams`).
 *
 * **Tasks.** The stage lists the data tiles under every portal's trace (a square of
 * `SEAM.reach` + 20 m round its face), synthesizes them on the GPU, and hands the portals to
 * workers in tasks of at most `SEAM_BAKE.portals`, each with what its trace reads and nothing
 * more: its data tiles' heights, an excerpt of the edits (the corridors, mouths and bores whose
 * pieces reach those tiles, in their order, so the stack evaluates as the whole one does there)
 * and of the protected channels (the segments the tiles list, renumbered). A task is plain data
 * (`SeamTask`): the worker (`traceSeamTask`) builds its edits, traces its portals and returns
 * them encoded. The tools run the same `traceSeamTask` inline. Results are put in portal order,
 * so the record does not depend on which worker finished first.
 *
 * The trace's cost is the edits' evaluation (about 80 µs a point at a mouth, 3,000 to 3,600
 * points a portal on this machine's CPU), so the stage runs in the alignment's pool.
 */
import { tileForDirection, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import type { WorldSeed } from '../../core/rng';
import { Vec3d } from '../../core/vec3d';
import { channelsForTile } from '../edits/channels';
import type { ChannelSource } from '../edits/channels';
import type { CorridorEdit } from '../edits/corridor';
import type { BoreHoldEdit } from '../edits/boreHold';
import type { MouthEdit } from '../edits/mouth';
import type { RetainingWall } from '../edits/retaining';
import { terrainEditsFor } from '../edits/assemble';
import { decodeSeams, encodeSeams, SEAM } from '../edits/seams';
import type { Seam } from '../edits/seams';
import { STACK_INDEX_LEVEL } from '../edits/stack';
import type { EditOperator } from '../edits/stack';
import type { TerrainEdits } from '../edits/terrainEdits';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { drawnGroundSampler, PROFILE_GROUND_LEVEL, renderDetailNoise } from './fineGround';
import { portalSeam, tunnelPoint } from './tunnels';
import type { TunnelRecord } from './tunnels';

/** The stage's figures. */
export const SEAM_BAKE = {
  /** Portals per task at most: enough to keep a worker busy a second or two. */
  portals: 6,
  /** The trace's square round each face: the raster's reach and this much more (m). */
  margin: 20,
  /** The square is sampled this far apart (m) for its data tiles. */
  step: 60,
  /** Data tiles per synthesizer call. */
  batch: 8,
  /** The seams' record's version, stored with the world beside the encoding's own. */
  version: 1,
} as const;

/** A tunnel record as plain data, for a task (its points' and center's `Vec3d`s flattened). */
export interface PlainTunnel {
  link: number;
  i0: number;
  i1: number;
  points: Float64Array;
  design: number[];
  s: number[];
  main: boolean;
  halfWidth: number;
  portals: [number, number];
  center: [number, number, number];
  length: number;
}

/** One worker's share of the trace: plain data, structured-cloned to it. */
export interface SeamTask {
  radius: number;
  seed: WorldSeed;
  /** Each portal: its tunnel's number in the world's list, its end, and the tunnel's record. */
  portals: { tunnel: number; end: 0 | 1; record: PlainTunnel }[];
  /** The data tiles its traces read: key strings and heights (TILE_STRIDE² each). */
  tiles: [string, Float32Array][];
  /** The edits whose pieces reach those tiles, in the world's order. */
  corridors: CorridorEdit[];
  mouths: MouthEdit[];
  bores: BoreHoldEdit[];
  /** The retaining walls whose holds reach those tiles (WP-2.134): the excerpt's own, not found again. */
  walls: RetainingWall[];
  /** The built dams' walls that reach those tiles (`water/damWalls.ts`), whole dams. */
  dams: EditOperator[];
  /** The protected channels near those tiles: the segments (renumbered) and each level-6 tile's list. */
  channels: { segments: RiverSegments; lists: [string, number[]][] } | null;
}

/** A task's result: its seams (`encodeSeams`), the time it took and its counts. */
export interface SeamTaskResult {
  seams: ArrayBuffer;
  ms: number;
  /** Ground lookups outside the tiles sent (should stay 0). */
  missing: number;
  evaluations: number;
  /** Portals traced, and those with no hole. */
  portals: number;
  empty: number;
  /** The slowest portal's trace (ms). */
  slowestMs: number;
}

export function plainTunnel(t: TunnelRecord): PlainTunnel {
  const points = new Float64Array(t.points.length * 3);
  t.points.forEach((p, i) => points.set([p.x, p.y, p.z], i * 3));
  return {
    link: t.link,
    i0: t.i0,
    i1: t.i1,
    points,
    design: t.design.slice(),
    s: t.s.slice(),
    main: t.main,
    halfWidth: t.halfWidth,
    portals: [t.portals[0], t.portals[1]],
    center: [t.center.x, t.center.y, t.center.z],
    length: t.length,
  };
}

/** The record again from `plainTunnel` (its approaches left out: a seam's trace reads none). */
export function tunnelFromPlain(p: PlainTunnel): TunnelRecord {
  const points: Vec3d[] = [];
  for (let i = 0; i < p.points.length; i += 3)
    points.push(new Vec3d(p.points[i]!, p.points[i + 1]!, p.points[i + 2]!));
  return {
    link: p.link,
    i0: p.i0,
    i1: p.i1,
    points,
    design: p.design,
    s: p.s,
    main: p.main,
    halfWidth: p.halfWidth,
    portals: [p.portals[0], p.portals[1]],
    center: new Vec3d(p.center[0], p.center[1], p.center[2]),
    length: p.length,
    approaches: [null, null],
  };
}

/** The level-6 data tiles under portal `end` of `t`'s trace: a square round its face. */
export function portalTraceTiles(t: TunnelRecord, end: 0 | 1, R: number): TileKey[] {
  const c = tunnelPoint(t, t.portals[end], R).normalize();
  const e = new Vec3d(0, 1, 0).cross(c);
  if (e.lengthSq() < 1e-12) e.set(1, 0, 0);
  e.normalize();
  const n = c.clone().cross(e);
  const half = SEAM.reach + SEAM_BAKE.margin;
  const keys = new Map<string, TileKey>();
  const d = new Vec3d();
  const steps = Math.ceil((2 * half) / SEAM_BAKE.step);
  for (let a = 0; a <= steps; a++)
    for (let b = 0; b <= steps; b++) {
      const x = -half + (2 * half * a) / steps;
      const y = -half + (2 * half * b) / steps;
      d.copy(c)
        .addScaled(e, x / R)
        .addScaled(n, y / R)
        .normalize();
      const k = tileForDirection(d, PROFILE_GROUND_LEVEL);
      keys.set(tileKeyString(k), k);
    }
  return [...keys.values()];
}

/**
 * The edits' excerpt for tiles `keys` (level `STACK_INDEX_LEVEL`): the corridors, mouths and
 * bores whose pieces reach any of them, by their indices in the lists `edits` was built from
 * (`mouths` and `bores` those lists), each list in its own order, and the retaining walls whose
 * holds reach them (WP-2.134), and the walls of the built dams that do (WP-2.167); the roads' berms
 * and the terraces left out.
 */
export function editsExcerpt(
  edits: TerrainEdits,
  mouths: readonly MouthEdit[],
  bores: readonly BoreHoldEdit[],
  keys: readonly TileKey[],
): {
  corridors: CorridorEdit[];
  mouths: MouthEdit[];
  bores: BoreHoldEdit[];
  walls: RetainingWall[];
  dams: EditOperator[];
} {
  const stack = edits.stack;
  const roads = new Set<number>();
  const cones = new Set<number>();
  const holds = new Set<number>();
  const walls = new Set<number>();
  const dams = new Set<number>();
  for (const k of keys) {
    if (k.level !== STACK_INDEX_LEVEL) throw new Error('editsExcerpt: level-6 tiles only');
    for (const p of stack.piecesForTile(k)) {
      const src = stack.opSource[stack.pieceOp[p]!]!;
      if (src.kind === 'road' || src.kind === 'mouth') roads.add(src.ref);
      else if (src.kind === 'terraform') cones.add(src.ref);
      else if (src.kind === 'hold') holds.add(src.ref);
      else if (src.kind === 'wall') walls.add(src.ref);
      else if (src.kind === 'dam') dams.add(src.ref);
      // The roads' berms keep 45 m off every apex (berms.ts's `portalClear`) and the terraces
      // 200 m off every mouth (farmland/terraces.ts's `TERRACE_AVOID`), past any seam's reach,
      // so the seams are traced without them, the same with either on or off. So do the
      // settlements' operators (groundOps.ts's `GROUND.mouthClear`), which come later still.
      // A host's sites keep the same distance (render/world/sites/siteLayer.ts).
      else if (['berm', 'terrace', 'settlement', 'site'].includes(src.kind)) continue;
      else throw new Error(`editsExcerpt: an operator of kind ${src.kind} has no list here`);
    }
  }
  const pick = <T>(list: readonly T[], refs: Set<number>): T[] =>
    [...refs].sort((a, b) => a - b).map((i) => list[i]!);
  return {
    corridors: pick(edits.corridors, roads),
    mouths: pick(mouths, cones),
    bores: pick(bores, holds),
    walls: pick(edits.walls, walls),
    dams: edits.operators.filter((o) => o.source.kind === 'dam' && dams.has(o.source.ref)),
  };
}

/** The protected channels' excerpt for level-6 tiles `keys` (`SeamTask.channels`). */
export function channelsExcerpt(
  src: ChannelSource,
  keys: readonly TileKey[],
  R: number,
): NonNullable<SeamTask['channels']> {
  const F = src.segments.fields ?? RIVER_SEGMENT_FIELDS;
  const lists: [string, number[]][] = [];
  const renumber = new Map<number, number>();
  const data: number[] = [];
  for (const k of keys) {
    const ids = channelsForTile(src, k, R);
    const mine = ids.map((id) => {
      let j = renumber.get(id);
      if (j === undefined) {
        j = renumber.size;
        renumber.set(id, j);
        for (let f = 0; f < F; f++) data.push(src.segments.data[id * F + f]!);
      }
      return j;
    });
    lists.push([tileKeyString(k), mine]);
  }
  return {
    segments: { count: renumber.size, data: Float64Array.from(data), fields: F },
    lists,
  };
}

/** A channel source over an excerpt: its tiles' lists, nothing elsewhere. */
function excerptSource(ex: NonNullable<SeamTask['channels']>): ChannelSource {
  const byKey = new Map(ex.lists);
  return {
    segments: ex.segments,
    forTile: (k) => byKey.get(tileKeyString(k)) ?? [],
  };
}

/** Traces a task's portals (in a worker, or inline in the tools): its seams, encoded. */
export function traceSeamTask(task: SeamTask): SeamTaskResult {
  const t0 = performance.now();
  const R = task.radius;
  const edits = terrainEditsFor({
    radius: R,
    channels: task.channels ? excerptSource(task.channels) : null,
    corridors: task.corridors,
    mouths: task.mouths.map((m) => ({
      ...m,
      apex: new Vec3d(m.apex.x, m.apex.y, m.apex.z),
      axis: new Vec3d(m.axis.x, m.axis.y, m.axis.z),
    })),
    bores: task.bores,
    walls: task.walls ?? [],
    operators: task.dams,
  });
  const ground = drawnGroundSampler(new Map(task.tiles), R, renderDetailNoise(task.seed));
  const height = (d: Readonly<Vec3d>) => edits.apply(d, ground.height(d));
  const seams: Seam[] = [];
  let evaluations = 0;
  let empty = 0;
  let slowestMs = 0;
  for (const p of task.portals) {
    const a = performance.now();
    const got = portalSeam(tunnelFromPlain(p.record), p.tunnel, p.end, R, height);
    slowestMs = Math.max(slowestMs, performance.now() - a);
    if (!got) {
      empty++;
      continue;
    }
    evaluations += got.trace.evaluations;
    seams.push(got.seam);
  }
  return {
    seams: encodeSeams(seams),
    ms: performance.now() - t0,
    missing: ground.missing(),
    evaluations,
    portals: task.portals.length,
    empty,
    slowestMs,
  };
}

export class SeamBakeCancelled extends Error {
  constructor() {
    super('seam bake cancelled');
  }
}

/** What the stage reports besides the seams. */
export interface SeamBakeStats {
  portals: number;
  seams: number;
  tasks: number;
  dataTiles: number;
  /** Wall time (ms), the synthesizer's share of it, and the workers' time summed. */
  ms: number;
  synthMs: number;
  workerMs: number;
  slowestMs: number;
  missing: number;
}

/**
 * Every portal's seam of `records` (the stage): data tiles from `synthesize` (the GPU), tasks
 * traced by `trace` (a worker pool, or `traceSeamTask` inline), at most `workers` × 2 in flight.
 * `edits` is the one height function the app builds, from `mouths` and `bores` and the edits'
 * own corridors; `channels` its protected channels (the river index).
 */
export async function bakeSeams(o: {
  records: readonly TunnelRecord[];
  radius: number;
  seed: WorldSeed;
  edits: TerrainEdits;
  mouths: readonly MouthEdit[];
  bores: readonly BoreHoldEdit[];
  channels: ChannelSource | null;
  synthesize: (keys: TileKey[]) => Promise<Float32Array[]>;
  trace: (task: SeamTask) => Promise<SeamTaskResult>;
  workers: number;
  onProgress?: (fraction: number, done: number, total: number) => void;
  cancelled?: () => boolean;
}): Promise<{ seams: Seam[]; stats: SeamBakeStats }> {
  const t0 = performance.now();
  const R = o.radius;
  // The portals in their tunnels' order, each with its tiles; grouped into tasks by their
  // first tile, so a task's portals share their data and their excerpts.
  const portals: { tunnel: number; end: 0 | 1; keys: TileKey[]; group: string }[] = [];
  for (const [k, t] of o.records.entries())
    for (const end of [0, 1] as const) {
      const keys = portalTraceTiles(t, end, R);
      portals.push({
        tunnel: k,
        end,
        keys,
        group: keys.map(tileKeyString).sort().join('|'),
      });
    }
  const groups = new Map<string, typeof portals>();
  for (const p of portals) {
    const g = groups.get(p.group);
    if (g) g.push(p);
    else groups.set(p.group, [p]);
  }
  const tasks: (typeof portals)[] = [];
  for (const g of groups.values())
    for (let i = 0; i < g.length; i += SEAM_BAKE.portals)
      tasks.push(g.slice(i, i + SEAM_BAKE.portals));
  // The data tiles, synthesized once.
  const all = new Map<string, TileKey>();
  for (const p of portals) for (const k of p.keys) all.set(tileKeyString(k), k);
  const heights = new Map<string, Float32Array>();
  const keys = [...all.values()];
  let synthMs = 0;
  for (let i = 0; i < keys.length; i += SEAM_BAKE.batch) {
    if (o.cancelled?.()) throw new SeamBakeCancelled();
    const part = keys.slice(i, i + SEAM_BAKE.batch);
    const s0 = performance.now();
    const got = await o.synthesize(part);
    synthMs += performance.now() - s0;
    got.forEach((h, j) => heights.set(tileKeyString(part[j]!), h));
  }
  const plain = new Map<number, PlainTunnel>();
  const plainOf = (k: number) => {
    let p = plain.get(k);
    if (!p) plain.set(k, (p = plainTunnel(o.records[k]!)));
    return p;
  };
  const taskOf = (ps: typeof portals): SeamTask => {
    const tk = new Map<string, TileKey>();
    for (const p of ps) for (const k of p.keys) tk.set(tileKeyString(k), k);
    const tiles = [...tk.values()];
    const ex = editsExcerpt(o.edits, o.mouths, o.bores, tiles);
    return {
      radius: R,
      seed: o.seed,
      portals: ps.map((p) => ({ tunnel: p.tunnel, end: p.end, record: plainOf(p.tunnel) })),
      tiles: tiles.map((k) => [tileKeyString(k), heights.get(tileKeyString(k))!]),
      ...ex,
      channels: o.channels ? channelsExcerpt(o.channels, tiles, R) : null,
    };
  };
  const results: Seam[][] = new Array<Seam[]>(tasks.length);
  let workerMs = 0;
  let slowestMs = 0;
  let missing = 0;
  let done = 0;
  let next = 0;
  const inFlight = Math.max(1, o.workers * 2);
  const run = async (): Promise<void> => {
    while (next < tasks.length) {
      if (o.cancelled?.()) throw new SeamBakeCancelled();
      const i = next++;
      const r = await o.trace(taskOf(tasks[i]!));
      results[i] = decodeSeams(r.seams);
      workerMs += r.ms;
      slowestMs = Math.max(slowestMs, r.slowestMs);
      missing += r.missing;
      done += tasks[i]!.length;
      o.onProgress?.(done / Math.max(1, portals.length), done, portals.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(inFlight, tasks.length) }, run));
  const seams = results.flat().sort((a, b) => a.id - b.id);
  return {
    seams,
    stats: {
      portals: portals.length,
      seams: seams.length,
      tasks: tasks.length,
      dataTiles: keys.length,
      ms: performance.now() - t0,
      synthMs,
      workerMs,
      slowestMs,
      missing,
    },
  };
}

/** The seams' record stored with a world (`StoredWorld.seams`): the encoding and its version. */
export interface StoredSeams {
  version: number;
  /** The alignment record's version the seams were traced on. */
  alignment: number;
  buffer: ArrayBuffer;
}
