/**
 * How fast a traveler may go before outrunning the footpaths laid behind the walk (WP-2.174b,
 * D-1226): the real queue (`PathLayer`) on a clock of its own, with the time each path took one
 * worker and each tile the GPU in a run of `timings.preview.ts` (LATE=1, COSTS=path).
 *
 *   COSTS=path ALIGNMENTS=path npx vitest run --config vitest.tools.config.ts tools/pathPace.preview.ts --disable-console-intercept
 *
 * A traveler starts at a village once the paths of its nine tiles are laid, and goes straight on for
 * REACH km (120) with one worker behind. They are outrun when an unlaid path comes nearer than `EDGE`.
 * ALIGNMENTS is a record of the same world, whose roads give the tracks their ends (WP-2.191a);
 * NETWORKS=1 or 2 leaves all but the paths or the tracks out. Prints, for villages of median and of dense country (STARTS each, 6, and two ways from each), the
 * fastest speed on a ladder that is not. Env: SEED (1983), SCALE (1) multiplies the worker's times,
 * TILE_MS a tile's time in place of the measured one.
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { ALIGN_LEVEL, taskOff, taskTiles } from '../src/world/networks/tileHeights';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { EDGE } from '../src/render/trailFollower';
import { firstLinks } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { planLink, NETWORK } from '../src/world/networks/link';
import type { LinkTask } from '../src/world/networks/link';
import { PathLayer } from '../src/world/networks/pathLayer';
import { linkTasks } from '../src/world/networks/tasks';
import type { TileGround } from '../src/world/networks/tileHeights';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const SPEEDS = [9, 20, 40, 80, 160, 320, 480, 640, 960, 1280, 1920, 2560, 5120, 10_240, 20_480];

/** A clock that stands still until everything waiting has had its turn. */
class Clock {
  now = 0;
  private readonly due: { at: number; go: () => void }[] = [];
  after(ms: number): Promise<void> {
    return this.at(this.now + ms);
  }
  at(at: number): Promise<void> {
    return new Promise((go) => this.due.push({ at, go }));
  }
  /** Goes on to the next moment something ends, at most `until`; false when there is none before. */
  async step(until: number): Promise<boolean> {
    await new Promise((r) => setImmediate(r));
    this.due.sort((a, b) => a.at - b.at);
    if (this.due.length === 0 || this.due[0]!.at > until) {
      if (until < Infinity) this.now = until;
      return false;
    }
    const next = this.due.shift()!;
    this.now = Math.max(this.now, next.at);
    next.go();
    return true;
  }
}

it('finds the speed the laid paths stay ahead of', async () => {
  const costs = JSON.parse(readFileSync(env.COSTS!, 'utf8')) as {
    links: Record<number, number>;
    tiles: { count: number; ms: number };
  };
  const gpu = await testGpu();
  if (!gpu) return;
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: Number(env.SEED ?? 1983) });
  const { graph } = built;
  // The settlements as the record has them (`foundAshore`).
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  await previewWorld(gpu, params, graph.resolution, DEFAULT_GLOBAL_RESOLUTION, graph);
  const R = DEFAULT_PLANET_PARAMS.radius;
  const laid = firstLinks(
    deserialize(readFileSync(env.ALIGNMENTS!)) as Alignments,
    linkTasks(graph, R).length,
  );
  const only = env.NETWORKS?.split(',').map(Number) ?? [NETWORK.Path, NETWORK.Track];
  const tasks = linkTasks(graph, R, { paths: true, tracks: laid });
  // Those left out are not in the list: the layer reads no more of a task than its own.
  const paths = tasks.filter((t) => t.network !== NETWORK.Road && only.includes(t.network));
  const list = tasks
    .slice(0, laid.count)
    .concat(paths.map((t, i) => ({ ...t, id: laid.count + i })));
  const was = new Map(paths.map((t, i) => [laid.count + i, t.id]));
  const known = paths.flatMap((t) => costs.links[t.id] ?? []);
  const mean = known.reduce((a, b) => a + b, 0) / known.length;
  const scale = Number(env.SCALE ?? 1);
  const cost = (t: LinkTask) => scale * (costs.links[was.get(t.id)!] ?? mean);
  const tileMs = env.TILE_MS ? Number(env.TILE_MS) : costs.tiles.ms / costs.tiles.count;
  console.log(
    `${known.length} of ${paths.length} paths timed, ${mean.toFixed(0)} ms on one worker (×${scale}); ` +
      `${tileMs.toFixed(0)} ms a tile`,
  );
  // One plan stands for all: what a line is does not matter here.
  const flat = planLink(paths[0]!, () => 100, R);

  /** The nearest an unlaid path came to a traveler at `speed` (m), and how far they were then. */
  const travel = async (from: Vec3d, east: number, speed: number, reach: number) => {
    const clock = new Clock();
    let worker = 0;
    let gpu = 0;
    const layer = new PathLayer({
      tasks: list,
      record: laid,
      radius: R,
      synthesize: async (keys) => {
        gpu = Math.max(gpu, clock.now) + keys.length * tileMs;
        await clock.at(gpu);
        return keys.map(() => ({}) as TileGround);
      },
      most: 1,
      pool: () => ({
        plan: async (task) => {
          worker = Math.max(worker, clock.now) + cost(task);
          await clock.at(worker);
          return { ...flat, id: task.id, line: task.line };
        },
        dispose: () => undefined,
      }),
    });
    const up = new Vec3d(0, 1, 0);
    const e = up.clone().cross(from).normalize();
    const n = from.clone().cross(e).normalize();
    const way = e.scale(Math.cos(east)).add(n.scale(Math.sin(east)));
    const at = (m: number) =>
      from
        .clone()
        .scale(Math.cos(m / R))
        .add(way.clone().scale(Math.sin(m / R)))
        .normalize();
    const near = layer.near(from);
    let there = near === null;
    void near?.then(() => (there = true));
    while (!there) await clock.step(Infinity);
    if (!Number.isFinite(clock.now)) throw new Error('the clock ran away');
    layer.pace = 1;
    const begin = clock.now;
    let least = Infinity;
    let where = 0;
    for (let m = 0; m <= reach; m += 1 * KM) {
      const time = begin + (1000 * m) / speed;
      while (await clock.step(time));
      const here = at(m);
      if (m % (2 * KM) === 0) layer.center(here);
      let off = Infinity;
      for (const t of layer.unlaid()) off = Math.min(off, taskOff(t, here, R));
      if (off < least) [least, where] = [off, m];
      if (least < EDGE) break;
    }
    layer.dispose();
    return { least, where };
  };

  const byTile = new Map<string, number>();
  for (const t of paths)
    for (const k of taskTiles(t, R).map(tileKeyString)) byTile.set(k, (byTile.get(k) ?? 0) + 1);
  const dir = (i: number) => new Vec3d(...graph.settlements.points.subarray(3 * i, 3 * i + 3));
  const load = (d: Vec3d) => byTile.get(tileKeyString(tileForDirection(d, ALIGN_LEVEL))) ?? 0;
  const villages = env.AT
    ? [latLonToDirection(...(env.AT.split(',').map((x) => Number(x) * DEG) as [number, number]))]
    : [...graph.settlements.population.keys()]
        .filter((i) => graph.settlements.population[i]! >= 200)
        .map(dir)
        .sort((a, b) => load(a) - load(b));
  const starts = Math.min(villages.length, Number(env.STARTS ?? 6));
  const reach = Number(env.REACH ?? 120) * KM;
  for (const [name, share] of Object.entries({ median: 0.5, dense: 0.97 })) {
    const best: number[] = [];
    for (let i = 0; i < starts; i++) {
      const spread = (i - (starts - 1) / 2) * 0.01;
      const from = villages[Math.floor((share + spread) * (villages.length - 1))]!;
      for (const east of [0.4, 0.4 + Math.PI]) {
        // The first speed of the ladder that outruns the laying, by halves.
        let [k, hi] = [0, SPEEDS.length];
        let last = { least: 0, where: 0 };
        while (k < hi) {
          const mid = (k + hi) >> 1;
          const got = await travel(from, east, SPEEDS[mid]!, reach);
          if (got.least < EDGE) [hi, last] = [mid, got];
          else k = mid + 1;
        }
        best.push(k === 0 ? 0 : SPEEDS[k - 1]!);
        console.log(
          `${name}, ${load(from)} paths over the tile: ahead at ${best.at(-1)} m/s` +
            (k < SPEEDS.length
              ? `; at ${SPEEDS[k]} m/s outrun after ${(last.where / KM).toFixed(0)} km`
              : ''),
        );
      }
    }
    best.sort((a, b) => a - b);
    console.log(
      `${name} country: ${best[0]} m/s at worst, ${best[best.length >> 1]} at the median, ${best.at(-1)} at best`,
    );
  }
}, 3_600_000);
