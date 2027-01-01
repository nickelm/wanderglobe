/**
 * The footpaths, the game trails and the tracks (WP-2.191a) of a world laid after it is shown,
 * nearest first (WP-2.174b, P-058, D-1118). One queue holds every one that is not laid; here all of
 * them are paths, and the tracks' tasks are the list's last. It is ordered round a place (`center`) in
 * rings, and within a ring along the curve of the paths' ids, so that links which share tiles follow
 * one another. `near` puts the paths of the nine level-5 tiles round a place before all others and
 * lays them with every worker; `lay` does the same for paths a trail up a peak waits for. The rest
 * is laid by `pace` workers: all while the map is open, one behind the walk, none on a phone's walk.
 *
 * A path is planned over the router's level-5 tiles and the rivers alone, as in `buildAlignments`,
 * and reads no other link. So the record is the same to the byte whatever the order, however many
 * workers lay it and over however many visits (`kept`). Until every path is laid there is no such
 * record: `record` is the one the visit began with, and `partial` says by its name what it is.
 *
 * That one holds the roads at least, and whatever of the list follows them: a finished world's all,
 * and one stored before the tracks were laid its paths.
 *
 * The view takes paths in parts (`take`): those near a place, all it lacks there, in a finished
 * world too, for a world's tracks and paths are too many to draw. `shown` lists the parts, and `edge` says how far off the nearest path is that the view does not show.
 */
import * as exact from '../../core/exact';
import { neighborTile, tileForDirection, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { KM } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { firstLinks, joinAlignments, packAlignments, pickLinks, withoutTracks } from './alignments';
import type { Alignments } from './alignments';
import { isFirst, taskLength } from './build';
import { PROFILE_GROUND_LEVEL } from './fineGround';
import { bandForTask, isCartWay, NETWORK, pathLink, wantsDrawnGround } from './link';
import type { AlignedLink, LinkPlan, LinkTask } from './link';
import type { TaskRivers } from './riverCrossings';
import { Calls, tileCache } from './tileCache';
import { ALIGN_LEVEL, taskOff, taskTiles } from './tileHeights';
import type { TileGround } from './tileHeights';

export const PATH_LAYER = {
  /** Width of a ring of the queue (m): a level-5 tile. */
  ring: 24 * KM,
  /** Farther than this from a place no band reaches the nine tiles round it (m). */
  nine: 60 * KM,
  /** Tiles kept between links (272 KB each) and tiles a call, with every worker... */
  allTiles: 192,
  allBatch: 8,
  /** ...and behind the walk, where a game draws beside the calls. */
  walkTiles: 48,
  walkBatch: 2,
  /** The longest that tiles nobody waits for wait for `spare` (ms): a hidden page draws no frame. */
  sparing: 400,
  /** How often a path is tried before it is given up for the visit. */
  tries: 2,
} as const;

/** The workers that plan paths (`AlignmentPool`). */
export interface PathPool {
  /** `drawn`: the tiles are level-6 data tiles, and the line is routed over the ground as drawn. */
  plan(
    task: LinkTask,
    tiles: [string, TileGround][],
    rivers: TaskRivers | null,
    drawn?: boolean,
  ): Promise<LinkPlan>;
  dispose(): void;
}

export interface PathLayerOptions {
  /** The world's whole list, the roads first (`linkTasks` with `paths`). */
  tasks: readonly LinkTask[];
  /** The links of the list's first tasks: every road, and what is stored of the rest. */
  record: Alignments;
  /** The planet's radius (m). */
  radius: number;
  /** The ground of these tiles, in order: level 5, and level 6 for a track over steep hills. */
  synthesize: (keys: TileKey[]) => Promise<TileGround[]>;
  /** The rivers near these tiles; none by default. */
  rivers?: (keys: TileKey[]) => TaskRivers;
  /** A pool of `size` workers; the layer ends it. */
  pool: (size: number) => PathPool;
  /** The workers while something is waited for. */
  most: number;
  /** Paths an earlier visit laid. */
  kept?: readonly AlignedLink[];
  /** Hears each path as it is laid, not of the `kept`. */
  onLink?: (link: AlignedLink) => void;
  /** Nothing is being laid for now: what was laid may be stored. */
  onRest?: () => void;
  /**
   * A task as it is to be laid, asked for once its turn comes: an old way's end waits there for the
   * ruin it leads to (`oldWays.ts`). It moves no anchor farther than a few kilometers.
   */
  placed?: (task: LinkTask) => Promise<LinkTask>;
  /** What `near` lays first: the paths this near (m), and not those over the nine tiles. */
  round?: number;
}

interface Gear {
  size: number;
  pool: PathPool;
  busy: number;
}

/** Paths that go before all others, and who waits for them. */
interface Want {
  left: Set<number>;
  done: (laid: boolean) => void;
}

/** The middle of a task's anchors and how far its search bands reach from it (unit sphere). */
function capOf(t: LinkTask, radius: number): [number, number, number, number] {
  const p = t.anchors;
  const n = p.length / 3;
  const m = [0, 0, 0] as [number, number, number];
  for (let i = 0; i < p.length; i++) m[i % 3]! += p[i]! / n;
  let reach = 0;
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
    const off = exact.hypot(x - m[0], y - m[1], z - m[2]);
    const j = Math.min(i + 1, n - 1) * 3;
    const chord = exact.hypot(p[j]! - x, p[j + 1]! - y, p[j + 2]! - z);
    reach = Math.max(reach, off + chord + bandForTask(t, chord * radius) / radius);
  }
  return [...m, reach];
}

export class PathLayer {
  /** Resolves with the whole record once it is made (`seal`); never where a path could not be laid. */
  readonly whole: Promise<Alignments>;
  /** The parts the view has taken, the newest last. */
  readonly shown: Alignments[] = [];
  /** Wall time with something being laid (ms), and the time of the main thread's own part of it. */
  readonly spent = { ms: 0, main: 0 };
  /** The roads alone, which the view opens with. */
  readonly roads: Alignments;
  /** What the player saw of it, for the report (ms): the waits under the cover and the view's takeovers. */
  readonly seen = { waits: [] as number[], takeovers: [] as number[] };
  /**
   * Stores the finished world; null before the last path is laid, once it is stored and where
   * nothing is. It copies the whole world on the main thread, so the host calls it while the map is
   * open or at a cut.
   */
  store: (() => Promise<void>) | null = null;
  /**
   * Whether the ground a player stands on is missing tiles: what nobody waits for then makes none
   * until it is there.
   */
  hold: (() => boolean) | null = null;
  /**
   * What is waited for holds too: an eye in flight sees the ground under it before the paths, where a
   * cover hides both.
   */
  yields = false;
  /**
   * Whether what is drawn beside the laying has had its frames since the last tiles: asked before
   * those nobody waits for, which then come `walkBatch` a call. Null where nothing is drawn.
   */
  spare: (() => boolean) | null = null;
  private readonly paths: readonly LinkTask[];
  private readonly byId: Map<number, LinkTask>;
  /** The links laid that `o.record` lacks, by id; let go once the whole record is packed. */
  private links = new Map<number, AlignedLink>();
  /** The laid ids in the order they were laid. */
  private readonly order: number[] = [];
  private readonly laid = new Set<number>();
  private readonly failures = new Map<number, number>();
  private readonly running = new Set<number>();
  private readonly taken = new Set<number>();
  private readonly tilesOf = new Map<number, Set<string>>();
  /** Per path: the middle of its anchors' box and how far its bands reach from there (unit sphere). */
  private readonly caps: Float64Array;
  private queue: LinkTask[] | null = null;
  private at = 0;
  private place: Vec3d | null = null;
  /** What was asked for last goes first; one of each kind. */
  private readonly wants: { near: Want | null; asked: Want | null } = { near: null, asked: null };
  private workers = 0;
  private lanes = 0;
  private gear: Gear | null = null;
  private packed: Alignments | null = null;
  private readonly ground: ReturnType<typeof tileCache<TileGround>>;
  private idlers: (() => void)[] = [];
  /** The tracks routed again over the drawn ground. */
  again = 0;
  /** The paths given up. */
  private given = 0;
  private over = false;
  private since = 0;
  private finish!: (al: Alignments) => void;

  constructor(private readonly o: PathLayerOptions) {
    this.whole = new Promise((resolve) => (this.finish = resolve));
    this.paths = o.tasks.filter((t) => t.network !== NETWORK.Road);
    const roads = o.tasks.length - this.paths.length;
    if (o.record.count < roads || !isFirst(o.record, o.tasks))
      throw new Error('The paths are laid behind the whole of the roads');
    this.roads = firstLinks(o.record, roads);
    this.caps = Float64Array.from(this.paths.flatMap((t) => capOf(t, o.radius)));
    this.byId = new Map(this.paths.map((t) => [t.id, t]));
    this.ground = tileCache(
      async (keys) => {
        while (!this.over && (this.yields || !this.hurried) && this.hold?.())
          await new Promise((r) => setTimeout(r, 50));
        const asked = performance.now();
        while (!this.over && !this.waited && this.spare?.() === false) {
          if (performance.now() - asked > PATH_LAYER.sparing) break;
          await new Promise((r) => setTimeout(r, 8));
        }
        return o.synthesize(keys);
      },
      () => (this.hurried ? PATH_LAYER.allTiles : PATH_LAYER.walkTiles),
      () =>
        this.hurried && (this.waited || !this.spare) ? PATH_LAYER.allBatch : PATH_LAYER.walkBatch,
      new Calls(),
    );
    for (let id = roads; id < o.record.count; id++) this.mark(id);
    for (const l of o.kept ?? []) {
      const t = this.byId.get(l.id);
      if (t && t.line === l.line && l.network === t.network && !this.laid.has(l.id)) this.add(l);
    }
    if (o.record.count === o.tasks.length) this.packed = o.record;
    this.seal();
  }

  /** The length of all the paths along their tasks' chords, in radii. */
  get length(): number {
    return this.paths.reduce((sum, t) => sum + taskLength(t), 0);
  }

  /** How many paths there are, and how many are laid. */
  get count(): number {
    return this.paths.length;
  }
  get done(): number {
    return this.laid.size;
  }

  /** The world's record: whole once every path is laid, the one the visit began with until then. */
  get record(): Alignments {
    return this.packed ?? this.o.record;
  }
  get isWhole(): boolean {
    return this.packed !== null;
  }

  /** The roads' record and the parts the view has taken: what a body on the ground meets. */
  get inView(): readonly Alignments[] {
    return [this.roads, ...this.shown];
  }

  /** How the laying stands, as lines under the build's timings. */
  report(): string {
    const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
    const { waits, takeovers } = this.seen;
    const spent = this.spent.ms + (this.since > 0 ? performance.now() - this.since : 0);
    return [
      `After the opening: ${this.done} of ${this.count} footpaths, game trails and tracks laid`,
      `  time with some being laid: ${s(spent)}; the main thread's part, without tiles: ${s(this.spent.main)}`,
      `  waits under the cover: ${waits.map(s).join(', ') || 'none'}`,
      `  taken into the view ${takeovers.length} times, ${Math.max(0, ...takeovers).toFixed(0)} ms at most`,
    ].join('\n');
  }

  /** Whether paths are still to be laid. */
  get busy(): boolean {
    return !this.over && this.laid.size + this.given < this.paths.length;
  }

  /**
   * Makes the whole record if every path is laid: main-thread work for a moment when nothing moves,
   * as `store` is.
   */
  seal(): void {
    if (this.packed && this.laid.size === this.paths.length) this.finish(this.packed);
    if (!this.packed && !this.over && this.laid.size === this.paths.length) this.complete();
  }

  /**
   * The roads and the paths laid so far without the tracks, packed anew for each caller: no world's
   * record, but what a trail up a peak may be laid by. It reads no track (`trailNeeds.ts`).
   */
  get partial(): Alignments {
    if (this.packed) return withoutTracks(this.packed);
    return withoutTracks(
      this.join([...this.links.values()].filter((l) => l.network !== NETWORK.Track)),
    );
  }

  private join(links: readonly AlignedLink[]): Alignments {
    const { record } = this.o;
    return links.length === 0 ? record : joinAlignments(record, this.pack(links));
  }

  /** The workers that lay what nobody waits for; what is waited for has every one. */
  get pace(): number {
    return this.workers;
  }
  set pace(n: number) {
    if (n === this.workers) return;
    this.workers = n;
    this.go();
  }

  /** Orders the queue round `dir`: the paths nearest it are laid next. */
  center(dir: Readonly<Vec3d>): void {
    this.place = new Vec3d(dir.x, dir.y, dir.z);
    this.queue = null;
  }

  /**
   * Lays the paths whose search bands reach the nine level-5 tiles round `dir` before all others
   * and orders the rest round it. Resolves to true when they are laid, to false when another place
   * was asked for first or the world went; null where nothing is left to lay there.
   */
  near(dir: Readonly<Vec3d>): Promise<boolean> | null {
    this.center(dir);
    return this.want('near', this.inNine(dir));
  }

  /** The same for the paths of `tasks` alone, wherever they lie. */
  lay(tasks: readonly Pick<LinkTask, 'id'>[]): Promise<boolean> | null {
    return this.want(
      'asked',
      tasks.map((t) => t.id),
    );
  }

  private want(kind: 'near' | 'asked', ids: readonly number[]): Promise<boolean> | null {
    const left = new Set(ids.filter((id) => this.open(id)));
    this.wants[kind]?.done(false);
    this.wants[kind] = null;
    if (left.size === 0 || this.over) return null;
    return new Promise((done) => {
      this.wants[kind] = { left, done };
      this.go();
    });
  }

  /** Whether a path is still to be laid. */
  private open(id: number): boolean {
    return (
      this.byId.has(id) && !this.laid.has(id) && (this.failures.get(id) ?? 0) < PATH_LAYER.tries
    );
  }

  /** The unlaid paths whose bands reach the nine tiles round `dir`, the nearest first. */
  private inNine(dir: Readonly<Vec3d>): number[] {
    const { round } = this.o;
    if (round !== undefined)
      return this.paths
        .filter((t, i) => this.open(t.id) && this.atLeast(i, dir) < round)
        .map((t) => ({ t, off: taskOff(t, dir, this.o.radius) }))
        .filter(({ off }) => off < round)
        .sort((a, b) => a.off - b.off)
        .map(({ t }) => t.id);
    const middle = tileForDirection(dir, ALIGN_LEVEL);
    const nine = new Set([tileKeyString(middle)]);
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++)
        if (x !== 0 || y !== 0) nine.add(tileKeyString(neighborTile(middle, x, y)));
    return this.paths
      .filter((t, i) => this.open(t.id) && this.atLeast(i, dir) < PATH_LAYER.nine)
      .map((t) => ({ t, off: taskOff(t, dir, this.o.radius) }))
      .filter(({ t, off }) => off < PATH_LAYER.nine && [...this.tiles(t)].some((k) => nine.has(k)))
      .sort((a, b) => a.off - b.off)
      .map(({ t }) => t.id);
  }

  /** At most how near (m) path `i` of the list comes to `dir`: a quick look before `taskOff`. */
  private atLeast(i: number, dir: Readonly<Vec3d>): number {
    const c = this.caps;
    const [x, y, z] = [c[i * 4]! - dir.x, c[i * 4 + 1]! - dir.y, c[i * 4 + 2]! - dir.z];
    return (Math.sqrt(x * x + y * y + z * z) - c[i * 4 + 3]!) * this.o.radius;
  }

  private tiles(t: LinkTask): Set<string> {
    let keys = this.tilesOf.get(t.id);
    if (!keys)
      this.tilesOf.set(t.id, (keys = new Set(taskTiles(t, this.o.radius).map(tileKeyString))));
    return keys;
  }

  /**
   * The laid paths within `reach` m of `dir` that the view has not taken, as a record of their own;
   * null where there are none. They count as shown from now on.
   */
  take(dir: Readonly<Vec3d>, reach: number): Alignments | null {
    const ids = this.paths
      .filter(
        (t, i) =>
          this.laid.has(t.id) &&
          !this.taken.has(t.id) &&
          this.atLeast(i, dir) <= reach &&
          taskOff(t, dir, this.o.radius) <= reach,
      )
      .map((t) => t.id);
    if (ids.length === 0) return null;
    for (const id of ids) this.taken.add(id);
    const part = this.of(ids);
    this.shown.push(part);
    return part;
  }

  /** How far from `dir` (m) the nearest path is that the view does not show; Infinity for none. */
  edge(dir: Readonly<Vec3d>): number {
    let least = Infinity;
    this.paths.forEach((t, i) => {
      if (this.taken.has(t.id) || this.atLeast(i, dir) >= least) return;
      if (this.laid.has(t.id) || this.open(t.id))
        least = Math.min(least, taskOff(t, dir, this.o.radius));
    });
    return least;
  }

  /** The paths laid since the first `from` were, as a record of their own. */
  laidSince(from: number): Alignments {
    return this.of(this.order.slice(from));
  }

  /** The paths not laid. */
  unlaid(): LinkTask[] {
    return this.paths.filter((t) => !this.laid.has(t.id));
  }

  /** Lays every path now, as a build that waits for them; throws where one could not be laid. */
  async all(onProgress?: (done: number, total: number) => void): Promise<Alignments> {
    const before = this.workers;
    this.progress = onProgress ?? null;
    this.pace = this.o.most;
    try {
      await this.idle();
      this.seal();
      if (!this.packed)
        throw new Error(
          `${this.paths.length - this.laid.size} of ${this.count} paths are not laid`,
        );
      return this.packed;
    } finally {
      this.progress = null;
      this.pace = before;
    }
  }
  private progress: ((done: number, total: number) => void) | null = null;

  /** Resolves when nothing more is laid at this pace. */
  idle(): Promise<void> {
    if (this.lanes === 0) return Promise.resolve();
    return new Promise((done) => this.idlers.push(done));
  }

  /** Ends the laying with its world. */
  dispose(): void {
    this.over = true;
    for (const kind of ['near', 'asked'] as const) {
      this.wants[kind]?.done(false);
      this.wants[kind] = null;
    }
    const { gear } = this;
    this.gear = null;
    gear?.pool.dispose();
    this.rest();
    for (const done of this.idlers.splice(0)) done();
  }

  private pack(links: readonly AlignedLink[]): Alignments {
    return packAlignments(links, this.o.radius, { ms: 0, tiles: 0 });
  }

  /** The laid paths `ids` as a record of their own, in the ids' order. */
  private of(ids: readonly number[]): Alignments {
    const stored = this.packed ?? this.o.record;
    const sorted = [...ids].sort((a, b) => a - b);
    const had = sorted.filter((id) => id < stored.count);
    const rest = sorted.slice(had.length).map((id) => this.links.get(id)!);
    if (rest.length === 0) return pickLinks(stored, had);
    return had.length === 0
      ? this.pack(rest)
      : joinAlignments(pickLinks(stored, had), this.pack(rest));
  }

  private get waited(): boolean {
    return this.wants.near !== null || this.wants.asked !== null;
  }
  private get hurried(): boolean {
    return this.waited || this.workers > 1;
  }

  /** The next path to lay and marks it as under way. */
  private next(): LinkTask | null {
    const start = (t: LinkTask): LinkTask => {
      this.running.add(t.id);
      return t;
    };
    const free = (id: number) => this.open(id) && !this.running.has(id);
    for (const w of [this.wants.asked, this.wants.near])
      for (const id of w?.left ?? []) if (free(id)) return start(this.byId.get(id)!);
    // Nobody waits for the rest.
    if (this.workers === 0) return null;
    if (!this.queue) {
      const { place } = this;
      const ring = (t: LinkTask) =>
        place ? Math.floor(Math.max(0, taskOff(t, place, this.o.radius)) / PATH_LAYER.ring) : 0;
      this.queue = this.paths
        .filter((t) => this.open(t.id))
        .map((t) => ({ t, ring: ring(t) }))
        .sort((a, b) => a.ring - b.ring || a.t.id - b.t.id)
        .map(({ t }) => t);
      this.at = 0;
    }
    while (this.at < this.queue.length) {
      const t = this.queue[this.at++]!;
      if (free(t.id)) return start(t);
    }
    return null;
  }

  /** Starts lanes until there are two a worker, so that none waits for a tile while the other plans. */
  private go(): void {
    if (this.over) return;
    while (this.lanes < 2 * this.size) {
      const task = this.next();
      if (!task) break;
      if (this.lanes++ === 0) this.since = performance.now();
      void this.lane(task);
    }
  }

  private get size(): number {
    return this.waited ? this.o.most : this.workers;
  }

  private async lane(first: LinkTask): Promise<void> {
    for (let task: LinkTask | null = first; task;) {
      try {
        const link = await this.layOne(task);
        if (this.over) return;
        this.running.delete(task.id);
        this.add(link);
        this.o.onLink?.(link);
      } catch (err) {
        if (this.over) return;
        this.running.delete(task.id);
        this.fail(task, err);
      }
      this.progress?.(this.laid.size, this.paths.length);
      // A lane too many ends once the pace falls or nobody waits any more.
      task = this.lanes > 2 * this.size ? null : this.next();
    }
    if (--this.lanes > 0) return;
    this.rest();
    // What was asked for as the last lane ended.
    this.go();
    if (this.lanes === 0) for (const done of this.idlers.splice(0)) done();
  }

  private async layOne(listed: LinkTask): Promise<AlignedLink> {
    const task = this.o.placed ? await this.o.placed(listed) : listed;
    const plan = await this.plan(task, false);
    // A track over steep hills is routed again over the ground as drawn (WP-2.191a): the level-5
    // relief has no banks, and a track cuts none away.
    const drawn = isCartWay(task.network) && wantsDrawnGround(plan);
    if (drawn) this.again++;
    const line = drawn ? await this.plan(task, true) : plan;
    const t0 = performance.now();
    const link = pathLink(line, this.o.radius);
    this.spent.main += performance.now() - t0;
    return link;
  }

  private async plan(task: LinkTask, drawn: boolean): Promise<LinkPlan> {
    const keys = taskTiles(task, this.o.radius, drawn ? PROFILE_GROUND_LEVEL : undefined);
    const tiles = await this.ground.ensure(keys);
    if (this.over) throw new Error('The paths’ world is gone');
    const t0 = performance.now();
    const rivers = this.o.rivers?.(keys) ?? null;
    const gear = this.shift();
    gear.busy++;
    const planning = gear.pool.plan(task, tiles, rivers, drawn);
    this.spent.main += performance.now() - t0;
    try {
      return await planning;
    } finally {
      gear.busy--;
      if (gear !== this.gear && gear.busy === 0) gear.pool.dispose();
    }
  }

  /** The pool for the pace: another where the number of workers changed, the old one ended once idle. */
  private shift(): Gear {
    const size = Math.max(1, this.size);
    const old = this.gear;
    // The last links of a pace that fell to none are planned by the workers there are.
    if (old && (old.size === size || this.size === 0)) return old;
    if (old && old.busy === 0) old.pool.dispose();
    return (this.gear = { size, pool: this.o.pool(size), busy: 0 });
  }

  private add(link: AlignedLink): void {
    this.links.set(link.id, link);
    this.mark(link.id);
    this.settle(link.id);
  }

  private mark(id: number): void {
    this.laid.add(id);
    this.order.push(id);
  }

  private fail(task: LinkTask, err: unknown): void {
    const n = (this.failures.get(task.id) ?? 0) + 1;
    this.failures.set(task.id, n);
    if (n < PATH_LAYER.tries) this.queue = null;
    else {
      console.warn(`Path ${task.id} could not be laid: the world stays without it this visit`, err);
      this.given++;
      this.settle(task.id);
    }
  }

  /** Tells those who wait for path `id`. */
  private settle(id: number): void {
    for (const kind of ['near', 'asked'] as const) {
      const w = this.wants[kind];
      if (!w?.left.delete(id) || w.left.size > 0) continue;
      this.wants[kind] = null;
      w.done(true);
    }
  }

  /** Nothing is being laid: the workers and the tiles go. */
  private rest(): void {
    if (this.since > 0) this.spent.ms += performance.now() - this.since;
    this.since = 0;
    this.ground.release();
    const { gear } = this;
    this.gear = null;
    gear?.pool.dispose();
    this.o.onRest?.();
  }

  private complete(): void {
    const { ms, tiles } = this.o.record;
    this.packed = { ...this.join([...this.links.values()]), ms: 0 };
    this.packed.ms = ms + this.spent.ms;
    this.packed.tiles = tiles + this.ground.synthesized();
    this.links.clear();
    this.tilesOf.clear();
    this.finish(this.packed);
  }
}
