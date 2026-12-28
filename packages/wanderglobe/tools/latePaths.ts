/**
 * What the paths laid after the opening cost (WP-2.174b), for `timings.preview.ts` with LATE=1: two
 * visits of one world. The first opens with the roads, waits at three places as "Walk here" does,
 * each cold, takes their paths into the view and ends; the second takes the rest up from another
 * start and lays them with every worker, and a third opens the finished world. With RECORD the first
 * opens a world stored with its footpaths and lays the tracks.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { Vec3d } from '../src/core/vec3d';
import { buildPathOverlays } from '../src/render/map/infra/pathModel';
import { SHOWN } from '../src/render/trailFollower';
import type { WorldScene } from '../src/render/world/worldScene';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import type { PathLayer } from '../src/world/networks/pathLayer';
import { ALIGN_LEVEL, taskTiles } from '../src/world/networks/tileHeights';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { OpenedWorld } from '../src/world/open/openWorld';
import { AlignmentPool } from '../src/workers/alignmentPool';

/** Each path's planning time on its worker (ms), and the tiles' own. */
interface Costs {
  links: Record<number, number>;
  tiles: { count: number; ms: number };
}

/** Hears what each path costs its worker. */
function listen(): { costs: Costs; stop: () => void } {
  const costs: Costs = { links: {}, tiles: { count: 0, ms: 0 } };
  const { plan } = AlignmentPool.prototype;
  const before = new WeakMap<AlignmentPool, number>();
  AlignmentPool.prototype.plan = async function (task, ...rest) {
    const out = await plan.call(this, task, ...rest);
    // The pool adds a plan's time as its answer comes, and no other answer comes between.
    const now = this.planMs[1] + this.planMs[2];
    costs.links[task.id] = now - (before.get(this) ?? 0);
    before.set(this, now);
    return out;
  };
  return { costs, stop: () => void (AlignmentPool.prototype.plan = plan) };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export async function timeLatePaths(o: {
  open: () => Promise<OpenedWorld | null>;
  view: WorldScene | null;
  /** An eager build's record to compare with (`SAVE`), and where the paths' costs go. */
  eager?: string;
  costs?: string;
  /** Where the finished record goes (v8), for the other tools. */
  save?: string;
}): Promise<void> {
  const heard = listen();
  let t = performance.now();
  const world = (await o.open())!;
  const paths = world.paths!;
  const tracks = (l: PathLayer) => l.unlaid().filter((x) => x.network === NETWORK.Track).length;
  console.log(
    `opened in ${secs(performance.now() - t)}; ${paths.unlaid().length} of ${paths.count} paths left, ` +
      `${tracks(paths)} of them tracks`,
  );

  // The villages by how many paths the nine tiles round them wait for.
  const { graph } = world.graphWorld;
  const byTile = new Map<string, number>();
  for (const task of paths.unlaid())
    for (const k of taskTiles(task, world.params.radius))
      byTile.set(tileKeyString(k), (byTile.get(tileKeyString(k)) ?? 0) + 1);
  const dir = (i: number) => new Vec3d(...graph.settlements.points.subarray(3 * i, 3 * i + 3));
  const load = (i: number) => byTile.get(tileKeyString(tileForDirection(dir(i), ALIGN_LEVEL))) ?? 0;
  const villages = [...graph.settlements.population.keys()]
    .filter((i) => graph.settlements.population[i]! >= 200)
    .sort((a, b) => load(a) - load(b));
  const places = { sparse: 0.1, median: 0.5, dense: 0.98 };
  for (const [name, share] of Object.entries(places)) {
    const i = villages[Math.floor(share * (villages.length - 1))]!;
    const had = paths.done;
    t = performance.now();
    await paths.near(dir(i));
    const wait = performance.now() - t;
    const part = paths.take(dir(i), SHOWN);
    t = performance.now();
    if (part) o.view?.addWalks([], part);
    console.log(
      `${name} country, village ${i} (${load(i)} paths over its tile): ${paths.done - had} paths laid in ` +
        `${secs(wait)}; the view took ${part?.count ?? 0} in ${(performance.now() - t).toFixed(0)} ms`,
    );
  }
  t = performance.now();
  buildPathOverlays(paths.laidSince(0));
  console.log(`map lines of ${paths.done} paths: ${(performance.now() - t).toFixed(0)} ms`);
  const first = { done: paths.done, ...paths.spent };
  paths.dispose();
  world.trails?.dispose();
  await new Promise((r) => setTimeout(r, 2000));

  t = performance.now();
  const again = (await o.open())!;
  const rest = again.paths!;
  console.log(`opened again in ${secs(performance.now() - t)} with ${rest.done} paths kept`);
  const { generate } = again.synth;
  again.synth.generate = async (...args) => {
    const from = performance.now();
    const out = await generate.apply(again.synth, args);
    heard.costs.tiles.count += out.length;
    heard.costs.tiles.ms += performance.now() - from;
    return out;
  };
  rest.center(dir(villages.at(-1)!).scale(-1));
  const left = rest.count - rest.done;
  const leftTracks = tracks(rest);
  t = performance.now();
  const whole = await rest.all();
  console.log(`${left} paths laid in ${secs(performance.now() - t)}, ${leftTracks} of them tracks`);
  if (o.save) writeFileSync(o.save, serialize(whole));
  const main = first.main + rest.spent.main;
  console.log(
    `the main thread's own part: ${(main / (first.done + left)).toFixed(2)} ms a path, without the tiles`,
  );
  t = performance.now();
  await rest.store?.();
  console.log(
    `stored in ${(performance.now() - t).toFixed(0)} ms; ${rest.isWhole ? 'whole' : 'not whole'}`,
  );
  // The tiles alone are what they are in a batch.
  const keys = taskTiles(world.paths!.unlaid()[0]!, world.params.radius).slice(0, 4);
  const batch = await generate.call(again.synth, keys);
  for (const [k, key] of keys.entries()) {
    const [one] = await generate.call(again.synth, [key]);
    if (Buffer.compare(Buffer.from(one!.height.buffer), Buffer.from(batch[k]!.height.buffer)) !== 0)
      throw new Error('a tile made alone is another tile');
  }
  heard.stop();
  if (o.costs) writeFileSync(o.costs, JSON.stringify(heard.costs));
  const eager = o.eager ? (deserialize(readFileSync(o.eager)) as Alignments) : whole;
  compare(whole, eager);
  // The finished world is stored, and opens with all its paths.
  rest.dispose();
  again.trails?.dispose();
  t = performance.now();
  const last = (await o.open())!;
  if (!last.paths?.isWhole) throw new Error('the finished world opened without its paths');
  compare(last.alignments!, eager);
  console.log(`opened whole in ${secs(performance.now() - t)}`);
}

/** Throws where two records differ in anything but their clocks. */
function compare(a: Alignments, b: Alignments): void {
  const clocks = ['ms', 'tiles', 'groundTiles'];
  const other: string[] = [];
  for (const key of Object.keys(b) as (keyof Alignments)[]) {
    if (clocks.includes(key)) continue;
    const [x, y] = [a[key], b[key]] as unknown[];
    const same =
      ArrayBuffer.isView(x) && ArrayBuffer.isView(y)
        ? Buffer.compare(
            Buffer.from(x.buffer, x.byteOffset, x.byteLength),
            Buffer.from(y.buffer, y.byteOffset, y.byteLength),
          ) === 0
        : JSON.stringify(x) === JSON.stringify(y);
    if (!same) other.push(key);
  }
  if (other.length > 0)
    throw new Error(`the record is another than the eager one: ${other.join()}`);
  console.log(`the record is the eager build's to the byte: ${a.count} links`);
}
