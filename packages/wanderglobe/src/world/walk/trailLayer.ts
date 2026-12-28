/**
 * The trails up the peaks, laid on demand over an opened world (WP-2.124a, P-058): the opening lays
 * none. A place is asked for (`near`) and the trails within reach of it are laid, the nearest
 * first; one peak's trail can be asked for alone (`trail`) and goes before them. How many are laid
 * at a time is `pace`: none, and only a peak asked for by itself is.
 *
 * Each trail is laid from the finished ground and the roads and footpaths, and never from another
 * trail, once `TrailNeeds` finds nothing missing: what is laid late, in any order, by any number of
 * workers and over any number of visits is byte for byte what `layPeakTrails` lays at once. Each is
 * stored as it is laid (`trailRecord.ts`). The workers, their tiles and the list of lines are let go
 * when nothing is left to lay.
 */
import { KM } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import type { WorldGraph } from '../graph/graph';
import { WalkCancelled } from './build';
import type { WalkHost } from './build';
import type { WalkRunner } from './jobs';
import type { LinkTask } from '../networks/link';
import { NearLines, pairOf, trailLinks } from './trailPair';
import { storedTrail, trailEnds, trailKey } from './trailRecord';
import type { StoredTrail, TrailGroundKey } from './trailRecord';
import { TrailNeeds } from './trailNeeds';
import { askTrail, readTrail } from './trails';
import type { LaidTrail, TrailSource } from './trails';

/** How far from a place trails are laid (m). */
export const TRAIL_REACH = 20 * KM;

/** Data tiles per call of the synthesizer: a game draws beside it. */
const BATCH = 2;

/** Where the trails are kept (`WorldStore`), and what they are laid on. */
export interface TrailShelf {
  on: TrailGroundKey;
  loadTrails(keys: readonly string[]): Promise<(StoredTrail | null)[]>;
  saveTrail(record: StoredTrail): Promise<void>;
}

export interface TrailLayerOptions {
  graph: WorldGraph;
  /** The planet's radius (m). */
  radius: number;
  /** The opened world to lay on (`walkHostOf`), asked for when there is something to lay. */
  host: () => WalkHost;
  /** A runner of one worker, for one trail at a time. */
  runner: () => WalkRunner;
  /** Where laid trails are kept between visits; null keeps none. */
  shelf: TrailShelf | null;
}

/** How far the layer is with what was last asked for. */
export interface TrailProgress {
  /** Trails asked for, those of them there now, under way, and waiting for a road or footpath. */
  asked: number;
  laid: number;
  running: number;
  blocked: number;
}

interface Lane {
  k: number;
  runner: WalkRunner;
  stopped: boolean;
}

interface Waiter {
  resolve: (t: LaidTrail | null) => void;
  reject: (e: Error) => void;
}

/** What the lanes lay from, while there is something to lay. */
interface Ground extends TrailSource {
  needs: TrailNeeds;
}

export class PeakTrailLayer {
  /** By pair: its trail, or null where there is no place to stand. */
  private readonly trails = new Map<number, LaidTrail | null>();
  private readonly byPeak = new Map<number, number>();
  private readonly failed = new Set<number>();
  private queue: number[] = [];
  private asked: number[] = [];
  private readonly wanted = new Map<number, Waiter[]>();
  private lanes: Lane[] = [];
  private lanesMost = 0;
  private ground: Ground | null = null;
  private readonly open = new Map<number, boolean>();
  private loading: Promise<void> | null = null;
  private loaded = false;
  private readonly saves = new Set<Promise<void>>();
  private readonly listeners = new Set<(trail: LaidTrail) => void>();
  private idlers: (() => void)[] = [];
  private over = false;

  constructor(private readonly o: TrailLayerOptions) {
    const pairs = o.graph.peakTrails;
    for (let k = 0; k < (pairs?.count ?? 0); k++) this.byPeak.set(pairs!.peak[k]!, k);
  }

  /** How many trails are laid at a time, each on a worker of its own. */
  get pace(): number {
    return this.lanesMost;
  }

  set pace(n: number) {
    if (n === this.lanesMost) return;
    this.lanesMost = n;
    this.go();
  }

  /** Told of every trail as it is there, laid or read from the cache. Returns how to stop that. */
  onLaid(told: (trail: LaidTrail) => void): () => void {
    this.listeners.add(told);
    return () => this.listeners.delete(told);
  }

  /** The trails there are, in the pairs' order. */
  laid(): LaidTrail[] {
    return [...this.trails.keys()].sort((a, b) => a - b).flatMap((k) => this.trails.get(k) ?? []);
  }

  /** The trail of peak `peak` (`WorldGraph.features`) if it is there; null where it has none, and
   * undefined while it is not laid. */
  peek(peak: number): LaidTrail | null | undefined {
    const k = this.byPeak.get(peak);
    return k === undefined ? null : this.trails.get(k);
  }

  /**
   * Asks for the trails within `reach` m of `dir`, the nearest first, in place of those asked for
   * before; a trail under way is finished, unless a peak asked for by itself needs its lane. Returns their peaks in that order.
   */
  near(dir: Readonly<Vec3d>, reach = TRAIL_REACH): number[] {
    const { graph } = this.o;
    const pairs = graph.peakTrails;
    if (!pairs || this.over) return [];
    const found: { k: number; off: number }[] = [];
    for (let k = 0; k < pairs.count; k++) {
      const off = this.off(k, dir);
      if (off <= reach) found.push({ k, off });
    }
    found.sort((a, b) => a.off - b.off || a.k - b.k);
    this.asked = found.map(({ k }) => k);
    this.queue = [...this.asked];
    this.go();
    return this.asked.map((k) => pairs.peak[k]!);
  }

  /** From `dir` to the straight way between a pair's village and its peak (m). */
  private off(k: number, dir: Readonly<Vec3d>): number {
    const ends = trailEnds(this.o.graph, this.o.graph.peakTrails!, k);
    const [a, b] = [new Vec3d(...ends.subarray(0, 3)), new Vec3d(...ends.subarray(3, 6))];
    const way = b.clone().sub(a);
    const share = dir.clone().sub(a).dot(way) / Math.max(1e-30, way.dot(way));
    return this.o.radius * a.addScaled(way, Math.min(1, Math.max(0, share))).distanceTo(dir);
  }

  /**
   * The trail of one peak, before all others and at any pace: resolves when it is there, to null
   * where the peak has none. Rejects with `WalkCancelled` when it is given up on.
   */
  trail(peak: number): Promise<LaidTrail | null> {
    const k = this.byPeak.get(peak);
    if (k === undefined) return Promise.resolve(null);
    const got = this.trails.get(k);
    if (got !== undefined) return Promise.resolve(got);
    if (this.over) return Promise.reject(new WalkCancelled());
    this.failed.delete(k);
    return new Promise((resolve, reject) => {
      this.wanted.set(k, [...(this.wanted.get(k) ?? []), { resolve, reject }]);
      this.go();
    });
  }

  get progress(): TrailProgress {
    const asked = new Set([...this.asked, ...this.wanted.keys()]);
    const left = [...asked].filter((k) => !this.trails.has(k));
    return {
      asked: asked.size,
      laid: asked.size - left.length,
      running: this.lanes.length,
      blocked: left.filter((k) => this.open.get(k) === false).length,
    };
  }

  /** The roads and footpaths that peak `peak`'s trail waits for; none where it can be laid or is there. */
  waitsFor(peak: number): LinkTask[] {
    const k = this.byPeak.get(peak);
    if (k === undefined || this.over || this.trails.has(k)) return [];
    const { needs, graph, pairs, host } = this.source();
    return needs.of(pairOf(graph, pairs, k, host.radius));
  }

  /** Roads or footpaths came to the world's record: what waited for them is looked at again. */
  roadsLaid(): void {
    this.ground = null;
    this.open.clear();
    this.go();
  }

  /** Gives up on everything asked for; what is laid stays. */
  cancel(): void {
    this.queue = [];
    this.asked = [];
    for (const lane of [...this.lanes]) this.stop(lane);
    const waiting = [...this.wanted.values()].flat();
    this.wanted.clear();
    for (const w of waiting) w.reject(new WalkCancelled());
    this.go();
  }

  /** Resolves when nothing asked for can be laid at this pace, and what is laid is stored. */
  async idle(): Promise<void> {
    await this.loading;
    if (this.lanes.length > 0) await new Promise<void>((done) => this.idlers.push(done));
    await Promise.all(this.saves);
  }

  /** Ends the layer with its world. */
  dispose(): void {
    this.over = true;
    this.cancel();
    this.listeners.clear();
  }

  /** Reads the trails of earlier visits, once; what is asked for waits for them. */
  restore(): Promise<void> {
    return (this.loading ??= this.load().then(() => {
      this.loaded = true;
      this.go();
    }));
  }

  /** Starts and ends lanes until there are as many as there is work and pace for. */
  private go(): void {
    if (this.over) return this.rest();
    if (!this.loaded && (this.queue.length > 0 || this.wanted.size > 0)) {
      void this.restore();
      return;
    }
    const spare = () => this.lanes.filter((l) => !this.wanted.has(l.k));
    while (this.lanes.length > Math.max(this.lanesMost, this.wanted.size > 0 ? 1 : 0)) {
      const lane = spare().at(-1);
      if (!lane) break;
      // What it was laying is still in the queue: it is laid later, from its start.
      this.stop(lane);
    }
    for (;;) {
      const wanted = this.nextWanted();
      // A peak asked for alone has a lane even where the pace is none, and where all are busy it
      // takes one from a trail nobody waits for, first from one that is not asked for any more.
      if (this.lanes.length >= Math.max(this.lanesMost, wanted !== undefined ? 1 : 0)) {
        const others = wanted === undefined ? [] : spare();
        const lane = others.find((l) => !this.queue.includes(l.k)) ?? others.at(-1);
        if (!lane) break;
        this.stop(lane);
      }
      const k = wanted ?? this.queue.find(this.free);
      if (k === undefined) break;
      const lane: Lane = { k, runner: this.o.runner(), stopped: false };
      this.lanes.push(lane);
      void this.work(lane);
    }
    if (this.lanes.length === 0) this.rest();
  }

  /** Nothing is being laid: what the lanes read goes. */
  private rest(): void {
    this.ground = null;
    for (const done of this.idlers.splice(0)) done();
  }

  private stop(lane: Lane): void {
    lane.stopped = true;
    lane.runner.dispose();
    this.lanes = this.lanes.filter((l) => l !== lane);
  }

  private free = (k: number): boolean =>
    !this.trails.has(k) &&
    !this.failed.has(k) &&
    !this.lanes.some((l) => l.k === k) &&
    this.isOpen(k);

  private nextWanted(): number | undefined {
    return [...this.wanted.keys()].find(this.free);
  }

  /** Whether every road and footpath a pair's trail may read is laid. */
  private isOpen(k: number): boolean {
    let open = this.open.get(k);
    if (open === undefined) {
      const { needs, graph, pairs, host } = this.source();
      open = needs.of(pairOf(graph, pairs, k, host.radius)).length === 0;
      this.open.set(k, open);
    }
    return open;
  }

  private source(): Ground {
    if (this.ground) return this.ground;
    const { graph } = this.o;
    const host = this.o.host();
    const near = new NearLines(host.alignments, trailLinks(graph));
    const needs = new TrailNeeds(graph, host.radius, host.alignments);
    return (this.ground = { graph, pairs: graph.peakTrails!, host, near, needs });
  }

  /** One lane: a trail after another until there are none, then its worker ends. */
  private async work(lane: Lane): Promise<void> {
    const check = () => {
      if (lane.stopped) throw new WalkCancelled();
    };
    for (let k: number | undefined = lane.k; k !== undefined;) {
      lane.k = k;
      try {
        const source = this.source();
        lane.runner.world(source.host.data);
        const { ask } = await askTrail(source, k, check, BATCH);
        const { result, ms } = await lane.runner.run({ kind: 'lay', ask });
        check();
        const trail = readTrail(source.pairs, k, result, ms);
        this.take(k, trail);
        this.save(k, trail);
      } catch (err) {
        if (lane.stopped) return;
        this.fail(k, err);
      }
      lane.k = -1;
      const wantedOnly = this.lanes.length > this.lanesMost;
      k = wantedOnly ? this.nextWanted() : (this.nextWanted() ?? this.queue.find(this.free));
    }
    this.stop(lane);
    this.go();
  }

  private take(k: number, trail: LaidTrail | null): void {
    this.trails.set(k, trail);
    this.queue = this.queue.filter((q) => q !== k);
    const waiting = this.wanted.get(k) ?? [];
    this.wanted.delete(k);
    if (trail) for (const told of this.listeners) told(trail);
    for (const w of waiting) w.resolve(trail);
  }

  private fail(k: number, err: unknown): void {
    console.warn('A trail up a peak could not be laid', err);
    this.failed.add(k);
    const waiting = this.wanted.get(k) ?? [];
    this.wanted.delete(k);
    for (const w of waiting) w.reject(err instanceof Error ? err : new Error(String(err)));
  }

  /** Reads what earlier visits laid. */
  private async load(): Promise<void> {
    const { shelf, graph } = this.o;
    const pairs = graph.peakTrails!;
    if (!shelf) return;
    const keys = Array.from({ length: pairs.count }, (_, k) => trailKey(shelf.on, pairs, k));
    try {
      const got = await shelf.loadTrails(keys);
      if (this.over) return;
      got.forEach((record, k) => {
        const trail = storedTrail(record, graph, pairs, k);
        if (trail !== undefined) this.take(k, trail);
      });
    } catch (err) {
      console.warn('The stored trails could not be read: they are laid anew', err);
    }
  }

  private save(k: number, trail: LaidTrail | null): void {
    const { shelf, graph } = this.o;
    if (!shelf) return;
    const pairs = graph.peakTrails!;
    const record = { key: trailKey(shelf.on, pairs, k), ends: trailEnds(graph, pairs, k), trail };
    const saved = shelf
      .saveTrail(record)
      .catch((err: unknown) => console.warn('A trail could not be stored', err))
      .finally(() => this.saves.delete(saved));
    this.saves.add(saved);
  }
}
