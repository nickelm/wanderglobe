/**
 * The alignment stage: every link of the network tier aligned
 * once, when the world is built, behind a progress bar, and stored with it.
 *
 * The caller supplies the ground (`synthesize`: level-5 tile heights from the
 * terrain's synthesizer on the GPU) and the workers (`run`: a pool in the app,
 * the same code inline in tools and tests). Tasks go out in the order given, the roads first
 * (`linkTasks`), with a few in flight per worker; their tiles are synthesized just before, kept
 * in a small cache that consecutive tasks share, and copied to the worker
 * with the task. With `plan` and `profile` (WP-2.93a, the app and the tools) a link takes two
 * trips: the worker plans it over the router's tiles, the stage synthesizes the data tiles
 * under the plan's points (`synthesizeGround`, a cache of their own on the same GPU chain),
 * and a worker designs its profile over that ground. A path takes one trip: it edits no
 * ground (D-066), so its plan is its store (`pathLink`, D-582) and no data tiles or profile
 * follow. Results are packed by the tasks' ids, so the record does not depend on the order the
 * links were laid in, on which worker finished first, or on how many a visit before had laid
 * (`kept`, WP-2.174a).
 */
import * as exact from '../../core/exact';
import { tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import type { Alignments } from './alignments';
import { packAlignments } from './alignments';
import { planGroundTiles, PROFILE_GROUND_LEVEL, profileTile, ROUTER_GROUND } from './fineGround';
import type { DrawnTile } from './fineGround';
import { NETWORK, pathLink } from './link';
import type { AlignedLink, LinkPlan, LinkTask } from './link';
import type { TaskRivers } from './riverCrossings';
import { taskTiles } from './tileHeights';
import type { TileGround } from './tileHeights';

export class AlignmentCancelled extends Error {
  constructor() {
    super('alignment cancelled');
  }
}

interface AlignmentBuildCommon {
  tasks: readonly LinkTask[];
  radius: number;
  /** The ground of these tiles, in order (TILE_STRIDE² samples each). */
  synthesize: (keys: TileKey[]) => Promise<TileGround[]>;
  /** The rivers near these tiles; none by default. */
  rivers?: (keys: TileKey[]) => TaskRivers;
  /** Workers available. */
  workers: number;
  /** Fraction done (by anchor-chord length) and links done. */
  onProgress?: (fraction: number, done: number, total: number) => void;
  cancelled?: () => boolean;
  /**
   * Links laid before, by a build that ended early: taken as they are, one per task of the same
   * id, network and line; any other is left out.
   */
  kept?: readonly AlignedLink[];
  /** Hears each link as it is laid, not of the `kept`. */
  onLink?: (link: AlignedLink) => void;
  /** The last road is laid: what follows are paths. */
  onRoads?: () => void;
  /** Tiles kept between tasks (272 KB each). */
  cacheTiles?: number;
  /** Tiles per synthesizer call. */
  batch?: number;
}

/** One step per link: the profile reads the plan's own ground (the router's level-5 relief). */
export interface AlignmentBuildInOne extends AlignmentBuildCommon {
  /** Aligns one task on one worker. */
  run: (
    task: LinkTask,
    tiles: [string, TileGround][],
    rivers: TaskRivers | null,
  ) => Promise<AlignedLink>;
}

/**
 * Two steps per link (WP-2.93a): the plan over the router's tiles, then the profile over the
 * drawn ground at the plan's points, from the data tiles under them (`planGroundTiles`),
 * synthesized in between.
 */
export interface AlignmentBuildInTwo extends AlignmentBuildCommon {
  /**
   * Plans one task on one worker: a road over the data tiles under its search bands (WP-2.112,
   * `drawnRouterGround`), a path over the router's level-5 tiles.
   */
  plan: (
    task: LinkTask,
    tiles: [string, TileGround | DrawnTile][],
    rivers: TaskRivers | null,
  ) => Promise<LinkPlan>;
  /**
   * The data tiles' heights, lakes and cover bytes (level PROFILE_GROUND_LEVEL, `drawnTileOf`
   * with the materials), in order.
   */
  synthesizeGround: (keys: TileKey[]) => Promise<DrawnTile[]>;
  /** Designs a plan's profile on one worker over the data tiles under its points. */
  profile: (plan: LinkPlan, tiles: [string, DrawnTile][]) => Promise<AlignedLink>;
  /** Data tiles kept between tasks (about 350 KB each with their cover). */
  cacheGroundTiles?: number;
}

export type AlignmentBuildOptions = AlignmentBuildInOne | AlignmentBuildInTwo;

function taskLength(t: LinkTask): number {
  let L = 0;
  const a = t.anchors;
  for (let i = 3; i < a.length; i += 3)
    L += exact.hypot(a[i]! - a[i - 3]!, a[i + 1]! - a[i - 2]!, a[i + 2]! - a[i - 1]!);
  return L;
}

/**
 * A cache of synthesized tiles shared by the stage's lanes: `ensure` returns the tiles of
 * `keys`, synthesizing those not cached on the one GPU chain (`gpu`), most recently used
 * kept, the rest evicted past `capacity` unless a lane holds them. A lane waits for its own tiles
 * alone, those another lane has queued among them, and not at all where every one is cached
 * (WP-2.174a).
 */
function tileCache<T>(
  synthesize: (keys: TileKey[]) => Promise<T[]>,
  capacity: number,
  batch: number,
  gpu: { chain: Promise<unknown> },
): {
  ensure: (keys: TileKey[]) => Promise<[string, T][]>;
  synthesized: () => number;
  /** Lets every tile go; to be called when no lane will ask again. */
  release: () => void;
} {
  const cache = new Map<string, T>();
  let synthesized = 0;
  // Tiles a lane is waiting for or about to hand out are pinned: another lane's
  // eviction must not drop them in between (it did, with 16 lanes).
  const pinned = new Map<string, number>();
  /** The call that makes a tile not made yet. */
  const queued = new Map<string, Promise<void>>();
  const ensure = async (keys: TileKey[]): Promise<[string, T][]> => {
    const want = keys.map((k) => tileKeyString(k));
    for (const s of want) pinned.set(s, (pinned.get(s) ?? 0) + 1);
    try {
      const missing = keys.filter((_, i) => !cache.has(want[i]!) && !queued.has(want[i]!));
      if (missing.length) {
        const job = gpu.chain.then(async () => {
          try {
            for (let i = 0; i < missing.length; i += batch) {
              const part = missing.slice(i, i + batch);
              const tiles = await synthesize(part);
              part.forEach((k, j) => cache.set(tileKeyString(k), tiles[j]!));
              synthesized += part.length;
            }
          } finally {
            for (const k of missing) queued.delete(tileKeyString(k));
          }
        });
        for (const k of missing) queued.set(tileKeyString(k), job);
        gpu.chain = job.catch(() => undefined);
      }
      const jobs = new Set(want.flatMap((s) => queued.get(s) ?? []));
      if (jobs.size > 0) await Promise.all(jobs);
      return want.map((s) => {
        const h = cache.get(s);
        if (h === undefined) throw new Error(`alignment: tile ${s} was not synthesized`);
        // Most recently used last.
        cache.delete(s);
        cache.set(s, h);
        return [s, h];
      });
    } finally {
      for (const s of want) {
        const n = pinned.get(s)! - 1;
        if (n > 0) pinned.set(s, n);
        else pinned.delete(s);
      }
      for (const s of cache.keys()) {
        if (cache.size <= capacity) break;
        if (!pinned.has(s)) cache.delete(s);
      }
    }
  };
  return { ensure, synthesized: () => synthesized, release: () => cache.clear() };
}

export async function buildAlignments(o: AlignmentBuildOptions): Promise<Alignments> {
  const t0 = performance.now();
  const batch = o.batch ?? 8;
  // One synthesizer call at a time, whichever tiles.
  const gpu = { chain: Promise.resolve() as Promise<unknown> };
  const routed = tileCache(o.synthesize, o.cacheTiles ?? 192, batch, gpu);
  const two = 'plan' in o ? o : null;
  const drawn = two
    ? tileCache(two.synthesizeGround, two.cacheGroundTiles ?? 384, batch, gpu)
    : null;

  const byId = new Map(o.tasks.map((t) => [t.id, t]));
  const results = new Map<number, AlignedLink>();
  for (const l of o.kept ?? []) {
    const t = byId.get(l.id);
    if (t && t.network === l.network && t.line === l.line) results.set(l.id, l);
  }
  const lengths = o.tasks.map(taskLength);
  const totalLength = lengths.reduce((a, b) => a + b, 0) || 1;
  let doneLength = o.tasks.reduce((s, t, i) => s + (results.has(t.id) ? lengths[i]! : 0), 0);
  /** The tasks left, by their places in `tasks`. */
  const todo = [...o.tasks.keys()].filter((i) => !results.has(o.tasks[i]!.id));
  let roadsLeft = todo.filter((i) => o.tasks[i]!.network === NETWORK.Road).length;
  const roadsDone = () => {
    // The data tiles are the roads' alone: they go before the paths' own fill their cache.
    drawn?.release();
    o.onRoads?.();
  };
  if (roadsLeft === 0) roadsDone();
  let next = 0;
  let failure: unknown = null;
  const inFlight = Math.max(1, o.workers) * 2;
  const lane = async () => {
    while (next < todo.length && failure === null) {
      if (o.cancelled?.()) throw new AlignmentCancelled();
      const i = todo[next++]!;
      const task = o.tasks[i]!;
      // A road routes over the drawn ground (WP-2.112): the data tiles under its search
      // bands, which the profile's tiles then come from; a path over the level-5 relief.
      const onDrawn = !!drawn && ROUTER_GROUND.drawn && task.network === NETWORK.Road;
      const keys = taskTiles(task, o.radius, onDrawn ? PROFILE_GROUND_LEVEL : undefined);
      const tiles = onDrawn && drawn ? await drawn.ensure(keys) : await routed.ensure(keys);
      if (o.cancelled?.()) throw new AlignmentCancelled();
      const rivers = o.rivers ? o.rivers(keys) : null;
      let link: AlignedLink;
      if (two && drawn) {
        const plan = await two.plan(task, tiles, rivers);
        if (o.cancelled?.()) throw new AlignmentCancelled();
        // A path edits no ground (D-066): the plan is its store, and no data
        // tiles or profile follow (D-582, eager with the roads).
        if (task.network === NETWORK.Path) link = pathLink(plan, o.radius);
        else {
          const ground = await drawn.ensure(planGroundTiles(plan.points));
          if (o.cancelled?.()) throw new AlignmentCancelled();
          link = await two.profile(
            plan,
            ground.map(([k, t]): [string, DrawnTile] => [k, profileTile(t)]),
          );
        }
      } else
        link = await (o as AlignmentBuildInOne).run(task, tiles as [string, TileGround][], rivers);
      results.set(task.id, link);
      o.onLink?.(link);
      if (task.network === NETWORK.Road && --roadsLeft === 0) roadsDone();
      doneLength += lengths[i]!;
      o.onProgress?.(doneLength / totalLength, results.size, o.tasks.length);
    }
  };
  await Promise.all(
    Array.from({ length: inFlight }, () =>
      lane().catch((e: unknown) => {
        failure ??= e;
      }),
    ),
  );
  if (failure !== null) throw failure;
  // A record is read as the world's roads and paths, all of them: a part of them is never packed.
  if (results.size !== o.tasks.length)
    throw new Error(`alignment: ${results.size} of ${o.tasks.length} links were laid`);
  return packAlignments([...results.values()], o.radius, {
    ms: performance.now() - t0,
    tiles: routed.synthesized(),
    groundTiles: drawn?.synthesized() ?? 0,
  });
}

/** Whether a record holds the link of every task, each in its place, and nothing else. */
export function isWhole(
  al: Pick<Alignments, 'count' | 'network' | 'line'>,
  tasks: readonly LinkTask[],
): boolean {
  return (
    al.count === tasks.length &&
    tasks.every((t) => al.network[t.id] === t.network && al.line[t.id] === t.line)
  );
}
