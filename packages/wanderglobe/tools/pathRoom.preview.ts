/**
 * How far a player walks before the paths the view takes fill the room the terrain's tables keep for
 * them (WP-2.174b, WP-2.191a): where they run out the whole world is set again, which takes seconds.
 *
 *   ALIGNMENTS=path npx vitest run --config vitest.tools.config.ts tools/pathRoom.preview.ts --disable-console-intercept
 *
 * ALIGNMENTS is a whole record of `timings.preview.ts` (SAVE=path). From STARTS (4) villages of
 * dense country a traveler goes straight on for REACH km (600), and the view takes the paths and
 * tracks near the place as `TrailFollower` does: those within `SHOWN` whenever one not taken is
 * nearer than `EDGE`. Another makes JUMPS (40) jumps to villages all over the world. Prints what they
 * take of the tables and where these would be full, and the segments and list entries a kilometer of
 * footpath, trail and track. NETWORKS=1 leaves the tracks out. Env: SEED (1983).
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { rng } from '../src/core/rng';
import { KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { RiverTables } from '../src/render/common/water/riverTables';
import { EDGE, SHOWN } from '../src/render/trailFollower';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { PathTables, roomForPaths } from '../src/render/world/infra/pathTables';
import { firstLinks, pickLinks } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import { PathLayer } from '../src/world/networks/pathLayer';
import { linkTasks } from '../src/world/networks/tasks';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const num = (v: number) => Math.round(v).toLocaleString('en-US');

it('room for the paths', async () => {
  const gpu = await testGpu();
  if (!gpu) return;
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: Number(env.SEED ?? 1983) });
  const { graph } = built;
  // The settlements as the record has them (`foundAshore`).
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  await previewWorld(gpu, params, graph.resolution, DEFAULT_GLOBAL_RESOLUTION, graph);
  const R = DEFAULT_PLANET_PARAMS.radius;
  const whole = deserialize(readFileSync(env.ALIGNMENTS!)) as Alignments;
  const only = env.NETWORKS?.split(',').map(Number) ?? [NETWORK.Path, NETWORK.Track];
  const count = only.includes(NETWORK.Track) ? whole.count : whole.network.indexOf(NETWORK.Track);
  const record = count < 0 ? whole : firstLinks(whole, count);
  const roads = firstLinks(record, record.network.indexOf(NETWORK.Path));
  const tasks = linkTasks(graph, R, { paths: true, tracks: roads }).slice(0, record.count);
  const layer = () =>
    new PathLayer({
      tasks,
      record,
      radius: R,
      synthesize: () => Promise.reject(new Error('all are laid')),
      most: 1,
      pool: () => {
        throw new Error('all are laid');
      },
    });
  const { length } = layer();
  const room = roomForPaths(length * R);
  const bytes = (r: typeof room) => (r.segments * 32 + r.lists * 4) / 1e6;
  console.log(
    `${record.count - roads.count} paths, ${num((length * R) / KM)} km straight: room for ` +
      `${num(room.segments)} segments and ${num(room.lists)} list entries, ${bytes(room).toFixed(1)} MB`,
  );

  /** The tables of a view that opens with the roads, with all the room there may be. */
  const tables = () => {
    const infra = new InfraScene(graph, R, roads);
    const base = new RiverTables(infra, R, { coarseMinWidth: 0, coarseCap: 300 });
    const paths = new RiverTables({ segments: infra.pathSegments }, R, { coarseMinWidth: 30 });
    const most = { segments: 3_000_000, lists: 14_000_000 };
    const t = new PathTables(paths, base, most);
    const used = { segments: 0, lists: 0 };
    return {
      used,
      take(al: Alignments): void {
        const first = infra.addWalks([], al);
        const spans = t.append(infra.pathSegments, first, R)!;
        used.segments += spans.segments.count / 8;
        used.lists += spans.lists.count;
      },
    };
  };
  for (const cls of ['footpath', 'trail', 'track']) {
    const code = CLASS_KEYS.indexOf(cls as 'track');
    const ks = [...record.network.keys()].filter(
      (k) => record.network[k] !== NETWORK.Road && record.cls[record.offsets[k]!] === code,
    );
    if (ks.length === 0) continue;
    const part = ks.filter((_, i) => i % 7 === 0);
    const km = part.reduce((sum, k) => {
      const p = tasks[k]!.anchors;
      let n = 0;
      for (let i = 3; i < p.length; i += 3)
        n += Math.hypot(p[i]! - p[i - 3]!, p[i + 1]! - p[i - 2]!, p[i + 2]! - p[i - 1]!) * (R / KM);
      return sum + n;
    }, 0);
    const t = tables();
    t.take(pickLinks(record, part));
    console.log(
      `${cls}: ${ks.length}, some ${num((km * ks.length) / part.length)} km; ` +
        `${(t.used.segments / km).toFixed(1)} segments a km, ` +
        `${(t.used.lists / t.used.segments).toFixed(2)} list entries a segment`,
    );
  }

  const s = graph.settlements;
  const dir = (i: number) => new Vec3d(...s.points.subarray(3 * i, 3 * i + 3));
  const people = [...s.population.keys()].filter((i) => s.population[i]! >= 200);
  const r = rng(1, 'path-room');
  const anywhere = () => dir(people[Math.floor(r.nextFloat() * people.length)]!);
  const go = (name: string, places: Iterable<Vec3d>, step: number, unit: string) => {
    const t = tables();
    const paths = layer();
    let n = 0;
    let takes = 0;
    let taken = 0;
    let full: string | null = null;
    for (const at of places) {
      if (n === 0 || paths.edge(at) < EDGE) {
        const part = paths.take(at, SHOWN);
        if (part) {
          takes++;
          taken += part.count;
          t.take(part);
        }
      }
      if (!full && (t.used.segments > room.segments || t.used.lists > room.lists))
        full = `${num(n * step)} ${unit}`;
      n++;
    }
    console.log(
      `${name}: ${taken} paths in ${takes} takeovers, ${num(t.used.segments)} segments and ` +
        `${num(t.used.lists)} entries, ${bytes({ ...t.used }).toFixed(1)} MB; ` +
        (full ? `full after ${full}` : 'never full'),
    );
  };
  const reach = Number(env.REACH ?? 600) * KM;
  for (let i = 0; i < Number(env.STARTS ?? 4); i++) {
    const [from, to] = [anywhere(), anywhere()];
    const way = to.clone().addScaled(from, -to.dot(from)).normalize();
    const along = function* () {
      for (let d = 0; d <= reach; d += 250)
        yield from
          .clone()
          .scale(Math.cos(d / R))
          .addScaled(way, Math.sin(d / R));
    };
    go(`on foot ${i + 1}, ${num(reach / KM)} km`, along(), 0.25, 'km');
  }
  const jumps = Number(env.JUMPS ?? 40);
  go(`${jumps} jumps`, Array.from({ length: jumps }, anywhere), 1, 'jumps');
}, 600_000);
